/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/academic-year-closures.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { isAcademicYearClosed, isTurmaAcademicYearClosed, isStudentAcademicYearClosed } = mod.exports;

test("academic year closure is isolated by school and year", async () => {
  const prisma = { academicYearClosure: { findUnique: async ({ where }) => where.schoolId_academicYear.schoolId === "school-a" && where.schoolId_academicYear.academicYear === "2026/2027" ? { id: "closed" } : null } };
  assert.equal(await isAcademicYearClosed(prisma, "school-a", "2026/2027"), true);
  assert.equal(await isAcademicYearClosed(prisma, "school-a", "2027/2028"), false);
  assert.equal(await isAcademicYearClosed(prisma, "school-b", "2026/2027"), false);
});

test("turma write guard resolves the turma year instead of trusting a submitted year", async () => {
  const prisma = {
    turma: { findFirst: async ({ where }) => where.id === "old-class" && where.schoolId === "school" ? { academicYear: "2026/2027" } : null },
    academicYearClosure: { findUnique: async ({ where }) => where.schoolId_academicYear.academicYear === "2026/2027" ? { id: "closed" } : null },
  };
  assert.equal(await isTurmaAcademicYearClosed(prisma, "school", "old-class"), true);
  assert.equal(await isTurmaAcademicYearClosed(prisma, "school", "missing-class"), false);
});

test("student write guard follows the student's current turma year", async () => {
  const prisma = {
    student: { findFirst: async ({ where }) => where.id === "student" ? { turma: { academicYear: "2027/2028" } } : null },
    academicYearClosure: { findUnique: async () => null },
  };
  assert.equal(await isStudentAcademicYearClosed(prisma, "school", "student"), false);
  assert.equal(await isStudentAcademicYearClosed(prisma, "school", "missing"), false);
});
