/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/admin/teachers/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;

function setup(conflictingAssignments) {
  delete globalThis.prismaAdminTeachers;
  const prisma = {
    teacher: { findFirst: async () => ({ id: "teacher-new", role: "PROFESSOR", userId: "user-new", turmaAssignments: [] }) },
    schoolMembership: { update: async () => ({}) },
    presentationAccess: { deleteMany: async () => ({ count: 0 }) },
    teacherTurma: { deleteMany: async () => ({ count: 0 }), updateMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }) },
    subject: { findMany: async ({ where }) => where.id.in.map((id) => ({ id })) },
    turma: { findMany: async () => [{ id: "turma-a" }] },
    teacherSubjectAssignment: { findMany: async () => conflictingAssignments, deleteMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }) },
    $transaction: async (callback) => callback(prisma),
  };
  prisma.teacher.update = async () => ({});
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "bcryptjs": {},
    "@/auth": { auth: async () => ({ user: { id: "admin", name: "Admin" } }) },
    "@/lib/activity-log": { createActivityLog: async () => {}, describeActorName: () => "Admin" },
    "@/lib/school-context": { getSchoolContext: async () => ({ role: "ADMIN", schoolId: "school-a", academicYear: "2026/2027" }) },
    "@/lib/root-admin": { isReservedRootEmail: () => false },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano lectivo fechado", isAcademicYearClosed: async () => false },
  };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(code, filename);
  return async (body) => {
    const response = await mod.exports.PATCH(new Request("http://localhost/api/admin/teachers", { method: "PATCH", body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  };
}

test("refuses assigning a discipline already assigned to another teacher", async () => {
  const patch = setup([{ teacher: { name: "Professor Actual" }, subject: { name: "Matemática" } }]);
  const result = await patch({ teacherId: "teacher-new", role: "PROFESSOR", turmaIds: ["turma-a"], subjectIds: ["subject-a"] });
  assert.equal(result.status, 409);
  assert.match(result.body.error, /Matemática \(Professor Actual\)/);
});

test("allows a subject without another teacher assignment", async () => {
  const patch = setup([]);
  const result = await patch({ teacherId: "teacher-new", role: "PROFESSOR", turmaIds: ["turma-a"], subjectIds: ["subject-a"] });
  assert.equal(result.status, 200);
});

test("subject picker shows assigned subjects checked and lets the selected owner remove duplicate assignments", () => {
  const client = fs.readFileSync(path.resolve(__dirname, "../src/app/admin/admin-client.tsx"), "utf8");
  const route = fs.readFileSync(path.resolve(__dirname, "../src/app/api/admin/teachers/route.ts"), "utf8");
  assert.match(client, /assignedTeachers\.map\(\(teacher\) => teacher\.name\)/);
  assert.match(client, /checked=\{assignedToSelectedTeacher \|\| assignedToAnotherTeacher\}/);
  assert.match(client, /blockedForSelectedTeacher = assignedToAnotherTeacher && !assignedToSelectedTeacher/);
  assert.match(client, /disabled=\{blockedForSelectedTeacher\}/);
  assert.match(client, /onCheckedChange=\{\(\) => toggleSubject\(subject\.id\)\}/);
  assert.match(route, /conflictingAssignments\.length[\s\S]*?status: 409/);
});
