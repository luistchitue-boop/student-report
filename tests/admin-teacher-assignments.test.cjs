/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/admin/teachers/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;

function setup(conflictingAssignments, teacherUserId = "user-new") {
  delete globalThis.prismaAdminTeachers;
  const state = { password: "old-password-hash", resetTokens: [] };
  const prisma = {
    teacher: { findFirst: async () => ({ id: "teacher-new", name: "Teacher New", role: "PROFESSOR", userId: teacherUserId, user: { email: "teacher@example.test" }, turmaAssignments: [] }) },
    user: { update: async ({ data }) => { state.password = data.password; return {}; } },
    staffPasswordResetToken: {
      updateMany: async ({ where }) => { state.resetTokens = state.resetTokens.filter((token) => !(token.userId === where.userId && token.schoolId === where.schoolId && !token.usedAt)); return { count: 1 }; },
      create: async ({ data }) => { state.resetTokens.push(data); return data; },
    },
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
  const patch = async (body) => {
    const response = await mod.exports.PATCH(new Request("http://localhost/api/admin/teachers", { method: "PATCH", body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  };
  return { patch, state };
}

test("refuses assigning a discipline already assigned to another teacher", async () => {
  const { patch } = setup([{ teacher: { name: "Professor Actual" }, subject: { name: "Matemática" } }]);
  const result = await patch({ teacherId: "teacher-new", role: "PROFESSOR", turmaIds: ["turma-a"], subjectIds: ["subject-a"] });
  assert.equal(result.status, 409);
  assert.match(result.body.error, /Matemática \(Professor Actual\)/);
});

test("allows a subject without another teacher assignment", async () => {
  const { patch } = setup([]);
  const result = await patch({ teacherId: "teacher-new", role: "PROFESSOR", turmaIds: ["turma-a"], subjectIds: ["subject-a"] });
  assert.equal(result.status, 200);
});

test("generates a one-use reset link and immediately removes the old password", async () => {
  const { patch, state } = setup([]);
  const result = await patch({ teacherId: "teacher-new", action: "generatePasswordResetLink" });
  assert.equal(result.status, 200);
  assert.equal(result.body.email, "teacher@example.test");
  assert.match(result.body.resetUrl, /^\/auth\/staff\/reset-password\?token=/);
  assert.equal(state.password, null);
  assert.equal(state.resetTokens.length, 1);
  assert.notEqual(state.resetTokens[0].tokenHash, decodeURIComponent(result.body.resetUrl.split("token=")[1]));
  assert.ok(state.resetTokens[0].expiresAt instanceof Date);
});

test("does not generate a reset link for the current admin account", async () => {
  const { patch } = setup([], "admin");
  const result = await patch({ teacherId: "teacher-new", action: "generatePasswordResetLink" });
  assert.equal(result.status, 400);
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
