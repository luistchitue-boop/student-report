/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");

function load(file) {
  const filename = path.resolve(__dirname, "..", file);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  return mod.exports;
}

const documents = load("src/lib/turma-documents.ts");
const originalRequire = Module.prototype.require;
let generateTurmaDocumentXlsx;
try {
  Module.prototype.require = function (id) {
    if (id === "@/lib/turma-documents") return documents;
    return originalRequire.call(this, id);
  };
  ({ generateTurmaDocumentXlsx } = load("src/lib/turma-documents-xlsx.ts"));
} finally {
  Module.prototype.require = originalRequire;
}

const context = {
  schoolName: "Escola de Exemplo",
  turmaName: "6A",
  students: [{ name: "Ana Primeiro", active: true }, { name: "Bruno Inactivo", active: false }],
};

 test("all turma documents export as readable XLSX workbooks", () => {
  for (const document of documents.turmaDocuments) {
    const bytes = generateTurmaDocumentXlsx(context, document.id, new Date("2026-12-10T12:00:00Z"));
    const workbook = XLSX.read(bytes, { type: "buffer" });
    assert.ok(workbook.SheetNames.length > 0, `${document.id} should have at least one sheet`);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const values = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }).flat().map(String);
    assert.ok(values.includes("Escola de Exemplo"), `${document.id} should include the school name`);
    if (document.id !== "registo-ocorrencias") {
      assert.ok(values.includes("Ana Primeiro"), `${document.id} should include active students`);
      assert.ok(values.includes("Bruno Inactivo (Inactivo)"), `${document.id} should label inactive students`);
      assert.ok(values.indexOf("Ana Primeiro") < values.indexOf("Bruno Inactivo (Inactivo)"), `${document.id} should preserve roster order`);
    }
    if (document.id === "presenca-provas") assert.ok(workbook.SheetNames.includes("Ocorrências"));
  }
});
