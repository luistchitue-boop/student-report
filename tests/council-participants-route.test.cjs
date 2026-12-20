/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { NextRequest } = require("next/server");

const filename = path.resolve(__dirname, "../src/app/api/pautas/conselho/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function setup() {
  const state = {
    user: { id: "user" },
    school: { schoolId: "school", academicYear: "2026/2027", role: "ADMIN" },
    turma: { id: "turma", schoolId: "school", academicYear: "2026/2027" },
    closed: false, closureCalls: [], records: [], writes: [], failWrite: false,
  };
  const prisma = {
    turma: { findFirst: async ({ where }) => {
      const turma = state.turma;
      return turma && where.id === turma.id && where.schoolId === turma.schoolId && where.academicYear === turma.academicYear ? { id: turma.id } : null;
    } },
    conselhoNotas: {
      upsert: async (args) => {
        state.writes.push(args);
        if (state.failWrite) throw new Error("write failed");
        const key = args.where.turmaId_periodKey;
        let record = state.records.find((item) => item.turmaId === key.turmaId && item.periodKey === key.periodKey);
        if (record) Object.assign(record, args.update);
        else {
          record = { id: `c${state.records.length}`, ata: "", deliberacoes: [], ...args.create };
          state.records.push(record);
        }
        return Object.fromEntries(Object.keys(args.select).map((field) => [field, record[field]]));
      },
      findUnique: async ({ where }) => state.records.find((item) => item.turmaId === where.turmaId_periodKey.turmaId && item.periodKey === where.turmaId_periodKey.periodKey) ?? null,
    },
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, ConselhoTipo: { TRIMESTRAL: "TRIMESTRAL", FINAL: "FINAL" } },
    "@/auth": { auth: async () => state.user ? { user: state.user } : null },
    "@/lib/school-context": { getSchoolContext: async () => state.school },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isTurmaAcademicYearClosed: async (...args) => { state.closureCalls.push(args); return state.closed; } },
  };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => id in mocks ? mocks[id] : require(id);
  mod._compile(code, filename);
  const base = { turmaId: "turma", tipo: "TRIMESTRAL", periodKey: "TRIMESTRAL-II", trimester: "II", participantes: "Ana e Pedro" };
  async function patch(data = base) {
    const response = await mod.exports.PATCH(new Request("http://localhost/api/pautas/conselho", { method: "PATCH", body: typeof data === "string" ? data : JSON.stringify(data) }));
    return { status: response.status, body: await response.json() };
  }
  async function get(periodKey = base.periodKey) {
    const response = await mod.exports.GET(new NextRequest(`http://localhost/api/pautas/conselho?turmaId=turma&periodKey=${periodKey}`));
    return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
  }
  return { state, prisma, base, patch, get };
}

test("PATCH updates only participants, preserving meeting date, minutes and deliberations; GET remains complete", async () => {
  const { state, base, patch, get } = setup();
  const meetingDate = new Date("2026-03-20T12:00:00.000Z");
  state.records.push({ id: "existing", turmaId: "turma", periodKey: base.periodKey, tipo: "TRIMESTRAL", trimester: "II", fase: null, meetingDate, participantes: "Antes", ata: "Ata original", deliberacoes: [{ studentId: "s1", decisao: "MANTER_RESULTADO", observacao: "Original" }] });
  const before = structuredClone(state.records[0]);
  const result = await patch({ ...base, participantes: "  Novos participantes  ", meetingDate: "2030-01-01", ata: "Substituída", deliberacoes: [] });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { success: true, conselho: { participantes: "Novos participantes", meetingDate: meetingDate.toISOString() } });
  assert.deepEqual(state.records[0], { ...before, participantes: "Novos participantes" });
  assert.deepEqual(state.writes[0].update, { participantes: "Novos participantes" });
  assert.deepEqual(state.writes[0].select, { participantes: true, meetingDate: true });
  const read = await get();
  assert.equal(read.status, 200);
  assert.equal(read.cache, "private, no-store");
  assert.deepEqual(read.body.conselho, JSON.parse(JSON.stringify(state.records[0])));
});

test("creates trimester and final councils with server time and correct period fields", async () => {
  const { state, base, patch } = setup();
  const before = Date.now();
  const first = await patch({ ...base, meetingDate: "2000-01-01", ata: "ignored", deliberacoes: [{ studentId: "ignored" }] });
  const after = Date.now();
  assert.equal(first.status, 200);
  const record = state.records[0];
  assert.ok(record.meetingDate.getTime() >= before && record.meetingDate.getTime() <= after);
  assert.deepEqual({ tipo: record.tipo, trimester: record.trimester, fase: record.fase, ata: record.ata, deliberacoes: record.deliberacoes }, { tipo: "TRIMESTRAL", trimester: "II", fase: null, ata: "", deliberacoes: [] });
  assert.deepEqual(first.body.conselho, { participantes: base.participantes, meetingDate: record.meetingDate.toISOString() });
  for (const fase of ["ANTES_EXAMES", "APOS_EXAMES_ORDINARIOS", "APOS_EXAMES_RECURSO"]) {
    assert.equal((await patch({ ...base, tipo: "FINAL", periodKey: `FINAL-${fase}`, fase })).status, 200);
    const final = state.records.at(-1);
    assert.equal(final.tipo, "FINAL");
    assert.equal(final.trimester, null);
    assert.equal(final.fase, fase);
  }
});

test("requires an authenticated administrator, scoped turma and an open academic year", async () => {
  const { state, prisma, patch, get } = setup();
  state.user = null;
  assert.equal((await patch()).status, 401);
  state.user = { id: "user" };
  state.school = null;
  assert.equal((await patch()).status, 403);
  state.school = { schoolId: "school", academicYear: "2026/2027", role: "COORDENADOR" };
  assert.equal((await patch()).status, 403);
  state.school.role = "DIRECCAO";
  assert.equal((await patch()).status, 403);
  state.school.role = "ADMIN";
  state.turma.schoolId = "other";
  assert.equal((await patch()).status, 404);
  state.turma.schoolId = "school";
  state.turma.academicYear = "2025/2026";
  assert.equal((await patch()).status, 404);
  state.turma.academicYear = "2026/2027";
  state.closed = true;
  assert.deepEqual(await patch(), { status: 423, body: { error: "Ano fechado" } });
  assert.deepEqual(state.closureCalls.at(-1), [prisma, "school", "turma"]);
  assert.equal((await get()).status, 200);
  assert.equal(state.writes.length, 0);
  state.closed = false;
  state.school.academicYear = null;
  assert.equal((await patch()).status, 200);
});

test("rejects malformed JSON, invalid periods and invalid or overlong participants without writing", async () => {
  const { state, base, patch } = setup();
  for (const input of ["{", "null", "[]", "42"]) assert.equal((await patch(input)).status, 400, input);
  const invalid = [
    { turmaId: "" }, { turmaId: "  " }, { turmaId: null }, { tipo: "OTHER" }, { tipo: null },
    { periodKey: "TRIMESTRAL-III" }, { periodKey: null }, { trimester: "IV" }, { trimester: ["II"] },
    { tipo: "FINAL", periodKey: "FINAL-ANTES_EXAMES", fase: "INVALID" },
    { tipo: "FINAL", periodKey: "FINAL-ANTES_EXAMES" },
    { participantes: undefined }, { participantes: null }, { participantes: 42 }, { participantes: [] },
    { participantes: "x".repeat(4001) }, { participantes: " ".repeat(4001) },
  ];
  for (const changes of invalid) assert.equal((await patch({ ...base, ...changes })).status, 400, JSON.stringify(changes));
  assert.equal(state.writes.length, 0);
  assert.equal((await patch({ ...base, participantes: "x".repeat(4000) })).status, 200);
  assert.equal(state.records[0].participantes.length, 4000);
  assert.equal((await patch({ ...base, participantes: "" })).status, 200);
  assert.equal(state.records[0].participantes, "");
});

test("reports database failures as 500", async () => {
  const { state, patch } = setup();
  state.failWrite = true;
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await patch()).status, 500);
  } finally { console.error = originalError; }
});