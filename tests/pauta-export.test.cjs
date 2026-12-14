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
  disciplinas: [
    { disciplina: "Matemática", componente: "CIENTIFICA" },
    { disciplina: "Informática", componente: "TECNICA_PRATICA" },
  ],
  students: [{ name: "Ana Exemplo", active: true, situation: "TRANSITA", negativeCount: 0, cfc: null, subjects: [
    { disciplina: "Matemática", componente: "CIENTIFICA", mac: 12.34, npp: 13, npt: 14, mt: 13.17, mfd: 13 },
    { disciplina: "Informática", componente: "TECNICA_PRATICA", mac: 15, npp: 15.5, npt: 16, mt: 15.5, mfd: 16 },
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

test("trimester XLSX follows the matrix components, discipline count, mark order, and inactive status", () => {
  const bytes = generatePautaXlsx({ ...pauta, students: [...pauta.students, { ...pauta.students[0], name: "Aluno Inactivo", active: false }] });
  const workbook = XLSX.read(bytes, { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
  const flattened = rows.flat().map(String);
  assert.ok(flattened.includes("Matemática"));
  assert.ok(flattened.includes("N.º de disciplinas"));
  const componentSummary = String(rows.find((row) => row[0] === "Componente curricular")?.[1] ?? "");
  assert.ok(componentSummary.includes("CIENTÍFICA") && componentSummary.includes(": 1"));
  assert.ok(componentSummary.includes("TÉCNICA-PRÁTICA") && componentSummary.includes(": 1"));
  assert.ok(flattened.includes("MAC"));
  assert.ok(flattened.includes("NPP"));
  assert.ok(flattened.includes("NPT"));
  assert.ok(flattened.includes("MTI"));
  const dataRow = rows.find((row) => row.includes("Ana Exemplo"));
  assert.equal(dataRow[2], 12.34, "MAC should be exported first");
  assert.equal(dataRow[3], 13, "NPP marks should be kept in the separate NPP column");
  assert.ok(flattened.includes("Aluno Inactivo (Inactivo)"));
  assert.ok(flattened.indexOf("Ana Exemplo") < flattened.indexOf("Aluno Inactivo (Inactivo)"));
  assert.equal(workbook.Sheets[workbook.SheetNames[0]]["!merges"].filter((range) => range.s.r === 10 && range.e.r === 10).length, 2, "component headers should group subjects by curricular nature");
});

test("trimester PDF has grouped subject headers and all four mark columns", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bytes = generatePautaPdf(pauta);
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
  const document = await task.promise;
  const page = await document.getPage(1);
  const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
  for (const heading of ["Matemática", "CIENTÍFICA", "TÉCNICA-PRÁTICA", "MAC", "NPP", "NPT", "MTI", "Comport.", "N.º ord."]) assert.ok(text.includes(heading), `Missing ${heading}`);
  await task.destroy();
});

test("technical trimester pauta keeps ten subjects in one A3 subject band", async () => {
  const manySubjects = Array.from({ length: 10 }, (_, index) => ({ disciplina: `Disciplina ${index + 1}`, componente: index < 3 ? "SOCIOCULTURAL" : index < 6 ? "CIENTIFICA" : "TECNICA_PRATICA", mac: 12, npp: 13, npt: 14, mt: 13, mfd: 13 }));
  const disciplines = manySubjects.map(({ disciplina, componente }) => ({ disciplina, componente }));
  const bytes = generatePautaPdf({ ...pauta, disciplinas: disciplines, students: [{ ...pauta.students[0], subjects: manySubjects }] });
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
});

test("final pauta XLSX contains final grade, situation, and 13th-class CFC columns", () => {
  const workbook = XLSX.read(generatePautaXlsx({ ...pauta, classe: 13, reportType: "FINAL", students: [{ ...pauta.students[0], cfc: 12 }] }), { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: "" });
  const headers = rows.find((row) => row.includes("Negativas"));
  assert.ok(headers.some((heading) => String(heading).includes("Matemática · MFD")));
  assert.ok(headers.includes("Situação"));
  assert.ok(headers.includes("CFC"));
});
