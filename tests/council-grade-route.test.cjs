/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/pautas/conselho/grades/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function setup() {
  const state = {
    user: { id: "user", name: "Direção" },
    school: { schoolId: "school", academicYear: "2026/2027", role: "ADMIN" },
    turma: { id: "turma", schoolId: "school", academicYear: "2026/2027", assigned: true, gradeScale: 20, educationType: "ENSINO_TECNICO", subjects: [{ name: "Matemática" }], matrizCurricular: { classe: 12, disciplinas: [{ id: "config", disciplina: "Matemática", temExameFinal: false }] } },
    student: { id: "student", turmaId: "turma", active: true },
    grades: [], fallback: { matrizDisciplinaId: "config", studentId: "student", mac1: 11, npt1: 8, npt2: 9, npt3: 10 },
    closed: false, gradeClosure: false, logs: [], failLog: false, failWrite: false, transactions: 0,
  };
  const tx = {
    turma: { findFirst: async ({ where }) => {
      const t = state.turma;
      if (!t || where.id !== t.id || where.schoolId !== t.schoolId || where.academicYear !== t.academicYear || (where.direccaoAssignments && !t.assigned)) return null;
      return t;
    } },
    $queryRaw: async (_strings, studentId, turmaId) => state.student && state.student.id === studentId && state.student.turmaId === turmaId && state.student.active ? [{ id: studentId }] : [],
    grade: {
      deleteMany: async ({ where }) => { state.grades = state.grades.filter((grade) => !Object.entries(where).every(([key, value]) => grade[key] === value)); },
      create: async ({ data }) => { if (state.failWrite) throw new Error("write failed"); state.grades.push({ ...data }); },
    },
    pautaAvaliacaoTrimestral: { updateMany: async ({ where, data }) => {
      if (state.fallback && Object.entries(where).every(([key, value]) => state.fallback[key] === value)) Object.assign(state.fallback, data);
    } },
  };
  // Prisma applies both relation filters in the turma select.
  const findTurma = tx.turma.findFirst;
  tx.turma.findFirst = async (args) => {
    const turma = await findTurma(args);
    if (!turma) return null;
    const subject = args.select.subjects.where.name;
    return { ...turma, subjects: turma.subjects.filter((entry) => entry.name === subject), matrizCurricular: turma.matrizCurricular && { ...turma.matrizCurricular, disciplinas: turma.matrizCurricular.disciplinas.filter((entry) => entry.disciplina === subject) } };
  };
  const prisma = { $transaction: async (callback) => {
    state.transactions++;
    const grades = structuredClone(state.grades);
    const fallback = structuredClone(state.fallback);
    try { return await callback(tx); } catch (error) { state.grades = grades; state.fallback = fallback; throw error; }
  } };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => state.user ? { user: state.user } : null },
    "@/lib/school-context": { getSchoolContext: async () => state.school },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isTurmaAcademicYearClosed: async () => state.closed },
    "@/lib/grade-period-closures": { getGradePeriodClosureError: async (_prisma, _turmaId, context) => state.gradeClosure ? `A nota ${context.assessmentType} do ${context.periodKey} trimestre está fechada para esta turma.` : null },
    "@/lib/activity-log": { describeActorName: (user) => user.name, createActivityLog: async (entry) => { if (state.failLog) throw new Error("log failed"); state.logs.push(entry); } },
  };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => id in mocks ? mocks[id] : require(id);
  mod._compile(code, filename);
  const base = { turmaId: "turma", studentId: "student", subject: "Matemática", trimester: "I", assessmentType: "NPT", value: 15 };
  async function post(data = base) {
    const response = await mod.exports.POST(new Request("http://localhost/api/pautas/conselho/grades", { method: "POST", body: typeof data === "string" ? data : JSON.stringify(data) }));
    return { status: response.status, body: await response.json() };
  }
  return { state, base, post };
}

test("authentication, school, year and assigned direction are enforced", async () => {
  const { state, post } = setup();
  state.user = null;
  assert.equal((await post()).status, 401);
  state.user = { id: "user" };
  state.school = null;
  assert.equal((await post()).status, 403);
  state.school = { schoolId: "school", academicYear: "2026/2027", role: "COORDENADOR" };
  assert.equal((await post()).status, 403);
  state.school.role = "DIRECCAO";
  state.turma.assigned = false;
  assert.equal((await post()).status, 404);
  state.turma.assigned = true;
  state.turma.schoolId = "other";
  assert.equal((await post()).status, 404);
  state.turma.schoolId = "school";
  state.turma.academicYear = "2025/2026";
  assert.equal((await post()).status, 404);
  state.turma.academicYear = "2026/2027";
  state.closed = true;
  assert.equal((await post()).status, 423);
  state.closed = false;
  assert.equal((await post()).status, 200);
});

test("closed trimester NPT blocks council writes before changing stored grades or fallback", async () => {
  const { state, base, post } = setup();
  state.grades = [{ ...base, value: 7 }];
  state.gradeClosure = true;
  const result = await post();
  assert.equal(result.status, 403);
  assert.equal(result.body.error, "A nota NPT do I trimestre está fechada para esta turma.");
  assert.deepEqual(state.grades, [{ ...base, value: 7 }]);
  assert.equal(state.fallback.npt1, 8);
  assert.equal(state.logs.length, 0);
  assert.equal(state.transactions, 1);
});

test("rejects malformed input, unsupported types and grades outside both scales", async () => {
  const { state, base, post } = setup();
  assert.equal((await post("{" )).status, 400);
  for (const changes of [{ trimester: "IV" }, { assessmentType: "AC2" }, { assessmentType: "NPP" }, { value: "10" }, { value: -1 }, { value: 20.01 }, { value: null, studentId: "" }, { value: undefined }]) {
    assert.equal((await post({ ...base, ...changes })).status, 400, JSON.stringify(changes));
  }
  state.turma.gradeScale = 10;
  assert.equal((await post({ ...base, value: 10.01 })).status, 400);
  assert.equal((await post({ ...base, value: 0 })).status, 200);
  assert.equal((await post({ ...base, value: 10 })).status, 200);
});

test("checks active membership, subject, matrix, class and assessment rules", async () => {
  const { state, base, post } = setup();
  state.student.active = false;
  assert.equal((await post()).status, 400);
  state.student.active = true;
  state.student.turmaId = "other";
  assert.equal((await post()).status, 400);
  state.student.turmaId = "turma";
  assert.equal((await post({ ...base, subject: "História" })).status, 400);
  const matrix = state.turma.matrizCurricular;
  state.turma.matrizCurricular = null;
  assert.equal((await post()).status, 400);
  state.turma.matrizCurricular = matrix;
  matrix.classe = 13;
  assert.equal((await post()).status, 400);
  matrix.classe = 12;
  state.turma.educationType = "ENSINO_GERAL";
  assert.equal((await post({ ...base, assessmentType: "NPP" })).status, 400);
  state.turma.educationType = "ENSINO_TECNICO";
  matrix.disciplinas[0].temExameFinal = true;
  assert.equal((await post({ ...base, trimester: "III" })).status, 400);
  assert.equal((await post({ ...base, trimester: "II" })).status, 200);
  state.turma.educationType = "ENSINO_GERAL";
  assert.equal((await post({ ...base, trimester: "III" })).status, 200);
  state.turma.educationType = "ENSINO_TECNICO";
  assert.equal((await post({ ...base, trimester: "III", assessmentType: "NPP" })).status, 400);
});

test("replaces duplicates with one mini-pauta grade and clears only the matching NPT fallback", async () => {
  const { state, base, post } = setup();
  state.grades = [
    { ...base, term: "legacy", value: 2 }, { ...base, term: "another", value: 3 },
    { ...base, assessmentType: "NPP", value: 4 }, { ...base, trimester: "II", value: 5 },
    { ...base, studentId: "other", value: 6 }, { ...base, subject: "História", value: 7 },
  ];
  assert.equal((await post()).status, 200);
  assert.deepEqual(state.grades.filter((g) => g.studentId === "student" && g.subject === base.subject && g.assessmentType === "NPT" && g.trimester === "I"), [{ studentId: "student", subject: "Matemática", assessmentType: "NPT", trimester: "I", value: 15, term: "Trimestral:I" }]);
  assert.equal(state.grades.length, 5);
  assert.deepEqual(state.fallback, { matrizDisciplinaId: "config", studentId: "student", mac1: 11, npt1: null, npt2: 9, npt3: 10 });
  assert.equal(state.logs.length, 1);
  assert.equal(state.logs[0].details.values[0].value, 15);
  assert.equal((await post({ ...base, value: null })).status, 200);
  assert.equal(state.grades.length, 4);
  assert.equal(state.fallback.npt1, null);
  assert.equal(state.logs[1].action, "Removeu nota");
});

test("NPP edits and deletes are rejected for both roles without altering grades", async () => {
  const { state, base, post } = setup();
  state.grades = [{ ...base, assessmentType: "NPP", value: 12, term: "Trimestral:I" }];
  for (const role of ["ADMIN", "DIRECCAO"]) {
    state.school.role = role;
    for (const value of [15, null]) assert.equal((await post({ ...base, assessmentType: "NPP", value })).status, 400);
  }
  assert.equal(state.grades[0].value, 12);
  assert.equal(state.fallback.npt1, 8);
  assert.equal(state.logs.length, 0);
});

test("clearing a fallback-only NPT works", async () => {
  const { state, base, post } = setup();
  assert.equal(state.fallback.npt1, 8);
  assert.equal((await post({ ...base, trimester: "II", value: null })).status, 200);
  assert.equal(state.fallback.npt1, 8);
  assert.equal(state.fallback.npt2, null);
  assert.equal((await post({ ...base, trimester: "III", value: null })).status, 200);
  assert.equal(state.fallback.npt3, null);
});

test("failed write rolls back and failed activity logging does not report a committed write as failed", async () => {
  const { state, base, post } = setup();
  state.grades = [{ ...base, value: 5, term: "legacy" }];
  state.failWrite = true;
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await post()).status, 500);
    assert.equal(state.grades[0].value, 5);
    assert.equal(state.fallback.npt1, 8);
    assert.equal(state.logs.length, 0);
    state.failWrite = false;
    state.failLog = true;
    assert.equal((await post()).status, 200);
    assert.equal(state.grades[0].value, 15);
  } finally { console.error = originalError; }
});