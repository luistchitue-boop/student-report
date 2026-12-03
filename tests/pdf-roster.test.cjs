/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { jsPDF } = require("jspdf");

const filename = path.resolve(__dirname, "../src/lib/pdf-roster.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { matchPdfRoster, extractPdfLines } = mod.exports;
const students = [{ id: "a", name: "Ana Maria" }, { id: "b", name: "Bruno Costa" }, { id: "c", name: "Zélia Dias" }];

test("matches students in PDF order and detects missing or ambiguous rows", () => {
  const result = matchPdfRoster(["1. Zelia Dias", "2. Ana Maria", "3. Aluno Desconhecido", "4. Ana Maria"], students);
  assert.deepEqual(result.matched.map((student) => student.id), ["c", "a"]);
  assert.deepEqual(result.missing.map((student) => student.id), ["b"]);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.unknown.length, 1);
});

test("extracts text in page and row order from a multipage PDF", async () => {
  const pdf = new jsPDF();
  pdf.text("1. Bruno Costa", 15, 20);
  pdf.text("2. Ana Maria", 15, 30);
  pdf.addPage();
  pdf.text("3. Zélia Dias", 15, 20);
  const lines = await extractPdfLines(pdf.output("arraybuffer"));
  const result = matchPdfRoster(lines, students);
  assert.deepEqual(result.matched.map((student) => student.id), ["b", "a", "c"]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unknown, []);
  assert.deepEqual(result.conflicts, []);
});

test("inactive students in a numbered table are reported but omitted from document order", () => {
  const result = matchPdfRoster(["1 ANA MARIA MATRICULADO 01/01/2010 FEMININO", "2 BRUNO COSTA MATRICULADO 01/01/2010 MASCULINO", "3 ZELIA DIAS MATRICULADO 01/01/2010 FEMININO"], [students[0], students[2]], [students[1]]);
  assert.deepEqual(result.matched.map((student) => student.id), ["a", "c"]);
  assert.deepEqual(result.ignored.map((student) => student.id), ["b"]);
  assert.deepEqual(result.unknown, []);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.conflicts, []);
});

test("students whose ESTADO is not MATRICULADO are ignored and do not count as missing", () => {
  const result = matchPdfRoster([
    "Nº NOME DATA DE NASCIMENTO ESTADO",
    "1 ANA MARIA 01/01/2010 MATRICULADO",
    "2 BRUNO COSTA 01/01/2010 TRANSFERIDO",
    "3 ZELIA DIAS 01/01/2010 DESISTENTE",
  ], students);
  assert.deepEqual(result.matched.map((student) => student.id), ["a"]);
  assert.deepEqual(result.ignored.map((student) => student.id), ["b", "c"]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.unknown, []);
});

test("unmatched non-MATRICULADO table rows with date and gender are ignored", () => {
  const ignoredRow = "16 UNKNOWN STUDENT MT - 12 CG B 19/09/2006 MASCULINO";
  const result = matchPdfRoster([
    "FOTO Nº NOME DO ALUNO ESTADO DATA DE NASCIMENTO GÉNERO",
    "1 ANA MARIA MATRICULADO 01/01/2010 FEMININO",
    "2 BRUNO COSTA MATRICULADO 01/01/2010 MASCULINO",
    "3 ZELIA DIAS MATRICULADO 01/01/2010 FEMININO",
    ignoredRow,
  ], students);
  assert.deepEqual(result.matched.map((student) => student.id), ["a", "b", "c"]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unknown, []);
  assert.deepEqual(result.ignoredLines, [ignoredRow]);
});

test("unmatched MATRICULADO table rows still require review", () => {
  const unknownRow = "16 UNKNOWN STUDENT MATRICULADO 19/09/2006 MASCULINO";
  const result = matchPdfRoster([
    "FOTO Nº NOME DO ALUNO ESTADO DATA DE NASCIMENTO GÉNERO",
    unknownRow,
  ], []);
  assert.deepEqual(result.unknown, [unknownRow]);
  assert.deepEqual(result.ignoredLines, []);
});

test("a non-MATRICULADO status does not suppress names in PDFs without an ESTADO column", () => {
  const result = matchPdfRoster(["1. Ana Maria transferido"], students);
  assert.deepEqual(result.matched.map((student) => student.id), ["a"]);
  assert.deepEqual(result.missing.map((student) => student.id), ["b", "c"]);
  assert.deepEqual(result.ignored, []);
});

test("ambiguous active and inactive names are not silently ignored", () => {
  const result = matchPdfRoster(["1 Ana Maria"], [students[0]], [{ id: "other", name: "Ana Maria" }]);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.missing.length, 1);
});

test("sample turma listing preserves the numbered table order", { skip: !fs.existsSync(path.resolve(__dirname, "../public/sample_pdf.pdf")) }, async () => {
  const pdf = fs.readFileSync(path.resolve(__dirname, "../public/sample_pdf.pdf"));
  const lines = await extractPdfLines(pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength));
  const rows = lines.flatMap((line) => {
    const match = /^\s*(\d+)\s+(.+?)\s+MATRICULADO\b/i.exec(line);
    return match ? [{ id: match[1], name: match[2] }] : [];
  });
  assert.equal(rows.length, 28);
  const result = matchPdfRoster(lines, rows.filter((row) => row.id !== "13"), rows.filter((row) => row.id === "13"));
  assert.deepEqual(result.matched.map((student) => Number(student.id)), Array.from({ length: 28 }, (_, i) => i + 1).filter((number) => number !== 13));
  assert.deepEqual(result.ignored.map((student) => student.id), ["13"]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.unknown, []);
});