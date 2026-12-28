/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");

function loadTypeScript(relativePath, mocks = {}) {
  const filename = path.resolve(root, relativePath);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

const assignmentHelper = loadTypeScript("src/lib/teacher-subject-access.ts");
const turma = {
  id: "turma-a", schoolId: "school-a", gradeScale: 20, educationType: "ENSINO_GERAL",
  subjects: [{ name: "Matemática" }, { name: "Física" }],
  students: [{ id: "student-a", name: "Ana", age: 16 }],
};

function routeMocks({ assigned = false, role = "COORDENADOR", student = null } = {}) {
  const state = { gradeWrites: 0, absenceWrites: 0, gradeReads: 0 };
  const prisma = {
    turma: { findFirst: async () => turma },
    teacherSubjectAssignment: {
      findFirst: async ({ where }) => assigned && where.teacher.userId === "teacher-user" && where.subject.turmaId === "turma-a" && where.subject.name === "Matemática" ? { teacherId: "teacher-a" } : null,
      findMany: async () => assigned ? [{ subject: { name: "Matemática" } }] : [],
    },
    grade: {
      findMany: async () => { state.gradeReads++; return []; },
      findFirst: async () => null,
      create: async () => { state.gradeWrites++; },
    },
    student: { findFirst: async () => student ?? { turma: { id: "turma-a", gradeScale: 20, educationType: "ENSINO_GERAL", subjects: turma.subjects } } },
    absence: { findMany: async () => [], createMany: async () => { state.absenceWrites++; } },
    $transaction: async (fn) => fn(prisma),
  };
  const mocks = {
    "@prisma/client": {
      PrismaClient: class { constructor() { return prisma; } },
      GradeAssessmentType: { AC2: "AC2", NPP: "NPP", NPT: "NPT" },
      Trimester: { I: "I", II: "II", III: "III" },
    },
    "next/server": { NextResponse: Object.assign(class extends Response {}, { json: (body, init) => Response.json(body, init) }) },
    "@/auth": { auth: async () => ({ user: { id: "teacher-user", name: "Professor" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ role, schoolId: "school-a", academicYear: "2026/2027", closedAcademicYears: [] }) },
    "@/lib/activity-log": { createActivityLog: async () => {}, describeActorName: () => "Professor" },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({}) },
    "@/lib/academic-year-closures": { isStudentAcademicYearClosed: async () => false, isTurmaAcademicYearClosed: async () => false, ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano lectivo fechado" },
    "@/lib/closed-periods": { isTurmaWeeklyPeriodClosed: async () => false, isTurmaDateClosed: async () => false },
    "@/lib/grade-period-closures": { getGradeAssessmentClosureError: async () => null },
    "@/lib/weekly-coordination": { formatPeriodDate: (date) => date.toISOString().slice(0, 10), getWeeklyCoordinationPeriods: () => [] },
    "@/lib/teacher-subject-access": assignmentHelper,
  };
  return { state, prisma, mocks };
}

test("subject access helper scopes assignments to teacher, turma, and subject", async () => {
  const queries = [];
  const client = { teacherSubjectAssignment: { findFirst: async (query) => { queries.push(query); return null; }, findMany: async () => [] } };
  assert.equal(await assignmentHelper.hasTeacherSubjectAssignment(client, "teacher-user", "turma-a", "Matemática"), false);
  assert.deepEqual(queries[0].where, { teacher: { userId: "teacher-user" }, subject: { turmaId: "turma-a", name: "Matemática" } });
});

test("mini-pauta refuses reads and writes in an unassigned discipline", async () => {
  const { state, mocks } = routeMocks();
  const { GET, POST } = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const read = await GET(new Request("http://localhost/api/mini-pauta?turmaId=turma-a&subject=Matemática&assessmentType=NPT&trimester=I"));
  assert.equal(read.status, 403);
  assert.equal(state.gradeReads, 0);
  const write = await POST(new Request("http://localhost/api/mini-pauta", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", subject: "Matemática", assessmentType: "NPT", trimester: "I", grades: [{ studentId: "student-a", value: 15 }] }) }));
  assert.equal(write.status, 403);
  assert.equal(state.gradeWrites, 0);
});

test("attendance book refuses to record absences in an unassigned discipline", async () => {
  const { state, mocks } = routeMocks();
  const { POST } = loadTypeScript("src/app/api/attendance-book/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/attendance-book", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", date: "2026-12-28", subject: "Matemática", studentIds: ["student-a"] }) }));
  assert.equal(response.status, 403);
  assert.equal(state.absenceWrites, 0);
});

test("an explicitly assigned teacher can record attendance for their discipline", async () => {
  const { state, mocks } = routeMocks({ assigned: true });
  const { POST } = loadTypeScript("src/app/api/attendance-book/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/attendance-book", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", date: "2026-12-28", subject: "Matemática", studentIds: ["student-a"] }) }));
  assert.equal(response.status, 200);
  assert.equal(state.absenceWrites, 1);
});

test("student-record refuses direct grade registration in an unassigned discipline", async () => {
  const { state, mocks } = routeMocks();
  const { POST } = loadTypeScript("src/app/api/student-record/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/student-record", { method: "POST", body: JSON.stringify({ studentId: "student-a", grades: [{ subject: "Matemática", value: 15, term: "Semanal:2026-12-28:2027-01-01" }] }) }));
  assert.equal(response.status, 403);
  assert.equal(state.gradeWrites, 0);
});

test("admin remains able to use mini-pauta without a subject assignment", async () => {
  const { state, mocks } = routeMocks({ role: "ADMIN" });
  const { GET } = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const response = await GET(new Request("http://localhost/api/mini-pauta?turmaId=turma-a&subject=Matemática&assessmentType=NPT&trimester=I"));
  assert.equal(response.status, 200);
  assert.equal(state.gradeReads, 1);
});

test("an explicitly assigned teacher can read and save grades for their subject", async () => {
  const { state, mocks } = routeMocks({ assigned: true });
  const { GET, POST } = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const read = await GET(new Request("http://localhost/api/mini-pauta?turmaId=turma-a&subject=Matemática&assessmentType=NPT&trimester=I"));
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).subjects, ["Matemática"]);
  const write = await POST(new Request("http://localhost/api/mini-pauta", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", subject: "Matemática", assessmentType: "NPT", trimester: "I", grades: [{ studentId: "student-a", value: 15 }] }) }));
  assert.equal(write.status, 200);
  assert.equal(state.gradeWrites, 1);
});
