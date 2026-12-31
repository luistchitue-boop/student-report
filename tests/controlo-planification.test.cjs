/* eslint-disable @typescript-eslint/no-require-imports -- Read source files for UI integration assertions. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const page = fs.readFileSync(path.resolve(root, "src/app/controlo/page.tsx"), "utf8");
const tabs = fs.readFileSync(path.resolve(root, "src/app/controlo/controlo-tabs.tsx"), "utf8");

test("Controlo remains restricted to Admin and Direccao and scopes plan data", () => {
  assert.match(page, /role !== "ADMIN" && role !== "DIRECCAO"/);
  assert.match(page, /schoolId: schoolContext\.schoolId,[\s\S]*?turma: \{ academicYear/);
  assert.match(page, /role === "DIRECCAO" \? \{ id: \{ in: visibleTurmaIds \} \} : \{\}/);
  assert.match(page, /role: \{ in: \["PROFESSOR", "COORDENADOR"\] \}/);
  assert.match(page, /role: "DIRECCAO"/);
  assert.match(page, /subjectAssignments: \{\s+some: \{\s+subject: \{ turma: \{ schoolId: schoolContext\.schoolId, academicYear/);
});

test("Controlo offers coordination and planning tabs and distinguishes registered teachers", () => {
  assert.match(tabs, /> Coordenação/);
  assert.match(tabs, /> Planificação/);
  assert.match(tabs, /Sem planificação registada/);
  assert.match(tabs, /planificação\(ões\) registada\(s\)/);
  assert.match(tabs, /onClick=\{\(\) => setSelectedTeacher\(teacher\)\}/);
  assert.match(tabs, /selectedTeacher\.plans\.map\(\(plan\)/);
});

test("teacher detail dialog renders the fortnight plan fields", () => {
  for (const field of ["analysisItems", "week1Summary", "week1Objective", "week1Methodology", "week1Homework", "week2Summary", "week2Objective", "week2Methodology", "week2Homework", "nextPlanningDate", "updatedAt"]) {
    assert.ok(tabs.includes(field), `expected plan detail field ${field}`);
  }
  assert.match(tabs, /Dialog open=\{Boolean\(selectedTeacher\)\}/);
});

test("planification list filters by registration status and paginates results", () => {
  assert.match(tabs, /WITH_PLAN/);
  assert.match(tabs, /WITHOUT_PLAN/);
  assert.match(tabs, /aria-label="Filtrar docentes por planificação quinzenal"/);
  assert.match(tabs, /TEACHERS_PER_PAGE = 10/);
  assert.match(tabs, /filteredTeachers\.slice\(/);
  assert.match(tabs, /aria-label="Paginação dos docentes"/);
  assert.match(tabs, /Página anterior/);
  assert.match(tabs, /Próxima página/);
  assert.match(tabs, /setTeacherPage\(1\)/);
});

test("planification teacher search provides suggestions and matches name or email", () => {
  assert.match(tabs, /type="search"/);
  assert.match(tabs, /list="controlo-teacher-suggestions"/);
  assert.match(tabs, /<datalist id="controlo-teacher-suggestions">/);
  assert.match(tabs, /value=\{teacher\.name\} label=\{teacher\.email\}/);
  assert.match(tabs, /`\$\{teacher\.name\} \$\{teacher\.email\}`\.toLocaleLowerCase/);
  assert.match(tabs, /setTeacherSearch\(event\.target\.value\); setTeacherPage\(1\)/);
});

test("Avaliações tab reports published coverage against assigned subjects", () => {
  assert.match(tabs, /> Avaliações/);
  assert.match(page, /prisma\.assessmentAssignment\.findMany/);
  assert.match(page, /subjectCount: assignedSubjects\.size/);
  assert.match(page, /publishedSubjectCount: publishedSubjectIds\.size/);
  assert.match(page, /correctedCount: assignment\.grades\.filter\(\(grade\) => grade\.score !== null\)\.length/);
  assert.match(tabs, /\{teacher\.publishedSubjectCount\}\/\{teacher\.subjectCount\} disciplinas com avaliação/);
  assert.match(tabs, /Filtrar docentes por avaliação publicada/);
});

test("assessment teacher modal shows published subjects and corrections completed", () => {
  assert.match(tabs, /DialogTitle>Avaliações publicadas/);
  assert.match(tabs, /selectedAssessmentTeacher\.assessments\.map\(\(assessment/);
  assert.match(tabs, /Correcções concluídas/);
  assert.match(tabs, /\{assessment\.correctedCount\}\/\{assessment\.studentCount\}/);
});

test("Provas status is based on assigned subjects and grade records for selected type and trimester", () => {
  assert.match(tabs, /> Provas/);
  assert.match(page, /prisma\.grade\.findMany/);
  assert.match(page, /assessmentType: \{ in: \["AC2", "NPP", "NPT"\] \}/);
  assert.match(page, /trimester: \{ in: \["I", "II", "III"\] \}/);
  assert.match(page, /educationType: assignment\.subject\.turma\.educationType/);
  assert.match(tabs, /value="AC2">AC2 · Ensino Geral/);
  assert.match(tabs, /value="NPP">NPP · Ensino Técnico/);
  assert.match(tabs, /value="NPT">NPT · Todos os ensinos/);
  assert.match(tabs, /controlo-exam-trimester/);
  assert.match(tabs, /\{recordedCount\}\/\{teacher\.subjects\.length\} disciplinas com notas registadas/);
});

test("Provas modal shows registered status and student coverage by subject", () => {
  assert.match(tabs, /DialogTitle>Registo das notas de prova/);
  assert.match(tabs, /selectedExamTeacher\.subjects\.map\(\(subject\)/);
  assert.match(tabs, /Notas registadas/);
  assert.match(tabs, /Sem notas registadas/);
  assert.match(tabs, /\{count\}\/\{subject\.studentCount\} alunos/);
});
