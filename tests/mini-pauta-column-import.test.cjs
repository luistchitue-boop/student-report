/* eslint-disable @typescript-eslint/no-require-imports -- The test loads a transpiled CommonJS module. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");

function loadTypeScript(relativePath) {
  const filename = path.resolve(__dirname, "..", relativePath);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  mod._compile(code, filename);
  return mod.exports;
}

const { getMiniPautaWeeklyColumns, importMiniPautaWeeklyColumn, importMiniPautaGrades, getMiniPautaGeneralNptColumns, importMiniPautaGeneralNptColumn } = loadTypeScript("src/lib/mini-pauta-import.ts");
const roster = [{ id: "ana", name: "Ana" }, { id: "bruno", name: "Bruno" }];
const options = { educationType: "ENSINO_GERAL", assessmentType: "", trimester: "", gradeScale: 20, roster };
function writeWorkbook(sheets) {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" });
}

test("general education exposes individual columns and imports the selected one", () => {
  const data = writeWorkbook([["MapaMAC", [["N.º", "Nome", "RT1", "RT2", "TP1"], [1, "Ana", 8, 15, ""], [2, "Bruno", 9, "13,5", 12]]]]);
  const selection = getMiniPautaWeeklyColumns(data, options);
  assert.equal(selection.sheetName, "MapaMAC");
  assert.deepEqual(selection.columns.map(({ label, columnLetter }) => [label, columnLetter]), [["RT1", "C"], ["RT2", "D"], ["TP1", "E"]]);
  assert.equal(selection.columns[1].validCount, 2);
  assert.deepEqual(importMiniPautaWeeklyColumn(data, options, selection.columns[1].columnIndex).grades, [{ studentId: "ana", value: 15 }, { studentId: "bruno", value: 13.5 }]);
  assert.deepEqual(importMiniPautaGrades(data, options).grades, [{ studentId: "ana", value: 8 }, { studentId: "bruno", value: 9 }]);
});

test("technical education identifies repeated headers by trimester and imports one column without averaging", () => {
  const data = writeWorkbook([
    ["Capa", [["Modelo"]]],
    ["Notas", [[null, null, "1 trimestre", null, "2 trimestre"], ["N.º", "Nome"], [null, null, "AC1", "AC2", "AC1", "AC2"], [1, "Ana", 8, 18, 12, 16], [2, "Bruno", 10, 20, 14, 18]]],
  ]);
  const technical = { ...options, educationType: "ENSINO_TECNICO" };
  const selection = getMiniPautaWeeklyColumns(data, technical);
  assert.deepEqual(selection.columns.map(({ label, columnLetter }) => [label, columnLetter]), [["AC1 · I trimestre", "C"], ["AC2 · I trimestre", "D"], ["AC1 · II trimestre", "E"], ["AC2 · II trimestre", "F"]]);
  assert.deepEqual(importMiniPautaWeeklyColumn(data, technical, 4).grades, [{ studentId: "ana", value: 12 }, { studentId: "bruno", value: 14 }]);
});

test("invalid values, names outside the roster and duplicate names are not imported", () => {
  const data = writeWorkbook([["MapaMAC", [["Nome", "RT1"], ["Ana", 0], ["Bruno", 25], ["Carla", 12], ["Ana", 18]]]]);
  const [column] = getMiniPautaWeeklyColumns(data, options).columns;
  const result = importMiniPautaWeeklyColumn(data, options, column.columnIndex);
  assert.deepEqual(result.grades, [{ studentId: "ana", value: 0 }]);
  assert.equal(result.invalid, 1);
  assert.equal(result.unmatched, 1);
  assert.equal(result.ambiguous, 1);
});

test("rejects missing data, unlisted columns and use with non-AC1 grades", () => {
  const empty = writeWorkbook([["MapaMAC", [["Nome", "RT1"], ["Ana", ""]]]]);
  assert.throws(() => getMiniPautaWeeklyColumns(empty, options), /Não foram encontradas colunas/);
  const data = writeWorkbook([["MapaMAC", [["Nome", "RT1"], ["Ana", 10]]]]);
  assert.throws(() => importMiniPautaWeeklyColumn(data, options, 0), /coluna selecionada/);
  assert.throws(() => getMiniPautaWeeklyColumns(data, { ...options, assessmentType: "AC2" }), /apenas para notas AC1/);
});

test("spreadsheet column letters account for worksheets starting after column A", () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([["Nome", "RT1"], ["Ana", 10]], { origin: "C1" });
  XLSX.utils.book_append_sheet(workbook, sheet, "MapaMAC");
  const selection = getMiniPautaWeeklyColumns(XLSX.write(workbook, { type: "array", bookType: "xlsx" }), options);
  assert.equal(selection.columns[0].columnLetter, "D");
  assert.deepEqual(importMiniPautaWeeklyColumn(XLSX.write(workbook, { type: "array", bookType: "xlsx" }), options, selection.columns[0].columnIndex).grades, [{ studentId: "ana", value: 10 }]);
});

test("general NPT allows an explicit column from any worksheet without guessing trimester or column", () => {
  const data = writeWorkbook([
    ["MapaMAC", [["Nome", "RT1"], ["Ana", 5], ["Bruno", 6]]],
    ["Provas", [["N.º", "Nome do Aluno", "I trimestre", "II trimestre", "Idade"], [1, "Ana", 0, "15,5", 17], [2, "Bruno", 25, 14, 18], [3, "Outra", 8, 11, 19]]],
  ]);
  const npt = { ...options, assessmentType: "NPT", trimester: "II" };
  const selections = getMiniPautaGeneralNptColumns(data, npt);
  assert.deepEqual(selections.map((entry) => entry.sheetName), ["MapaMAC", "Provas"]);
  assert.deepEqual(selections[1].columns.map((column) => column.label), ["I trimestre", "II trimestre"]);
  assert.deepEqual(importMiniPautaGeneralNptColumn(data, npt, "Provas", 3).grades, [{ studentId: "ana", value: 15.5 }, { studentId: "bruno", value: 14 }]);
  const first = importMiniPautaGeneralNptColumn(data, { ...npt, trimester: "I" }, "Provas", 2);
  assert.deepEqual(first.grades, [{ studentId: "ana", value: 0 }]);
  assert.equal(first.invalid, 1);
  assert.equal(first.unmatched, 1);
  assert.throws(() => importMiniPautaGeneralNptColumn(data, npt, "Provas", 4), /coluna selecionada/);
  assert.throws(() => getMiniPautaGeneralNptColumns(data, { ...npt, trimester: "" }), /trimestre/);
});

test("general NPT recognizes column letters in offset sheets and rejects nonmatching students", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Nome", "Prova"], ["Ana", 12]], { origin: "C2" }), "Pauta");
  const data = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  const npt = { ...options, assessmentType: "NPT", trimester: "I" };
  const [selection] = getMiniPautaGeneralNptColumns(data, npt);
  assert.equal(selection.columns[0].columnLetter, "D");
  assert.deepEqual(importMiniPautaGeneralNptColumn(data, npt, "Pauta", selection.columns[0].columnIndex).grades, [{ studentId: "ana", value: 12 }]);
  assert.throws(() => getMiniPautaGeneralNptColumns(data, { ...npt, roster: [] }), /alunos correspondentes/);
});
