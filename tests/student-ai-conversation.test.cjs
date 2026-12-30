/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/student/ai-conversation/route.ts");
let session = { user: { id: "student-user", role: "STUDENT", studentIdentityId: "identity-a" } };
let identity = { id: "identity-a" };
const prisma = { studentIdentity: { findFirst: async (query) => { assert.equal(query.where.id, "identity-a"); return identity; } } };
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod.require = (id) => id === "@prisma/client" ? { PrismaClient: class { constructor() { return prisma; } } }
  : id === "@/auth" ? { auth: async () => session }
    : id === "@/lib/academic-years" ? { DEFAULT_ACADEMIC_YEAR: "2026/2027" }
      : require(id);
const originalPrisma = globalThis.studentAiConversationPrisma;
delete globalThis.studentAiConversationPrisma;
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
if (originalPrisma !== undefined) globalThis.studentAiConversationPrisma = originalPrisma;
const { POST } = mod.exports;

test("student Tavus endpoint requires an authenticated student", async () => {
  const previous = session;
  session = null;
  try { assert.equal((await POST()).status, 401); }
  finally { session = previous; }
});

test("student Tavus endpoint rejects an inactive student identity", async () => {
  const previous = identity;
  identity = null;
  try { assert.equal((await POST()).status, 403); }
  finally { identity = previous; }
});

test("student Tavus endpoint creates a private unrecorded room without exposing its API key", async () => {
  const previous = {
    key: process.env.TAVUS_API_KEY,
    legacy: process.env.TAVUS,
    pal: process.env.TAVUS_PAL_ID,
    face: process.env.TAVUS_FACE_ID,
    fetch: globalThis.fetch,
  };
  process.env.TAVUS_API_KEY = "server-secret-test-key";
  delete process.env.TAVUS;
  process.env.TAVUS_PAL_ID = "approved-pal";
  delete process.env.TAVUS_FACE_ID;
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://tavusapi.com/v2/conversations");
    requestOptions = options;
    return Response.json({ conversation_id: "conversation-a", conversation_url: "https://tavus.daily.co/conversation-a", meeting_token: "short-token" });
  };
  try {
    const response = await POST();
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(requestOptions.headers["x-api-key"], "server-secret-test-key");
    const body = JSON.parse(requestOptions.body);
    assert.equal(body.pal_id, "approved-pal");
    assert.equal(body.require_auth, true);
    assert.equal(body.properties.enable_recording, false);
    assert.equal(body.properties.max_call_duration, 900);
    assert.equal(result.conversationUrl, "https://tavus.daily.co/conversation-a");
    assert.equal(result.meetingToken, "short-token");
    assert.equal(JSON.stringify(result).includes("server-secret-test-key"), false);
    assert.match(response.headers.get("cache-control"), /no-store/);
  } finally {
    if (previous.key === undefined) delete process.env.TAVUS_API_KEY; else process.env.TAVUS_API_KEY = previous.key;
    if (previous.legacy === undefined) delete process.env.TAVUS; else process.env.TAVUS = previous.legacy;
    if (previous.pal === undefined) delete process.env.TAVUS_PAL_ID; else process.env.TAVUS_PAL_ID = previous.pal;
    if (previous.face === undefined) delete process.env.TAVUS_FACE_ID; else process.env.TAVUS_FACE_ID = previous.face;
    globalThis.fetch = previous.fetch;
  }
});