/* eslint-disable @typescript-eslint/no-require-imports -- The test loads transpiled CommonJS modules. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");
const { Prisma } = require("@prisma/client");

function loadTypeScript(relativePath) {
  const filename = path.resolve(__dirname, "..", relativePath);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  mod._compile(code, filename);
  return mod.exports;
}

const { studentRosterOrderBy, saveStudentRosterOrder } = loadTypeScript("src/lib/student-roster-order.ts");
const { importMiniPautaGrades } = loadTypeScript("src/lib/mini-pauta-import.ts");

test("spreadsheet order is saved first; remaining students retain their existing order", async () => {
  let update;
  const transaction = {
    $queryRaw: async () => [],
    student: { findMany: async (query) => {
      assert.deepEqual(query.orderBy, studentRosterOrderBy);
      return [{ id: "b" }, { id: "a" }, { id: "c" }];
    } },
    $executeRaw: async (strings, ...values) => { update = Prisma.sql(strings, ...values); },
  };
  assert.equal(await saveStudentRosterOrder(transaction, "turma", ["c", "b"]), 2);
  assert.deepEqual(update.values, ["c", 0, "b", 1, "a", 2, "turma"]);
  assert.deepEqual(studentRosterOrderBy[0], { rosterOrder: { sort: "asc", nulls: "last" } });
});

test("a student from another turma cannot be included", async () => {
  let updated = false;
  const transaction = {
    $queryRaw: async () => [],
    student: { findMany: async () => [{ id: "a" }] },
    $executeRaw: async () => { updated = true; },
  };
  await assert.rejects(saveStudentRosterOrder(transaction, "turma", ["other"]));
  assert.equal(updated, false);
});

test("grade spreadsheets record all matched names in file order, even with missing grades", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Nome", "RT1"], ["Zoe", 14], ["Ana", ""], ["Desconhecido", 12], ["Zoe", 15], ["Bruno", 17],
  ]), "MapaMAC");
  const result = importMiniPautaGrades(XLSX.write(workbook, { type: "array", bookType: "xlsx" }), {
    educationType: "ENSINO_GERAL", assessmentType: "", trimester: "", gradeScale: 20,
    roster: [{ id: "a", name: "Ana" }, { id: "b", name: "Bruno" }, { id: "z", name: "Zoe" }],
  });
  assert.deepEqual(result.orderedStudentIds, ["z", "a", "b"]);
  assert.deepEqual(result.grades, [{ studentId: "z", value: 14 }, { studentId: "b", value: 17 }]);
  assert.equal(result.invalid, 1);
  assert.equal(result.unmatched, 1);
  assert.equal(result.ambiguous, 1);
});

test("student spreadsheet does not change document ordering", async () => {
  const students = [{ id: "a", name: "Ana", rosterOrder: 0 }, { id: "b", name: "Bruno", rosterOrder: 1 }, { id: "c", name: "Carla", rosterOrder: 2 }];
  let update;
  const transaction = {
    $queryRaw: async () => [],
    student: {
      findMany: async () => students,
      create: async () => { throw new Error("Existing students must not be created again"); },
    },
    $executeRaw: async (strings, ...values) => { update = Prisma.sql(strings, ...values); },
  };
  const prisma = {
    turma: { findFirst: async () => ({ id: "turma" }) },
    $transaction: async (callback) => callback(transaction),
  };
  const originalRequire = Module.prototype.require;
  let route;
  try {
    Module.prototype.require = function (id) {
      if (id === "@prisma/client") return { PrismaClient: class { constructor() { return prisma; } } };
      if (id === "@/auth") return { auth: async () => ({ user: { id: "admin" } }) };
      if (id === "@/lib/school-context") return { getSchoolContext: async () => ({ role: "ADMIN", schoolId: "school" }) };
      if (id === "@/lib/student-roster-order") return { saveStudentRosterOrder, studentRosterOrderBy };
      if (id === "@/lib/academic-year-closures") return { ACADEMIC_YEAR_CLOSED_MESSAGE: "closed", isTurmaAcademicYearClosed: async () => false };
      return originalRequire.call(this, id);
    };
    route = loadTypeScript("src/app/api/turmas/[id]/students/import/route.ts");
  } finally {
    Module.prototype.require = originalRequire;
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Aluno", "Nome do Encarregado", "Telefone", "Email"], ["Carla", "", "", ""], ["Ana", "", "", ""],
  ]), "Alunos");
  const form = new FormData();
  form.append("file", new File([XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })], "alunos.xlsx"));
  const response = await route.POST(new Request("http://localhost", { method: "POST", body: form }), { params: Promise.resolve({ id: "turma" }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { imported: 0, skipped: 0, unmatched: 0, ambiguous: 0, invalid: 2 });
  assert.equal(update, undefined);
});

for (const hasSavedOrder of [true, false]) {
  test(`new spreadsheet students ${hasSavedOrder ? "append to saved order" : "remain unordered if no order exists"}`, async () => {
    const existing = [{ id: "b", name: "Bruno", rosterOrder: hasSavedOrder ? 0 : null }, { id: "a", name: "Ana", rosterOrder: hasSavedOrder ? 1 : null }];
    const created = [];
    let order;
    const transaction = {
      $queryRaw: async () => [],
      student: {
        findMany: async () => existing,
        create: async ({ data }) => { created.push(data.name); return { id: `new-${data.name}` }; },
      },
    };
    const prisma = { turma: { findFirst: async () => ({ id: "turma" }) }, $transaction: async (callback) => callback(transaction) };
    const originalRequire = Module.prototype.require;
    let route;
    try {
      Module.prototype.require = function (id) {
        if (id === "@prisma/client") return { PrismaClient: class { constructor() { return prisma; } } };
        if (id === "@/auth") return { auth: async () => ({ user: { id: "admin" } }) };
        if (id === "@/lib/school-context") return { getSchoolContext: async () => ({ role: "ADMIN", schoolId: "school" }) };
        if (id === "@/lib/student-roster-order") return { studentRosterOrderBy, saveStudentRosterOrder: async (tx, turmaId, ids) => { assert.equal(tx, transaction); assert.equal(turmaId, "turma"); order = ids; } };
        if (id === "@/lib/academic-year-closures") return { ACADEMIC_YEAR_CLOSED_MESSAGE: "closed", isTurmaAcademicYearClosed: async () => false };
        return originalRequire.call(this, id);
      };
      route = loadTypeScript("src/app/api/turmas/[id]/students/import/route.ts");
    } finally { Module.prototype.require = originalRequire; }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ["Aluno", "Nome do Encarregado", "Telefone", "Email"], ["Zoe", "Pai", "123", ""], ["Bruno", "Pai", "123", ""], ["Alice", "Pai", "123", ""],
    ]), "Alunos");
    const form = new FormData();
    form.append("file", new File([XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })], "alunos.xlsx"));
    const response = await route.POST(new Request("http://localhost", { method: "POST", body: form }), { params: Promise.resolve({ id: "turma" }) });
    assert.equal(response.status, 200);
    assert.deepEqual(created, ["Zoe", "Alice"]);
    assert.deepEqual(order, hasSavedOrder ? ["b", "a", "new-Zoe", "new-Alice"] : undefined);
  });
}