/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript route for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");

function loadTypeScript(relativePath, mocks = {}) {
  const filename = path.resolve(root, relativePath);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

function setup({ assigned = true, role = "PROFESSOR", hasMatrix = true, lessonPlan = null } = {}) {
  const state = { writes: [], turmaQueries: [] };
  const prisma = {
    turma: { findFirst: async (query) => {
      state.turmaQueries.push(query);
      return query.where.id === "turma-a" ? {
        id: "turma-a",
        subjects: [{ name: "Matemática" }, { name: "Física" }],
        matrizCurricular: hasMatrix ? { classe: 11 } : null,
      } : null;
    } },
    teacherSubjectAssignment: { findFirst: async ({ where }) => assigned && where.teacher.userId === "teacher-user" && where.subject.turmaId === "turma-a" && where.subject.name === "Matemática" ? { teacherId: "teacher-a" } : null },
    lessonPlan: { findFirst: async ({ where }) => lessonPlan && where.id === lessonPlan.id && where.schoolId === "school-a" && where.userId === "teacher-user" ? lessonPlan : null },
    assessment: { create: async ({ data }) => { state.writes.push(data); return { id: "assessment-a", ...data }; } },
    $transaction: async (callback) => callback(prisma),
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, Prisma: { InputJsonValue: Object }, PrismaClientKnownRequestError: class extends Error {} },
    "@/auth": { auth: async () => ({ user: { id: "teacher-user" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ schoolId: "school-a", role, closedAcademicYears: [] }) },
    "@/lib/teacher-data": { hasCoordinatorPresentationAccess: async () => true },
    "@/lib/teacher-subject-access": { hasTeacherSubjectAssignment: async (...args) => prisma.teacherSubjectAssignment.findFirst({ where: { teacher: { userId: args[1] }, subject: { turmaId: args[2], name: args[3] } } }).then(Boolean) },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({ academicYear: "2026/2027" }) },
    "@/lib/academic-year-closures": { isTurmaAcademicYearClosed: async () => false, ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano lectivo fechado" },
  };
  const originalPrisma = globalThis.assessmentsPrisma;
  delete globalThis.assessmentsPrisma;
  let POST;
  try { ({ POST } = loadTypeScript("src/app/api/assessments/route.ts", mocks)); }
  finally {
    if (originalPrisma === undefined) delete globalThis.assessmentsPrisma;
    else globalThis.assessmentsPrisma = originalPrisma;
  }
  const post = (body) => POST(new Request("http://localhost/api/assessments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { post, state };
}

const baseAssessment = {
  title: "Avaliação de funções",
  subject: "Matemática",
  turmaId: "turma-a",
  lessonPlanId: "lesson-a",
  duration: 45,
  questions: [{ prompt: "Resolva a equação", type: "OPEN", points: 2, options: [] }],
};

test("Professor can create an assessment for an assigned discipline and turma", async () => {
  const { post, state } = setup({ assigned: true, lessonPlan: { id: "lesson-a", subject: "Matemática", turmaId: "turma-a", title: "Funções" } });
  const response = await post(baseAssessment);
  assert.equal(response.status, 201);
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].level, "11.ª classe");
  assert.equal(state.writes[0].subject, "Matemática");
});

test("Professor cannot create an assessment for an unassigned discipline in their turma", async () => {
  const { post, state } = setup({ assigned: false });
  const response = await post({ ...baseAssessment, subject: "Física" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Não está atribuído/);
  assert.equal(state.writes.length, 0);
});

test("Coordinator may create an assessment for an assigned discipline", async () => {
  const { post, state } = setup({ assigned: true, role: "COORDENADOR", lessonPlan: { id: "lesson-a", subject: "Matemática", turmaId: "turma-a", title: "Funções" } });
  const response = await post(baseAssessment);
  assert.equal(response.status, 201);
  assert.equal(state.writes[0].subject, "Matemática");
});

test("Coordinator cannot create an assessment in a discipline assigned to another teacher", async () => {
  const { post, state } = setup({ assigned: false, role: "COORDENADOR", lessonPlan: { id: "lesson-a", subject: "Física", turmaId: "turma-a", title: "Movimento" } });
  const response = await post({ ...baseAssessment, subject: "Física" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Não está atribuído/);
  assert.equal(state.writes.length, 0);
});

test("assessment creation requires a turma, plan and configured matrix", async () => {
  const withoutTurma = setup({ lessonPlan: { id: "lesson-a", subject: "Matemática", turmaId: null, title: "Funções" } });
  const noTurmaResponse = await withoutTurma.post({ ...baseAssessment, turmaId: "" });
  assert.equal(noTurmaResponse.status, 400);
  assert.equal(withoutTurma.state.writes.length, 0);

  const noPlan = setup();
  const noPlanResponse = await noPlan.post(baseAssessment);
  assert.equal(noPlanResponse.status, 400);
  assert.match((await noPlanResponse.json()).error, /plano de aula/);
  assert.equal(noPlan.state.writes.length, 0);

  const noMatrix = setup({ hasMatrix: false, lessonPlan: { id: "lesson-a", subject: "Matemática", turmaId: "turma-a", title: "Funções" } });
  const matrixResponse = await noMatrix.post(baseAssessment);
  assert.equal(matrixResponse.status, 400);
  assert.match((await matrixResponse.json()).error, /matriz curricular/);
  assert.equal(noMatrix.state.writes.length, 0);
});

test("linked lesson plan must belong to caller, turma and discipline", async () => {
  for (const lessonPlan of [
    { id: "lesson-a", subject: "Matemática", turmaId: "turma-b", title: "Funções" },
    { id: "lesson-a", subject: "Física", turmaId: "turma-a", title: "Movimento" },
  ]) {
    const { post, state } = setup({ lessonPlan });
    const response = await post(baseAssessment);
    assert.equal(response.status, 400);
    assert.equal(state.writes.length, 0);
  }
});

test("assessment form uses turma-filtered discipline selection and has no class-level input", () => {
  const client = fs.readFileSync(path.resolve(root, "src/app/presentations/lesson-workspace-client.tsx"), "utf8");
  assert.match(client, /const assessmentSubjectOptions = selectedAssessmentTurma\?\.subjects/);
  const assessmentForm = client.slice(client.indexOf('<TabsContent value="avaliacoes"'), client.indexOf('<TabsContent value="trabalhos"'));
  assert.match(assessmentForm, /<span className=\{labelClass\}>Turma \*<\/span>/);
  assert.match(assessmentForm, /<span className=\{labelClass\}>Disciplina \*<\/span>/);
  assert.match(assessmentForm, /Plano de aula associado \*/);
  assert.doesNotMatch(assessmentForm, /Classe \/ nível/);
  assert.match(assessmentForm, /turmaId: event\.target\.value, subject: ""/);
});
