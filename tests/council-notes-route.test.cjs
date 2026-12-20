/* eslint-disable @typescript-eslint/no-require-imports -- Load routes with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { NextRequest } = require("next/server");

const root = path.resolve(__dirname, "../src/app/api/pautas/conselho");

function setup() {
  const state = {
    user: { id: "user", name: "Direção" },
    school: { schoolId: "school", academicYear: "2026/2027", role: "ADMIN" },
    turma: { id: "turma", schoolId: "school", academicYear: "2026/2027", assignedUsers: ["user"] },
    students: [{ id: "student", turmaId: "turma", active: true, name: "Ana", avatarUrl: null }],
    councils: [], children: [], writes: [], logs: [], closed: false, closureCalls: [], failChild: false, failLog: false,
  };
  const turmaFind = async ({ where }) => {
    const t = state.turma;
    if (!t || where.id !== t.id || where.schoolId !== t.schoolId || where.academicYear !== t.academicYear) return null;
    if (where.direccaoAssignments && !t.assignedUsers.includes(where.direccaoAssignments.some.teacher.userId)) return null;
    return { id: t.id };
  };
  const studentFind = async ({ where }) => state.students.find((s) => s.id === where.id && s.turmaId === where.turmaId && s.active === where.active) ?? null;
  const tx = {
    turma: { findFirst: turmaFind },
    student: { findFirst: studentFind },
    conselhoNotas: { upsert: async (args) => {
      state.writes.push({ model: "parent", args });
      const { turmaId, periodKey } = args.where.turmaId_periodKey;
      let record = state.councils.find((c) => c.turmaId === turmaId && c.periodKey === periodKey);
      if (record) Object.assign(record, args.update);
      else {
        record = { id: `c${state.councils.length + 1}`, fase: null, participantes: "", ata: "", ...args.create };
        state.councils.push(record);
      }
      return { id: record.id };
    } },
    conselhoNotaAluno: { upsert: async (args) => {
      state.writes.push({ model: "child", args });
      if (state.failChild) throw new Error("write failed");
      const { conselhoId, studentId } = args.where.conselhoId_studentId;
      let child = state.children.find((c) => c.conselhoId === conselhoId && c.studentId === studentId);
      if (child) Object.assign(child, args.update);
      else {
        child = { id: `n${state.children.length + 1}`, decisao: "PENDENTE", comportamento: null, ...args.create };
        state.children.push(child);
      }
      return { id: child.id, observacao: child.observacao };
    } },
  };
  const prisma = {
    turma: { findFirst: turmaFind },
    student: { findFirst: studentFind },
    conselhoNotas: { findUnique: async ({ where }) => {
      const { turmaId, periodKey } = where.turmaId_periodKey;
      const parent = state.councils.find((c) => c.turmaId === turmaId && c.periodKey === periodKey);
      return parent ? { ...parent, deliberacoes: state.children.filter((c) => c.conselhoId === parent.id).map((c) => ({ ...c, student: state.students.find((s) => s.id === c.studentId) })) } : null;
    } },
    $transaction: async (callback) => {
      const snapshot = structuredClone({ councils: state.councils, children: state.children });
      try { return await callback(tx); } catch (error) { Object.assign(state, snapshot); throw error; }
    },
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, ConselhoTipo: { TRIMESTRAL: "TRIMESTRAL", FINAL: "FINAL" } },
    "@/auth": { auth: async () => state.user ? { user: state.user } : null },
    "@/lib/school-context": { getSchoolContext: async () => state.school },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isTurmaAcademicYearClosed: async (...args) => { state.closureCalls.push(args); return state.closed; } },
    "@/lib/activity-log": { describeActorName: (user) => user.name, createActivityLog: async (entry) => { if (state.failLog) throw new Error("log failed"); state.logs.push(entry); } },
  };
  function load(filename) {
    const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const mod = new Module(filename, module);
    mod.filename = filename;
    mod.paths = Module._nodeModulePaths(path.dirname(filename));
    mod.require = (id) => id in mocks ? mocks[id] : require(id);
    mod._compile(code, filename);
    return mod.exports;
  }
  const notesRoute = load(path.join(root, "notes/route.ts"));
  const councilRoute = load(path.join(root, "route.ts"));
  const base = { turmaId: "turma", periodKey: "TRIMESTRAL-II", studentId: "student", note: "  Boa evolução  " };
  async function post(data = base) {
    const response = await notesRoute.POST(new Request("http://localhost/api/pautas/conselho/notes", { method: "POST", body: typeof data === "string" ? data : JSON.stringify(data) }));
    return { status: response.status, body: await response.json() };
  }
  async function get(periodKey = base.periodKey) {
    const response = await councilRoute.GET(new NextRequest(`http://localhost/api/pautas/conselho?turmaId=turma&periodKey=${periodKey}`));
    return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
  }
  return { state, tx, base, post, get };
}

test("creates council and student observation with model defaults and exposes it through existing GET", async () => {
  const { state, base, post, get } = setup();
  const before = Date.now();
  assert.deepEqual(await post(), { status: 200, body: { success: true, note: "Boa evolução" } });
  const after = Date.now();
  const council = state.councils[0];
  assert.deepEqual({ turmaId: council.turmaId, periodKey: council.periodKey, tipo: council.tipo, trimester: council.trimester, fase: council.fase, participantes: council.participantes, ata: council.ata },
    { turmaId: "turma", periodKey: base.periodKey, tipo: "TRIMESTRAL", trimester: "II", fase: null, participantes: "", ata: "" });
  assert.ok(council.meetingDate.getTime() >= before && council.meetingDate.getTime() <= after);
  assert.deepEqual(state.children[0], { id: "n1", conselhoId: council.id, studentId: "student", situacaoCalculada: "", decisao: "PENDENTE", comportamento: null, observacao: "Boa evolução" });
  const read = await get();
  assert.equal(read.status, 200);
  assert.equal(read.cache, "private, no-store");
  assert.equal(read.body.conselho.deliberacoes[0].observacao, "Boa evolução");
  assert.equal(state.logs.length, 1);
  assert.deepEqual(state.logs[0].details, { turmaId: "turma", periodKey: base.periodKey, studentId: "student" });
  assert.equal(state.logs[0].entityId, "n1");
});

test("updates only the selected observation, preserving council metadata, decisions and other records", async () => {
  const { state, base, post, get } = setup();
  state.councils = [
    { id: "c1", turmaId: "turma", periodKey: base.periodKey, tipo: "TRIMESTRAL", trimester: "II", fase: null, meetingDate: new Date("2026-03-20T12:00:00Z"), participantes: "Ana e Pedro", ata: "Ata original" },
    { id: "c2", turmaId: "turma", periodKey: "TRIMESTRAL-I", tipo: "TRIMESTRAL", trimester: "I", meetingDate: new Date(), participantes: "Outro", ata: "Outra" },
  ];
  state.children = [
    { id: "n1", conselhoId: "c1", studentId: "student", situacaoCalculada: "TRANSITA", decisao: "PLANO_APOIO", comportamento: "Bom", observacao: "Antiga" },
    { id: "n2", conselhoId: "c1", studentId: "other", situacaoCalculada: "OUTRA", decisao: "REAVALIAR", comportamento: null, observacao: "Outra" },
    { id: "n3", conselhoId: "c2", studentId: "student", situacaoCalculada: "PENDENTE", decisao: "PENDENTE", comportamento: null, observacao: "Outro período" },
  ];
  const councils = structuredClone(state.councils);
  const children = structuredClone(state.children);
  assert.equal((await post({ ...base, note: "Nova", participantes: "alterados", decisao: "REAVALIAR", ata: "alterada" })).status, 200);
  assert.deepEqual(state.councils, councils);
  children[0].observacao = "Nova";
  assert.deepEqual(state.children, children);
  assert.deepEqual(state.writes[0].args.update, {});
  assert.deepEqual(state.writes[1].args.update, { observacao: "Nova" });
  assert.equal((await get()).body.conselho.deliberacoes[0].observacao, "Nova");
  assert.equal((await post({ ...base, note: "" })).status, 200);
  assert.equal(state.children[0].observacao, "");
  assert.equal(state.children[0].decisao, "PLANO_APOIO");
});

test("adds a student to an existing council without modifying its metadata or other deliberations", async () => {
  const { state, base, post } = setup();
  state.councils = [{ id: "existing", turmaId: "turma", periodKey: base.periodKey, tipo: "TRIMESTRAL", trimester: "II", meetingDate: new Date("2026-03-20T12:00:00Z"), participantes: "Participantes", ata: "Ata" }];
  state.children = [{ id: "other-note", conselhoId: "existing", studentId: "other", situacaoCalculada: "TRANSITA", decisao: "REAVALIAR", comportamento: "Bom", observacao: "Preservada" }];
  const council = structuredClone(state.councils[0]);
  const other = structuredClone(state.children[0]);
  assert.equal((await post()).status, 200);
  assert.deepEqual(state.councils[0], council);
  assert.deepEqual(state.children[0], other);
  assert.deepEqual(state.children[1], { id: "n2", conselhoId: "existing", studentId: "student", situacaoCalculada: "", decisao: "PENDENTE", comportamento: null, observacao: "Boa evolução" });
});

test("enforces authentication, role, direction assignment, school, year, student and closure", async () => {
  const { state, tx, post } = setup();
  state.user = null;
  assert.equal((await post()).status, 401);
  state.user = { id: "user" };
  state.school = null;
  assert.equal((await post()).status, 403);
  state.school = { schoolId: "school", academicYear: "2026/2027", role: "COORDENADOR" };
  assert.equal((await post()).status, 403);
  state.school.role = "DIRECCAO";
  state.turma.assignedUsers = ["another"];
  assert.equal((await post()).status, 404);
  state.turma.assignedUsers = ["user"];
  state.turma.schoolId = "other";
  assert.equal((await post()).status, 404);
  state.turma.schoolId = "school";
  state.turma.academicYear = "2025/2026";
  assert.equal((await post()).status, 404);
  state.turma.academicYear = "2026/2027";
  state.closed = true;
  assert.deepEqual(await post(), { status: 423, body: { error: "Ano fechado" } });
  assert.deepEqual(state.closureCalls.at(-1), [tx, "school", "turma"]);
  state.closed = false;
  state.students[0].active = false;
  assert.equal((await post()).status, 400);
  state.students[0].active = true;
  state.students[0].turmaId = "other";
  assert.equal((await post()).status, 400);
  state.students = [];
  assert.equal((await post()).status, 400);
  assert.equal(state.writes.length, 0);
  assert.equal(state.logs.length, 0);
  state.students = [{ id: "student", turmaId: "turma", active: true }];
  state.school.academicYear = null;
  assert.equal((await post()).status, 200);
  state.school.role = "ADMIN";
  state.turma.assignedUsers = [];
  assert.equal((await post()).status, 200);
});

test("rejects malformed or invalid input and accepts all trimester keys and 2000 characters", async () => {
  const { state, base, post } = setup();
  for (const data of ["{", "null", "[]", "42"]) assert.equal((await post(data)).status, 400);
  for (const changes of [
    { turmaId: "" }, { turmaId: "  " }, { studentId: null }, { studentId: "  " },
    { periodKey: "FINAL-ANTES_EXAMES" }, { periodKey: "TRIMESTRAL-IV" }, { periodKey: ["TRIMESTRAL-II"] }, { periodKey: " TRIMESTRAL-II" },
    { note: null }, { note: 123 }, { note: [] }, { note: undefined }, { note: "x".repeat(2001) }, { note: " ".repeat(2001) },
  ]) assert.equal((await post({ ...base, ...changes })).status, 400, JSON.stringify(changes));
  assert.equal(state.writes.length, 0);
  for (const trimester of ["I", "II", "III"]) {
    assert.equal((await post({ ...base, periodKey: `TRIMESTRAL-${trimester}`, note: "x".repeat(2000) })).status, 200);
    assert.equal(state.councils.at(-1).trimester, trimester);
    assert.equal(state.children.at(-1).observacao.length, 2000);
  }
});

test("failed child write rolls back parent and failed audit does not disguise a successful save", async () => {
  const { state, post } = setup();
  state.failChild = true;
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await post()).status, 500);
    assert.deepEqual(state.councils, []);
    assert.deepEqual(state.children, []);
    assert.deepEqual(state.logs, []);
    state.failChild = false;
    state.failLog = true;
    assert.equal((await post()).status, 200);
    assert.equal(state.children[0].observacao, "Boa evolução");
    state.failLog = false;
    state.failChild = true;
    const snapshot = structuredClone({ councils: state.councils, children: state.children });
    assert.equal((await post()).status, 500);
    assert.deepEqual({ councils: state.councils, children: state.children }, snapshot);
  } finally { console.error = originalError; }
});