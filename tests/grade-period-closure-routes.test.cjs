/* eslint-disable @typescript-eslint/no-require-imports -- Load routes with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");

function loadTypeScript(relativePath, mocks = {}) {
  const filename = path.resolve(root, relativePath);
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => id in mocks ? mocks[id] : require(id);
  mod._compile(output, filename);
  return mod.exports;
}

const closureHelpers = loadTypeScript("src/lib/grade-period-closures.ts");
const teacherSubjectHelpers = { hasTeacherSubjectAssignment: async () => false, getTeacherAssignedSubjectNames: async () => [] };
const weeklyPeriod = {
  key: "2026-10-05",
  start: new Date("2026-10-05T12:00:00Z"),
  end: new Date("2026-10-09T12:00:00Z"),
};

function makeClosureDatabase(state) {
  return {
    findUnique: async ({ where }) => {
      const context = where.turmaId_periodType_periodKey_assessmentType;
      return state.closed && state.closed.turmaId === context.turmaId && state.closed.periodType === context.periodType
        && state.closed.periodKey === context.periodKey && state.closed.assessmentType === context.assessmentType ? { id: "closed-grade-period" } : null;
    },
  };
}

function setupMiniPauta() {
  const state = { writes: 0, closed: { turmaId: "turma", periodType: "MONTHLY", periodKey: "2026-10", assessmentType: "AC1" } };
  const prisma = {
    gradePeriodClosure: makeClosureDatabase(state),
    turma: { findFirst: async () => ({ id: "turma", gradeScale: 20, educationType: "ENSINO_TECNICO", subjects: [{ name: "Matemática" }], students: [{ id: "student", name: "Student" }] }) },
    grade: { findFirst: async () => null, create: async () => { state.writes++; }, update: async () => { state.writes++; } },
    $transaction: async (callback) => callback(prisma),
  };
  const mocks = {
    "@prisma/client": { ...require("@prisma/client"), PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/activity-log": { describeActorName: () => "Admin", createActivityLog: async () => {} },
    "@/lib/weekly-coordination": { formatPeriodDate: (date) => date.toISOString().slice(0, 10), getWeeklyCoordinationPeriods: () => [weeklyPeriod] },
    "@/lib/closed-periods": { isTurmaWeeklyPeriodClosed: async () => false },
    "@/lib/school-context": { getSchoolContext: async () => ({ schoolId: "school", academicYear: "2026/2027", role: "ADMIN" }) },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isTurmaAcademicYearClosed: async () => false },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({}) },
    "@/lib/grade-period-closures": closureHelpers,
    "@/lib/teacher-subject-access": teacherSubjectHelpers,
  };
  const route = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const post = (body) => route.POST(new Request("http://localhost/api/mini-pauta", { method: "POST", body: JSON.stringify(body) }));
  return { state, post };
}

function setupStudentRecord() {
  const state = {
    writes: 0,
    closed: { turmaId: "turma", periodType: "TRIMESTER", periodKey: "II", assessmentType: "NPT" },
    grade: {
      id: "grade", studentId: "student", subject: "Matemática", value: 8, term: "Trimestral:II", assessmentType: "NPT", trimester: "II",
      student: { id: "student", turmaId: "turma", turma: { id: "turma", turmaId: "turma", gradeScale: 20, academicYear: "2026/2027", educationType: "ENSINO_TECNICO", subjects: [{ name: "Matemática" }] } },
    },
  };
  const prisma = {
    gradePeriodClosure: makeClosureDatabase(state),
    student: { findFirst: async () => ({ turma: { id: "turma", gradeScale: 20, educationType: "ENSINO_TECNICO", subjects: [{ name: "Matemática" }] } }) },
    grade: {
      create: async () => { state.writes++; },
      findFirst: async () => state.grade,
      update: async () => { state.writes++; },
      delete: async () => { state.writes++; },
    },
    absence: {},
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/activity-log": { describeActorName: () => "Admin", createActivityLog: async () => {} },
    "@/lib/closed-periods": { isTurmaDateClosed: async () => false, isTurmaWeeklyPeriodClosed: async () => false },
    "@/lib/school-context": { getSchoolContext: async () => ({ schoolId: "school", academicYear: "2026/2027", role: "ADMIN", closedAcademicYears: [] }) },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isStudentAcademicYearClosed: async () => false },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({}) },
    "@/lib/grade-period-closures": closureHelpers,
    "@/lib/teacher-subject-access": teacherSubjectHelpers,
  };
  const route = loadTypeScript("src/app/api/student-record/route.ts", mocks);
  const post = (body) => route.POST(new Request("http://localhost/api/student-record", { method: "POST", body: JSON.stringify(body) }));
  const patch = (body) => route.PATCH(new Request("http://localhost/api/student-record", { method: "PATCH", body: JSON.stringify(body) }));
  const remove = () => route.DELETE(new Request("http://localhost/api/student-record?type=grade&id=grade", { method: "DELETE" }));
  return { state, post, patch, remove };
}

function setupPautas() {
  const state = {
    writes: 0,
    closed: { turmaId: "turma", periodType: "MONTHLY", periodKey: "2026-10", assessmentType: "AC1" },
  };
  const prisma = {
    gradePeriodClosure: makeClosureDatabase(state),
    turma: { findFirst: async () => ({
      id: "turma", name: "Turma", educationType: "ENSINO_GERAL", isInternship: false, gradeScale: 20,
      matrizCurricular: { id: "matrix", classe: 10, disciplinas: [{ id: "subject-config", disciplina: "Matemática", temExameFinal: false }] },
      subjects: [{ name: "Matemática" }], students: [],
    }) },
    student: { findFirst: async () => ({ id: "student" }) },
    pautaAvaliacaoTrimestral: { upsert: async () => { state.writes++; return { id: "assessment" }; } },
  };
  const mocks = {
    "@prisma/client": { ...require("@prisma/client"), PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ schoolId: "school", academicYear: "2026/2027", role: "ADMIN" }) },
    "@/lib/student-roster-order": { studentRosterOrderBy: { name: "asc" } },
    "@/lib/pauta-calculator": {},
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isTurmaAcademicYearClosed: async () => false },
    "@/lib/pauta-export": {},
    "@/lib/trimester-periods": {},
    "@/lib/student-trimester-bulletin": {},
    "@/lib/report-observations": {},
    "@/lib/report-avatar": {},
    "@/lib/pauta-signature-stamp": {},
    "@/lib/turma-documents-pdf": { loadTurmaDocumentLogo: async () => null },
    "@/lib/school-report-email": { makeSchoolWebsiteQrTarget: () => null },
    "qrcode": { toDataURL: async () => null },
    "@/lib/grade-period-closures": closureHelpers,
  };
  const route = loadTypeScript("src/app/api/pautas/route.ts", mocks);
  const put = (assessment) => route.PUT(new Request("http://localhost/api/pautas", { method: "PUT", body: JSON.stringify({ turmaId: "turma", action: "save-trimester", studentId: "student", subject: "Matemática", assessment }) }));
  return { state, put };
}

test("mini-pauta blocks monthly AC1 and trimester assessments before any grade writes", async () => {
  const { state, post } = setupMiniPauta();
  const monthly = await post({ turmaId: "turma", subject: "Matemática", weekStart: "2026-10-05", weekEnd: "2026-10-09", grades: [{ studentId: "student", value: 12 }] });
  assert.equal(monthly.status, 403);
  assert.equal((await monthly.json()).error, "A nota AC1 de 2026-10 está fechada para esta turma.");
  assert.equal(state.writes, 0);
  state.closed = { turmaId: "turma", periodType: "TRIMESTER", periodKey: "II", assessmentType: "NPP" };
  const trimester = await post({ turmaId: "turma", subject: "Matemática", assessmentType: "NPP", trimester: "II", grades: [{ studentId: "student", value: 12 }] });
  assert.equal(trimester.status, 403);
  assert.equal((await trimester.json()).error, "A nota NPP do II trimestre está fechada para esta turma.");
  assert.equal(state.writes, 0);
});

test("student-record POST, PATCH and DELETE enforce trimester closures without writes", async () => {
  const { state, post, patch, remove } = setupStudentRecord();
  const posted = await post({ studentId: "student", grades: [{ subject: "Matemática", value: 12, term: "Trimestral:II", assessmentType: "NPT", trimester: "II" }] });
  assert.equal(posted.status, 403);
  assert.equal((await posted.json()).error, "A nota NPT do II trimestre está fechada para esta turma.");
  state.grade = { ...state.grade, term: "Semanal:2026-09-07:2026-09-11", assessmentType: null, trimester: null };
  const patched = await patch({ type: "grade", id: "grade", value: 12, term: "Trimestral:II", assessmentType: "NPT", trimester: "II" });
  assert.equal(patched.status, 403);
  state.grade = { ...state.grade, term: "Trimestral:II", assessmentType: "NPT", trimester: "II" };
  const deleted = await remove();
  assert.equal(deleted.status, 403);
  assert.equal(state.writes, 0);
});

test("pauta save-trimester maps MAC and NPT fields to their closed periods", async () => {
  const { state, put } = setupPautas();
  let response = await put({ mac1: 10, npt1: null, mac2: null, npt2: null, mac3: null, npt3: null });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "A nota AC1 de 2026-10 está fechada para esta turma.");
  assert.equal(state.writes, 0);
  state.closed = { turmaId: "turma", periodType: "TRIMESTER", periodKey: "I", assessmentType: "AC2" };
  response = await put({ mac1: 10, npt1: null, mac2: null, npt2: null, mac3: null, npt3: null });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "A nota AC2 do I trimestre está fechada para esta turma.");
  assert.equal(state.writes, 0);
  state.closed = { turmaId: "turma", periodType: "TRIMESTER", periodKey: "II", assessmentType: "NPT" };
  response = await put({ mac1: null, npt1: null, mac2: null, npt2: 12, mac3: null, npt3: null });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "A nota NPT do II trimestre está fechada para esta turma.");
  assert.equal(state.writes, 0);
});
