/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const helperPath = path.resolve(__dirname, "../src/lib/missing-mt-correction.ts");
const helperModule = new Module(helperPath, module);
helperModule.filename = helperPath;
helperModule.paths = Module._nodeModulePaths(path.dirname(helperPath));
helperModule._compile(ts.transpileModule(fs.readFileSync(helperPath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, helperPath);
const { getEditableTrimesterWeeks, getStudentsWithMissingMt } = helperModule.exports;

const date = (value) => new Date(`${value}T12:00:00.000Z`);

test("lists only active students with an absent MT for the selected trimester", () => {
  const students = [
    { id: "missing-first", active: true, subjects: [{ disciplina: "Matemática", mt1: null, mt2: 12, mt3: 15 }] },
    { id: "missing-second", active: true, subjects: [{ disciplina: "Física", mt1: 10, mt2: undefined, mt3: 12 }] },
    { id: "complete", active: true, subjects: [{ disciplina: "Química", mt1: 10, mt2: 11, mt3: 12 }] },
    { id: "inactive", active: false, subjects: [{ disciplina: "Biologia", mt1: null, mt2: null, mt3: null }] },
  ];

  assert.deepEqual(getStudentsWithMissingMt(students, "I").map(({ student }) => student.id), ["missing-first"]);
  assert.deepEqual(getStudentsWithMissingMt(students, "II").map(({ student }) => student.id), ["missing-second"]);
  assert.deepEqual(getStudentsWithMissingMt(students, "III"), []);
});

test("builds editable Monday-Friday weeks within trimester and no later than Luanda today", () => {
  const weeks = getEditableTrimesterWeeks("2026/2027", "I", date("2026-10-15"));

  assert.ok(weeks.length > 0);
  assert.deepEqual(weeks[0], {
    weekStart: "2026-09-07",
    weekEnd: "2026-09-11",
    term: "Semanal:2026-09-07:2026-09-11",
  });
  assert.ok(weeks.every(({ weekStart, weekEnd }) => {
    const start = date(weekStart);
    const end = date(weekEnd);
    return start.getUTCDay() === 1 && end.getUTCDay() === 5 && start <= date("2026-10-15");
  }));
  assert.equal(weeks.at(-1).weekStart, "2026-10-12");
});

test("does not offer partial or out-of-term AC1 periods and rejects malformed years", () => {
  const secondTrimester = getEditableTrimesterWeeks("2026/2027", "II", date("2027-05-01"));
  const thirdTrimester = getEditableTrimesterWeeks("2026/2027", "III", date("2027-08-01"));

  assert.ok(secondTrimester.every(({ weekStart, weekEnd }) => weekStart >= "2027-01-01" && weekEnd < "2027-04-01"));
  assert.ok(thirdTrimester.every(({ weekStart, weekEnd }) => weekStart >= "2027-04-01" && weekEnd < "2027-07-01"));
  assert.deepEqual(getEditableTrimesterWeeks("2026-2027", "I", date("2026-10-15")), []);
});

test("correction dialog exposes direct grade APIs while calculated averages stay read-only", () => {
  const dialog = fs.readFileSync(path.resolve(__dirname, "../src/app/admin/relatorios/missing-mt-dialog.tsx"), "utf8");

  assert.match(dialog, /\/api\/student-record/);
  assert.match(dialog, /\/api\/mini-pauta/);
  assert.match(dialog, /\/api\/pautas\/conselho\/grades/);
  assert.match(dialog, /As médias calculadas não são editáveis/);
  assert.match(dialog, /Alunos activos com pelo menos uma MT não calculável/);
});
