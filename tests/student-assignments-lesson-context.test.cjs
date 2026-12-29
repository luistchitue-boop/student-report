/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript route for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");

function loadRoute(mocks) {
  const filename = path.resolve(root, "src/app/api/student/assignments/route.ts");
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

function setup({ lessonPlan } = {}) {
  const state = { queries: [] };
  const student = { id: "student-a", turmaId: "turma-a", turma: { name: "11 A" } };
  const assignment = {
    id: "assignment-a", turmaId: "turma-a", dueAt: null, maxScore: 10,
    assessment: {
      id: "assessment-a", title: "Funções", subject: "Matemática", level: "11.ª classe", duration: 45,
      instructions: "Responda com clareza.", questions: [{ prompt: "Resolva", type: "OPEN", points: 10, options: [] }], turmaId: "turma-a", lessonPlan,
    },
    turma: { id: "turma-a", name: "11 A" },
    grades: [{ id: "grade-a", studentId: "student-a", answers: [], submittedAt: null, score: null, feedback: "" }],
  };
  const prisma = {
    studentIdentity: { findFirst: async () => ({ id: "identity-a", schoolId: "school-a", students: [student] }) },
    academicYearClosure: { findMany: async () => [] },
    assessmentAssignment: { findMany: async (query) => { state.queries.push(query); return [assignment]; } },
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, Prisma: { InputJsonValue: Object } },
    "@/auth": { auth: async () => ({ user: { id: "student-user", role: "STUDENT", studentIdentityId: "identity-a" } }) },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
  };
  const originalPrisma = globalThis.studentAssignmentsPrisma;
  delete globalThis.studentAssignmentsPrisma;
  let GET;
  try { ({ GET } = loadRoute(mocks)); }
  finally {
    if (originalPrisma === undefined) delete globalThis.studentAssignmentsPrisma;
    else globalThis.studentAssignmentsPrisma = originalPrisma;
  }
  return { GET, state };
}

test("student assignment returns plan learning context and safe file/link resources", async () => {
  const { GET } = setup({ lessonPlan: {
    id: "lesson-a", title: "Funções quadráticas", subject: "Matemática", turmaId: "turma-a",
    objectives: "Interpretar parábolas.", lessonDetails: "Rever vértice e raízes.",
    resourceUrls: ["https://example.edu/resource", "javascript:alert(1)"],
    files: [{ resource: { name: "Resumo.pdf", url: "https://blob.example/resumo.pdf", contentType: "application/pdf", size: 2048, pathname: "internal/path" } }],
  } });
  const response = await GET();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.assignments[0].lessonPlan, {
    id: "lesson-a", title: "Funções quadráticas", objectives: "Interpretar parábolas.", lessonDetails: "Rever vértice e raízes.",
    resourceUrls: ["https://example.edu/resource"],
    files: [{ name: "Resumo.pdf", url: "https://blob.example/resumo.pdf", contentType: "application/pdf", size: 2048 }],
  });
  assert.equal(JSON.stringify(result).includes("internal/path"), false);
});

test("does not expose mismatched lesson plans to students", async () => {
  const { GET } = setup({ lessonPlan: {
    id: "foreign-context", title: "Outra turma", subject: "Matemática", turmaId: "turma-b",
    objectives: "Não deve sair.", lessonDetails: "", resourceUrls: ["https://example.edu/hidden"], files: [],
  } });
  const result = await (await GET()).json();
  assert.equal(result.assignments[0].lessonPlan, null);
  assert.equal(JSON.stringify(result).includes("Não deve sair"), false);
});

test("student assessment view renders attached lesson-plan context and resource links", () => {
  const client = fs.readFileSync(path.resolve(root, "src/app/student/assignments/student-assignments-client.tsx"), "utf8");
  assert.match(client, /Plano de aula associado/);
  assert.match(client, /Objetivos/);
  assert.match(client, /Detalhes da aula/);
  assert.match(client, /Recursos de apoio/);
  assert.match(client, /target="_blank" rel="noopener noreferrer"/);
});
