/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/grade-period-closures.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const closures = mod.exports;

test("monthly periods validate against the active September-August academic year", () => {
  assert.equal(closures.isGradeClosurePeriodKeyValid("MONTHLY", "2026-09", "2026/2027"), true);
  assert.equal(closures.isGradeClosurePeriodKeyValid("MONTHLY", "2027-08", "2026/2027"), true);
  assert.equal(closures.isGradeClosurePeriodKeyValid("MONTHLY", "2026-08", "2026/2027"), false);
  assert.equal(closures.isGradeClosurePeriodKeyValid("MONTHLY", "2027-09", "2026/2027"), false);
  assert.equal(closures.isGradeClosurePeriodKeyValid("MONTHLY", "2026-13", "2026/2027"), false);
  assert.equal(closures.isGradeClosurePeriodKeyValid("TRIMESTER", "III", "2026/2027"), true);
  assert.equal(closures.isGradeClosurePeriodKeyValid("TRIMESTER", "IV", "2026/2027"), false);
});

test("assessment support follows education type and period type", () => {
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_GERAL", "MONTHLY", "AC1"), true);
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_GERAL", "MONTHLY", "NPT"), false);
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_GERAL", "TRIMESTER", "AC2"), true);
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_GERAL", "TRIMESTER", "NPP"), false);
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_TECNICO", "TRIMESTER", "NPP"), true);
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_TECNICO", "TRIMESTER", "AC2"), false);
  assert.equal(closures.isGradeClosureCombinationSupported("ENSINO_TECNICO", "TRIMESTER", "NPT"), true);
});

test("grade context extracts official weekly start month and trimester assessment keys", () => {
  assert.deepEqual(closures.getGradeAssessmentContext(null, null, "Semanal:2027-03-01:2027-03-05"), {
    periodType: "MONTHLY", periodKey: "2027-03", assessmentType: "AC1",
  });
  assert.deepEqual(closures.getGradeAssessmentContext("NPT", "II", "Trimestral:II"), {
    periodType: "TRIMESTER", periodKey: "II", assessmentType: "NPT",
  });
  assert.equal(closures.getGradeAssessmentContext(null, null, "Semanal"), null);
  assert.deepEqual(closures.getGradeTrimesterMonths("2026/2027", "I"), ["2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(closures.getGradeTrimesterMonths("2026/2027", "II"), ["2027-01", "2027-02", "2027-03"]);
  assert.deepEqual(closures.getGradeTrimesterMonths("2026/2027", "III"), ["2027-04", "2027-05", "2027-06"]);
});

test("closure messages are exact and lookup only reports matching closed records", async () => {
  const context = { periodType: "MONTHLY", periodKey: "2027-03", assessmentType: "AC1" };
  assert.equal(closures.gradeClosureErrorMessage(context), "A nota AC1 de 2027-03 está fechada para esta turma.");
  assert.equal(closures.gradeClosureErrorMessage({ periodType: "TRIMESTER", periodKey: "II", assessmentType: "NPT" }), "A nota NPT do II trimestre está fechada para esta turma.");
  const prisma = { gradePeriodClosure: { findUnique: async ({ where }) => where.turmaId_periodType_periodKey_assessmentType.periodKey === "2027-03" ? { id: "closed" } : null } };
  assert.equal(await closures.getGradePeriodClosureError(prisma, "turma", context), "A nota AC1 de 2027-03 está fechada para esta turma.");
  assert.equal(await closures.getGradeAssessmentClosureError(prisma, "turma", null, null, "Semanal:2027-04-05:2027-04-09"), null);
});
