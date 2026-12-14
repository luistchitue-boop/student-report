/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");
const { PDFDocument } = require("pdf-lib");

const filename = path.resolve(__dirname, "..", "src/lib/pauta-export.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const { generatePautaPdf, generatePautaXlsx } = mod.exports;

const pauta = {
  schoolName: "Escola de Exemplo", turmaName: "10.ª A", academicYear: "2026/2027", curso: "Informática", classe: 10,
  reportType: "TRIMESTRAL", trimester: "I", phase: "ANTES_EXAMES", paperSize: "a3",
  students: [{ name: "Ana Exemplo", active: true, situation: "TRANSITA", negativeCount: 0, cfc: null, subjects: [
    { disciplina: "Matemática", mac: 12.34, npt: 14, mt: 13.17, mfd: 13 },
    { disciplina: "Informática", mac: 15, npt: 16, mt: 15.5, mfd: 16 },
  ] }],
};

test("pauta PDF supports A2, A3, and A4 landscape sizes", async () => {
  const expectedWidths = { a2: 1683.78, a3: 1190.55, a4: 841.89 };
  for (const paperSize of ["a2", "a3", "a4"]) {
    const bytes = generatePautaPdf({ ...pauta, paperSize });
    const document = await PDFDocument.load(bytes);
    const { width, height } = document.getPage(0).getSize();
    assert.ok(width > height, `${paperSize} should be landscape`);
    assert.ok(Math.abs(width - expectedWidths[paperSize]) < 2, `${paperSize} should use the requested paper width`);
  }
});

test("trimester XLSX includes MAC, NPT, MT, order, and inactive status", () => {
  const bytes = generatePautaXlsx({ ...pauta, students: [...pauta.students, { ...pauta.students[0], name: "Aluno Inactivo", active: false }] });
  const workbook = XLSX.read(bytes, { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
  const flattened = rows.flat().map(String);
  assert.ok(flattened.includes("Matemática · MACI"));
  assert.ok(flattened.includes("Matemática · NPTI"));
  assert.ok(flattened.includes("Matemática · MTI"));
  assert.ok(flattened.includes("Aluno Inactivo (Inactivo)"));
  assert.ok(flattened.indexOf("Ana Exemplo") < flattened.indexOf("Aluno Inactivo (Inactivo)"));
});

test("final pauta XLSX contains final grade, situation, and 13th-class CFC columns", () => {
  const workbook = XLSX.read(generatePautaXlsx({ ...pauta, classe: 13, reportType: "FINAL", students: [{ ...pauta.students[0], cfc: 12 }] }), { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
  const headers = rows[7];
  assert.ok(headers.includes("Matemática · MFD"));
  assert.ok(headers.includes("Situação"));
  assert.ok(headers.includes("CFC"));
});
