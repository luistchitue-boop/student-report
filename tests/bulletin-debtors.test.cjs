/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript module for node:test. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");

const filename = path.resolve(__dirname, "../src/lib/bulletin-debtors.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { parseBulletinDebtors, normalizeDebtorName, isBulletinDebtor, MAX_DEBTOR_FILE_BYTES } = mod.exports;

function workbook(sheets) {
  const book = XLSX.utils.book_new();
  for (const [name, rows, origin] of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows, origin ? { origin } : undefined), name);
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" });
}

test("detects a varied header in any sheet and offset and normalizes full names", () => {
  const data = workbook([["Capa", [["Lista"]]], ["Dados", [["CÓDIGO", "NOME DO ALUNO"], [1, "  José   Maria  "], [2, "ANA Silva"]], "C3"]]);
  const names = parseBulletinDebtors(data);
  assert.deepEqual(names.map((item) => item.name), ["José Maria", "ANA Silva"]);
  const keys = new Set(names.map((item) => item.normalizedName));
  assert.equal(isBulletinDebtor("  JOSE\u0301\tMARIA ", keys), true);
  assert.equal(isBulletinDebtor("Jose Maria", keys), true);
  assert.equal(isBulletinDebtor("Ana", keys), false);
  assert.equal(isBulletinDebtor("ANA   SILVA", keys), true);
  assert.equal(normalizeDebtorName("José"), normalizeDebtorName("JOSE\u0301"));
});

test("a recognized header alone explicitly clears; fully empty rows are ignored", () => {
  assert.deepEqual(parseBulletinDebtors(workbook([["Lista", [["Nome do Aluno"]]]])), []);
  assert.deepEqual(parseBulletinDebtors(workbook([["Lista", [["Nome completo", "Nº"], [], ["Ana", 1]]]])).map((item) => item.name), ["Ana"]);
});

test("ignores duplicate names using normalized case, accents and spacing, retaining the first occurrence", () => {
  const names = parseBulletinDebtors(workbook([["Lista", [["Nome", "Turma"], [" José   Silva ", "A"], ["Ana", "A"], ["JOSE SILVA", "B"], ["Jose\u0301 Silva", "C"], ["ana", "B"], ["Bruno", "A"]]]]));
  assert.deepEqual(names, [
    { name: "José Silva", normalizedName: "jose silva" },
    { name: "Ana", normalizedName: "ana" },
    { name: "Bruno", normalizedName: "bruno" },
  ]);
  assert.equal(isBulletinDebtor("jose silva", new Set(names.map((item) => item.normalizedName))), true);
});

test("rejects missing and ambiguous headers and populated rows without a name", () => {
  assert.throws(() => parseBulletinDebtors(workbook([["Lista", [["Turma"]]]])), /não encontrada/);
  assert.throws(() => parseBulletinDebtors(workbook([["Lista", [["Nome", "Aluno"]]]])), /várias colunas/);
  assert.throws(() => parseBulletinDebtors(workbook([["Lista", [["Nome", "Nº"], [null, 1]]]])), /Nome em falta/);
  assert.throws(() => parseBulletinDebtors(workbook([["Lista", [["Nome"], [123]]]])), /Nome em falta/);
});

test("rejects corrupt, non-XLSX, truncated and oversized input", () => {
  const data = workbook([["Lista", [["Nome"], ["Ana"]]]]);
  assert.throws(() => parseBulletinDebtors(Buffer.from("Nome\nAna")), /inválido/);
  assert.throws(() => parseBulletinDebtors(data.subarray(0, data.length - 10)), /inválido|incompleto/);
  const damaged = Buffer.from(data);
  const cellContent = damaged.indexOf(Buffer.from(">Ana<"));
  assert.ok(cellContent >= 0);
  damaged[cellContent + 1] ^= 1;
  assert.throws(() => parseBulletinDebtors(damaged), /corrompido/);
  assert.throws(() => parseBulletinDebtors(Buffer.alloc(MAX_DEBTOR_FILE_BYTES + 1)), /5 MB/);
  assert.throws(() => parseBulletinDebtors(workbook([["Lista", [["Nome"], ...Array.from({ length: 5001 }, (_, i) => [`Aluno ${i}`])]]])), /limite/);
});