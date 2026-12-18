/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript route with isolated dependencies. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const routePath = path.join(root, "src/app/api/pautas/stamp/route.ts");
process.env.BLOB_READ_WRITE_TOKEN = "test-token";

function setup() {
  const state = {
    user: { id: "admin", name: "Admin" }, context: { schoolId: "school-a", academicYear: "2025/2026", role: "ADMIN" },
    member: true, active: true, closed: false, matrix: true, turma: { id: "turma-a", schoolId: "school-a", academicYear: "2025/2026" },
    current: null, references: [], logs: [], uploads: [], deleted: [], queries: [], failLog: false, failUpdate: false,
    failReferenceCheck: false, failCommit: false, afterPut: null,
  };
  const db = {
    schoolMembership: { findUnique: async ({ where }) => state.member && where.schoolId_userId.userId === "admin" && where.schoolId_userId.schoolId === "school-a" ? { role: "ADMIN", school: { isActive: state.active } } : null },
    turma: { findFirst: async ({ where }) => Object.entries(where).every(([k, v]) => state.turma[k] === v) ? { id: state.turma.id } : null },
    academicYearClosure: { findUnique: async () => state.closed ? { id: "closed" } : null },
    $queryRaw: async (parts, ...values) => {
      const sql = parts.join("?");
      state.queries.push(sql);
      if (!sql.includes('"MatrizCurricular"')) return [];
      return state.matrix && values[0] === state.turma.id && values[1] === state.turma.schoolId && values[2] === state.turma.academicYear
        ? [{ id: "matrix-a", signatureStampUrl: state.current }] : [];
    },
    matrizCurricular: {
      update: async ({ data }) => { if (state.failUpdate) throw new Error("update failure"); state.current = data.signatureStampUrl; },
      findFirst: async ({ where }) => {
        if (state.failReferenceCheck) throw new Error("read failure");
        return state.current === where.signatureStampUrl || state.references.includes(where.signatureStampUrl) ? { id: "referenced" } : null;
      },
    },
    activityLog: { create: async ({ data }) => { if (state.failLog) throw new Error("log failure"); state.logs.push(data); } },
  };
  let chain = Promise.resolve();
  db.$transaction = (fn) => {
    const task = chain.then(async () => {
      const current = state.current;
      const logCount = state.logs.length;
      try {
        const result = await fn(db);
        if (state.failCommit && Object.hasOwn(result, "signatureStampUrl")) throw new Error("commit acknowledgement lost");
        return result;
      }
      catch (error) { state.current = current; state.logs.length = logCount; throw error; }
    });
    chain = task.catch(() => {});
    return task;
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return db; } } },
    "@vercel/blob": {
      put: async (name, buffer, options) => {
        const url = `https://blob.test/${name}`;
        state.uploads.push({ name, buffer, options, url });
        if (state.afterPut) await state.afterPut(url);
        return { url };
      },
      del: async (url) => { state.deleted.push(url); },
    },
    "@/auth": { auth: async () => state.user ? { user: state.user } : null },
    "@/lib/school-context": { getSchoolContext: async () => state.context },
    "@/lib/activity-log": { describeActorName: (user) => user.name },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2025/2026" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado" },
  };
  const mod = new Module(routePath, module);
  mod.filename = routePath;
  mod.paths = Module._nodeModulePaths(path.dirname(routePath));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(routePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, routePath);
  return { state, ...mod.exports };
}

async function picture(format = "png", width = 2000, height = 1000) {
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.4 } } }).toFormat(format).toBuffer();
}
function request(method, { turmaId = "turma-a", bytes, type = "image/png", duplicate = false } = {}) {
  const form = new FormData();
  form.append("turmaId", turmaId);
  if (duplicate) form.append("turmaId", turmaId);
  if (bytes) form.append("file", new Blob([bytes], { type }), "stamp");
  return new Request("http://localhost/api/pautas/stamp", { method, body: form });
}

test("schema and migration add a nullable stamp without changing existing records", () => {
  const schema = fs.readFileSync(path.join(root, "prisma/schema.prisma"), "utf8");
  const matrix = schema.match(/model MatrizCurricular \{([\s\S]*?)\n\}/)[1];
  assert.match(matrix, /\bsignatureStampUrl\s+String\?/);
  const migration = fs.readFileSync(path.join(root, "prisma/migrations/20261218120000_add_pauta_signature_stamp/migration.sql"), "utf8");
  assert.match(migration.trim(), /^ALTER TABLE "MatrizCurricular" ADD COLUMN "signatureStampUrl" TEXT;$/);
});

test("upload normalizes actual images to bounded alpha PNG, scopes path and audits changes", async () => {
  const { state, POST, DELETE } = setup();
  for (const [format, type] of [["png", "image/png"], ["jpeg", "image/jpeg"], ["webp", "image/webp"]]) {
    const result = await POST(request("POST", { bytes: await picture(format), type }));
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { signatureStampUrl: state.current });
    const upload = state.uploads.at(-1);
    assert.match(upload.name, /^schools\/school-a\/turmas\/turma-a\/pautas\/stamp-.*\.png$/);
    assert.equal(upload.options.contentType, "image/png");
    const metadata = await sharp(upload.buffer).metadata();
    assert.equal(metadata.format, "png");
    assert.equal(metadata.width, 1000);
    assert.equal(metadata.height, 500);
    assert.equal(metadata.hasAlpha, true);
  }
  assert.equal(new Set(state.uploads.map((u) => u.url)).size, 3);
  assert.equal(state.logs.length, 3);
  assert.deepEqual(state.logs[0].details, { turmaId: "turma-a", academicYear: "2025/2026" });
  assert.ok(state.queries.some((query) => query.includes("FOR UPDATE OF m")));
  assert.ok(state.queries.some((query) => query.includes('"School"') && query.includes("FOR UPDATE")));
  assert.ok(state.queries.some((query) => query.includes('"SchoolMembership"') && query.includes("FOR SHARE")));
  assert.equal((await DELETE(request("DELETE"))).status, 200);
  assert.equal(state.current, null);
  assert.equal(state.logs.length, 4);
  assert.deepEqual(await (await DELETE(request("DELETE"))).json(), { signatureStampUrl: null });
  assert.equal(state.logs.length, 4);
  assert.deepEqual(state.deleted, []);
});

test("rejects malformed, oversized, spoofed, truncated, unsupported and ambiguous uploads", async () => {
  const { state, POST, DELETE } = setup();
  const png = await picture();
  for (const input of [
    {}, { bytes: Buffer.from("not an image") }, { bytes: png, type: "image/jpeg" },
    { bytes: png.subarray(0, 40) }, { bytes: png, type: "image/gif" },
    { bytes: Buffer.alloc(5 * 1024 * 1024 + 1) }, { bytes: png, duplicate: true },
  ]) assert.equal((await POST(request("POST", input))).status, 400);
  assert.equal((await DELETE(request("DELETE", { bytes: png }))).status, 400);
  assert.equal((await POST(new Request("http://localhost/api/pautas/stamp", { method: "POST", body: "invalid" }))).status, 400);
  assert.equal(state.uploads.length, 0);
});

test("requires active ADMIN, scoped turma/year, open year and an existing matrix", async () => {
  const { state, POST, DELETE } = setup();
  const png = await picture();
  state.user = null;
  assert.equal((await POST(request("POST", { bytes: png }))).status, 401);
  state.user = { id: "admin", name: "Admin" };
  state.context.role = "DIRECCAO";
  assert.equal((await DELETE(request("DELETE"))).status, 403);
  state.context.role = "ADMIN";
  state.member = false;
  assert.equal((await POST(request("POST", { bytes: png }))).status, 403);
  state.member = true; state.active = false;
  assert.equal((await DELETE(request("DELETE"))).status, 403);
  state.active = true; state.context.schoolId = "school-b";
  assert.equal((await POST(request("POST", { bytes: png }))).status, 403);
  state.context.schoolId = "school-a"; state.context.academicYear = "2024/2025";
  assert.equal((await DELETE(request("DELETE"))).status, 404);
  state.context.academicYear = "2025/2026";
  assert.equal((await DELETE(request("DELETE", { turmaId: "other" }))).status, 404);
  state.closed = true;
  assert.equal((await POST(request("POST", { bytes: png }))).status, 423);
  state.closed = false; state.matrix = false;
  assert.equal((await DELETE(request("DELETE"))).status, 409);
  assert.equal(state.uploads.length, 0);
});

test("revalidates after upload and removes only unreferenced new files on failure", async () => {
  const { state, POST, DELETE } = setup();
  const png = await picture();
  state.current = "old";
  state.afterPut = async () => { state.closed = true; };
  assert.equal((await POST(request("POST", { bytes: png }))).status, 423);
  assert.deepEqual(state.deleted, [state.uploads[0].url]);
  assert.equal(state.current, "old");
  state.afterPut = null; state.closed = false; state.failLog = true;
  assert.equal((await POST(request("POST", { bytes: png }))).status, 500);
  assert.equal(state.current, "old");
  assert.equal(state.deleted.at(-1), state.uploads.at(-1).url);
  assert.equal((await DELETE(request("DELETE"))).status, 500);
  assert.equal(state.current, "old");
  state.failLog = false; state.failUpdate = true;
  state.afterPut = async (url) => { state.references.push(url); };
  const count = state.deleted.length;
  assert.equal((await POST(request("POST", { bytes: png }))).status, 500);
  assert.equal(state.deleted.length, count);
  state.references = []; state.failReferenceCheck = true; state.afterPut = null;
  assert.equal((await POST(request("POST", { bytes: png }))).status, 500);
  assert.equal(state.deleted.length, count);
});

test("an uncertain commit does not trigger destructive blob cleanup", async () => {
  const { state, POST } = setup();
  state.failCommit = true;
  assert.equal((await POST(request("POST", { bytes: await picture() }))).status, 500);
  assert.equal(state.uploads.length, 1);
  assert.deepEqual(state.deleted, []);
});

test("concurrent replacements and deletion never delete old or winning blobs", async () => {
  const { state, POST, DELETE } = setup();
  state.current = "old-shared";
  const png = await picture();
  const results = await Promise.all([
    POST(request("POST", { bytes: png })), POST(request("POST", { bytes: png })), DELETE(request("DELETE")),
  ]);
  assert.deepEqual(results.map((res) => res.status), [200, 200, 200]);
  assert.equal(state.logs.length, 3);
  assert.deepEqual(state.deleted, []);
  assert.ok(state.current === null || state.uploads.some((entry) => entry.url === state.current));
});