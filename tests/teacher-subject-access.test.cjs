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
      create: async () => { state.gradeWrites++; return { id: "grade-new" }; },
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

test("Area Pedagógica is automatic for Professors and opt-in for Coordinators", async () => {
  let membership = { role: "PROFESSOR", presentationAccess: null };
  const { hasCoordinatorPresentationAccess } = loadTypeScript("src/lib/teacher-data.ts", {
    "@prisma/client": { PrismaClient: class { constructor() { return { schoolMembership: { findUnique: async () => membership } }; } } },
    "@/lib/school-context": { getSchoolContext: async () => null },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({}) },
  });
  assert.equal(await hasCoordinatorPresentationAccess("teacher-user", "school-a"), true);
  membership = { role: "COORDENADOR", presentationAccess: null };
  assert.equal(await hasCoordinatorPresentationAccess("teacher-user", "school-a"), false);
  membership = { role: "COORDENADOR", presentationAccess: { schoolId: "school-a" } };
  assert.equal(await hasCoordinatorPresentationAccess("teacher-user", "school-a"), true);
});

test("coordinators can inspect an unassigned discipline but cannot write grades", async () => {
  const { state, mocks } = routeMocks();
  const { GET, POST } = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const read = await GET(new Request("http://localhost/api/mini-pauta?turmaId=turma-a&subject=Matemática&assessmentType=NPT&trimester=I"));
  assert.equal(read.status, 200);
  assert.equal(state.gradeReads, 1);
  const write = await POST(new Request("http://localhost/api/mini-pauta", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", subject: "Matemática", assessmentType: "NPT", trimester: "I", grades: [{ studentId: "student-a", value: 15 }] }) }));
  assert.equal(write.status, 403);
  assert.equal(state.gradeWrites, 0);
});

test("a Professor cannot read a discipline outside their assignment", async () => {
  const { state, mocks } = routeMocks({ role: "PROFESSOR" });
  const { GET } = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const response = await GET(new Request("http://localhost/api/mini-pauta?turmaId=turma-a&subject=Matemática&assessmentType=NPT&trimester=I"));
  assert.equal(response.status, 403);
  assert.equal(state.gradeReads, 0);
});

test("attendance book refuses to record absences in an unassigned discipline", async () => {
  const { state, mocks } = routeMocks();
  const { POST } = loadTypeScript("src/app/api/attendance-book/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/attendance-book", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", date: "2026-12-28", subject: "Matemática", studentIds: ["student-a"] }) }));
  assert.equal(response.status, 403);
  assert.equal(state.absenceWrites, 0);
});

test("an explicitly assigned teacher can record attendance for their discipline", async () => {
  const { state, mocks } = routeMocks({ assigned: true, role: "PROFESSOR" });
  const { POST } = loadTypeScript("src/app/api/attendance-book/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/attendance-book", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", date: "2026-12-28", subject: "Matemática", studentIds: ["student-a"] }) }));
  assert.equal(response.status, 200);
  assert.equal(state.absenceWrites, 1);
});

test("student-record refuses direct grade registration in an unassigned discipline", async () => {
  const { state, mocks } = routeMocks();
  const { POST } = loadTypeScript("src/app/api/student-record/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/student-record", { method: "POST", body: JSON.stringify({ studentId: "student-a", grades: [{ subject: "Matemática", value: 15, term: "Semanal:2026-12-28:2027-01-01" }] }) }));
  assert.equal(response.status, 403, "coordinators cannot register grades through the alternate endpoint");
  assert.equal(state.gradeWrites, 0);
});

test("an assigned Professor can register grades through student records", async () => {
  const { state, mocks } = routeMocks({ assigned: true, role: "PROFESSOR" });
  const { POST } = loadTypeScript("src/app/api/student-record/route.ts", mocks);
  const response = await POST(new Request("http://localhost/api/student-record", { method: "POST", body: JSON.stringify({ studentId: "student-a", grades: [{ subject: "Matemática", value: 15, term: "Semanal:2026-12-28:2027-01-01" }] }) }));
  assert.equal(response.status, 200);
  assert.equal(state.gradeWrites, 1);
});

test("a Professor without assignment cannot register grades through student records", async () => {
  const { state, mocks } = routeMocks({ role: "PROFESSOR" });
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
  const { state, mocks } = routeMocks({ assigned: true, role: "PROFESSOR" });
  const { GET, POST } = loadTypeScript("src/app/api/mini-pauta/route.ts", mocks);
  const read = await GET(new Request("http://localhost/api/mini-pauta?turmaId=turma-a&subject=Matemática&assessmentType=NPT&trimester=I"));
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).subjects, ["Matemática"]);
  const write = await POST(new Request("http://localhost/api/mini-pauta", { method: "POST", body: JSON.stringify({ turmaId: "turma-a", subject: "Matemática", assessmentType: "NPT", trimester: "I", grades: [{ studentId: "student-a", value: 15 }] }) }));
  assert.equal(write.status, 200);
  assert.equal(state.gradeWrites, 1);
});

test("coordinator mini-pauta screen exposes all subjects but has read-only grade controls", () => {
  const page = fs.readFileSync(path.resolve(root, "src/app/turmas/[id]/mini_pauta/page.tsx"), "utf8");
  const client = fs.readFileSync(path.resolve(root, "src/app/turmas/[id]/mini_pauta/mini-pauta-client.tsx"), "utf8");
  assert.match(page, /schoolContext\.role === "COORDENADOR"[\s\S]*?prisma\.subject\.findMany/);
  assert.match(page, /editableSubjects=/);
  assert.match(client, /role === "ADMIN" \|\| \(role === "PROFESSOR"/);
  assert.match(client, /disabled=\{!canEditSubject \|\| isSaving/);
});

test("presentation turma query includes matrix class and Professor subject assignments", () => {
  const helper = fs.readFileSync(path.resolve(root, "src/lib/teacher-data.ts"), "utf8");
  assert.match(helper, /matrizCurricular: \{ select: \{ classe: true \} \}/);
  assert.match(helper, /subjectAssignments: \{/);
  assert.match(helper, /subjects: turma\.subjects\.filter/);
});
