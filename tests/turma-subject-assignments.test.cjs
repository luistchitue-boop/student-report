/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/turmas/[id]/subjects/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const pageClient = fs.readFileSync(path.resolve(__dirname, "../src/app/turmas/[id]/disciplinas-client.tsx"), "utf8");
const turmaPage = fs.readFileSync(path.resolve(__dirname, "../src/app/turmas/[id]/page.tsx"), "utf8");

function setup({ collision = false, role = "ADMIN" } = {}) {
  delete globalThis.prisma;
  const state = { subjectAssignments: [], turmaAssignments: [], subject: { id: "subject-a", turmaId: "turma-a" }, teacher: { id: "teacher-a" } };
  const prisma = {
    turma: { findFirst: async () => ({ id: "turma-a" }) },
    subject: { findFirst: async () => state.subject },
    teacher: { findFirst: async () => state.teacher, findMany: async () => [{ id: "teacher-a", name: "Teacher A" }] },
    teacherSubjectAssignment: {
      findFirst: async () => collision ? { teacher: { name: "Teacher B" } } : null,
      createMany: async ({ data }) => { state.subjectAssignments.push(...data); return { count: data.length }; },
      deleteMany: async ({ where }) => { state.subjectAssignments = state.subjectAssignments.filter((entry) => entry.teacherId !== where.teacherId || entry.subjectId !== where.subjectId); return { count: 1 }; },
    },
    teacherTurma: { createMany: async ({ data }) => { state.turmaAssignments.push(...data); return { count: data.length }; } },
    $transaction: async (callback) => callback(prisma),
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ role, schoolId: "school-a", academicYear: "2026/2027" }) },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isTurmaAcademicYearClosed: async () => false },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({}) },
  };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(code, filename);
  return { state, handlers: mod.exports };
}

async function patch(handlers, body) {
  const response = await handlers.PATCH(new Request("http://localhost/api/turmas/turma-a/subjects", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "turma-a" }) });
  return { status: response.status, body: await response.json() };
}

test("subject assignment creates teacher turma access and subject relation", async () => {
  const { state, handlers } = setup();
  const result = await patch(handlers, { subjectId: "subject-a", teacherId: "teacher-a", assigned: true });
  assert.equal(result.status, 200);
  assert.deepEqual(state.turmaAssignments, [{ teacherId: "teacher-a", turmaId: "turma-a" }]);
  assert.deepEqual(state.subjectAssignments, [{ teacherId: "teacher-a", subjectId: "subject-a" }]);
});

test("subject assignment rejects assigning a subject owned by another teacher", async () => {
  const { state, handlers } = setup({ collision: true });
  const result = await patch(handlers, { subjectId: "subject-a", teacherId: "teacher-a", assigned: true });
  assert.equal(result.status, 409);
  assert.match(result.body.error, /Teacher B/);
  assert.deepEqual(state.subjectAssignments, []);
});

test("subject assignment can be removed without deleting teacher turma access", async () => {
  const { state, handlers } = setup();
  state.subjectAssignments.push({ teacherId: "teacher-a", subjectId: "subject-a" });
  state.turmaAssignments.push({ teacherId: "teacher-a", turmaId: "turma-a" });
  const result = await patch(handlers, { subjectId: "subject-a", teacherId: "teacher-a", assigned: false });
  assert.equal(result.status, 200);
  assert.deepEqual(state.subjectAssignments, []);
  assert.deepEqual(state.turmaAssignments, [{ teacherId: "teacher-a", turmaId: "turma-a" }]);
});

test("only school admins may change subject teacher assignments", async () => {
  const { handlers } = setup({ role: "DIRECCAO" });
  const result = await patch(handlers, { subjectId: "subject-a", teacherId: "teacher-a", assigned: true });
  assert.equal(result.status, 403);
});

test("turma detail links to a standalone disciplines page", () => {
  assert.match(turmaPage, /href=\{`\/turmas\/\$\{turma\.id\}\/disciplinas`\}/);
  assert.doesNotMatch(turmaPage, /TurmaDisciplinasClient/);
});

test("disciplines page uses a responsive grid and assigned checkmark opens searchable teacher modal", () => {
  assert.match(pageClient, /grid gap-4 sm:grid-cols-2 lg:grid-cols-3/);
  assert.match(pageClient, /CircleCheck/);
  assert.match(pageClient, /onClick=\{\(\) => \{ setSelectedSubject\(subject\)/);
  assert.match(pageClient, /Dialog open=\{Boolean\(selectedSubject\)\}/);
  assert.match(pageClient, /aria-label="Pesquisar docentes"/);
  assert.match(pageClient, /filteredTeachers\.map\(\(teacher\)/);
});
