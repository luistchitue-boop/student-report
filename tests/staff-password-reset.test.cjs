/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked Prisma for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const bcrypt = require("bcryptjs");
const { createHash } = require("node:crypto");

const filename = path.resolve(__dirname, "../src/app/api/auth/staff-password-reset/route.ts");
const source = fs.readFileSync(filename, "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;

function setup({ valid = true, role = "PROFESSOR" } = {}) {
  delete globalThis.staffPasswordResetPrisma;
  const token = "one-time-random-token";
  const state = {
    token: { id: "token-a", userId: "user-a", schoolId: "school-a", tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60_000), usedAt: null },
    user: { email: "teacher@example.test", schoolMemberships: [{ schoolId: "school-a", role }] },
    passwordHash: "old-hash",
    otherTokensRevoked: 0,
  };
  const prisma = {
    staffPasswordResetToken: {
      findFirst: async ({ where }) => valid && state.token.usedAt === null && where.tokenHash === state.token.tokenHash && state.token.expiresAt > new Date() ? { ...state.token, user: state.user } : null,
      updateMany: async ({ where, data }) => {
        if (where.id === state.token.id && state.token.usedAt === null && state.token.expiresAt > where.expiresAt.gt) {
          state.token.usedAt = data.usedAt;
          return { count: 1 };
        }
        if (where.userId === state.token.userId) { state.otherTokensRevoked++; return { count: 0 }; }
        return { count: 0 };
      },
    },
    user: { update: async ({ data }) => { state.passwordHash = data.password; return {}; } },
    $transaction: async (callback) => callback(prisma),
  };
  const mockRequire = (id) => id === "@prisma/client" ? { PrismaClient: class { constructor() { return prisma; } } } : require(id);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = mockRequire;
  mod._compile(code, filename);
  return { token, state, post: async (body) => {
    const response = await mod.exports.POST(new Request("http://localhost/api/auth/staff-password-reset", { method: "POST", body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  } };
}

test("sets a new staff password with a valid token and consumes it", async () => {
  const { token, state, post } = setup();
  const result = await post({ token, password: "new-secure-password" });
  assert.equal(result.status, 200);
  assert.equal(result.body.email, "teacher@example.test");
  assert.equal(await bcrypt.compare("new-secure-password", state.passwordHash), true);
  assert.ok(state.token.usedAt instanceof Date);
});

test("rejects expired, reused, or invalid tokens", async () => {
  const { post } = setup({ valid: false });
  const result = await post({ token: "invalid", password: "new-secure-password" });
  assert.equal(result.status, 400);
});

test("rejects reset requests from accounts without an eligible school membership", async () => {
  const { token, post } = setup({ role: "ADMIN" });
  const result = await post({ token, password: "new-secure-password" });
  assert.equal(result.status, 400);
});

test("requires a strong password and bounds the token payload", async () => {
  const { token, post } = setup();
  assert.equal((await post({ token, password: "short" })).status, 400);
  assert.equal((await post({ token: "x".repeat(201), password: "new-secure-password" })).status, 400);
});

test("reset page and admin controls use staff email as the login username", () => {
  const page = fs.readFileSync(path.resolve(__dirname, "../src/app/auth/staff/reset-password-form.tsx"), "utf8");
  const admin = fs.readFileSync(path.resolve(__dirname, "../src/app/admin/admin-client.tsx"), "utf8");
  assert.match(page, /setEmail\(result\.email \?\? ""\)/);
  assert.match(admin, /value=\{selectedTeacher\.user\.email\}/);
  assert.match(admin, /Gerar ligação/);
});
