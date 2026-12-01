/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/turma-subject-performance.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { getSubjectPerformance } = mod.exports;
const grade = (subject, value, month = "2026-09", assessmentType = null) => ({ subject, value, term: `Semanal:${month}-07:${month}-11`, assessmentType });

test("finds class-wide extrema with equal weight per student and selected months only", () => {
  const students = [
    { grades: [grade("Matemática", 20), grade("Matemática", 0), grade("Física", 8), grade("Física", 20, "2026-10"), grade("Física", 20, "2026-09", "AC2")] },
    { grades: [grade("Matemática", 20), grade("Física", 4)] },
    { grades: [] },
  ];
  const result = getSubjectPerformance(students, new Set(["2026-09"]));
  assert.deepEqual(result.highest, { subjects: ["Matemática"], average: 15, studentCounts: [2] });
  assert.deepEqual(result.lowest, { subjects: ["Física"], average: 6, studentCounts: [2] });
  assert.equal(getSubjectPerformance(students, new Set(["2026-10"])).highest.average, 20);
});

test("handles zero grades, ties, one subject and no data", () => {
  const result = getSubjectPerformance([{ grades: [grade("Zoologia", 0), grade("Álgebra", 0)] }], new Set(["2026-09"]));
  assert.deepEqual(result.highest, result.lowest);
  assert.deepEqual(result.highest.subjects, ["Álgebra", "Zoologia"]);
  assert.equal(result.highest.average, 0);
  const single = getSubjectPerformance([{ grades: [grade("Física", 12)] }], new Set(["2026-09"]));
  assert.deepEqual(single.highest, single.lowest);
  assert.deepEqual(getSubjectPerformance([], new Set(["2026-09"])), { highest: null, lowest: null });
});