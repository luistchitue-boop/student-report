/* eslint-disable @typescript-eslint/no-require-imports -- Validate configuration controls from the TSX source with node:test. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.resolve(__dirname, "../src/app/admin/closed-periods/closed-periods-manager.tsx"), "utf8");

test("selecting trimester closure preselects valid trimester grade types and renders their controls", () => {
  assert.match(source, /setGradeClosureAssessmentTypes\(\["AC2", "NPP", "NPT"\]\)/);
  assert.match(source, /availableGradeClosureTypes\.map\(\(assessment\)/);
  assert.match(source, /checked=\{effectiveGradeClosureAssessmentTypes\.includes\(assessment\)\}/);
  assert.match(source, /assessmentType === "AC2" && turma\.educationType === "ENSINO_GERAL"/);
  assert.match(source, /assessmentType === "NPP" && turma\.educationType === "ENSINO_TECNICO"/);
  assert.match(source, /assessmentType === "NPT"/);
});

test("trimester closure button becomes available once turma, period and a compatible type are selected", () => {
  const button = source.match(/<Button type="button" variant="destructive" className="w-fit" disabled=\{([^}]+)\} onClick=\{\(\) => void changeGradeClosures\("closeGradePeriods"\)\}/);
  assert.ok(button, "grade-period close button exists");
  assert.match(button[1], /!gradeClosureTurmaIds\.length/);
  assert.match(button[1], /!gradeClosurePeriodKeys\.length/);
  assert.match(button[1], /!effectiveGradeClosureAssessmentTypes\.length/);
  assert.match(button[1], /Boolean\(academicYearClosure\)/);
  assert.doesNotMatch(button[1], /gradeClosurePeriodType === "TRIMESTER"/);
});
