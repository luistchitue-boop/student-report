/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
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

const { aggregateTrimesterStatistics } = loadTypeScript("src/lib/trimestral-statistics.ts");

test("trimestral statistics count MT 10 as positive and exclude missing marks from denominators", () => {
  const result = aggregateTrimesterStatistics([
    { id: "ana", name: "Ana", subjects: [{ disciplina: "Matemática", mt: 10 }, { disciplina: "Física", mt: null }] },
    { id: "bruno", name: "Bruno", subjects: [{ disciplina: "Matemática", mt: 8 }, { disciplina: "Física", mt: 12 }] },
    { id: "carla", name: "Carla", subjects: [{ disciplina: "Matemática", mt: null }, { disciplina: "Física", mt: 0 }] },
  ]);
  assert.equal(result.activeStudentCount, 3);
  assert.equal(result.assessedStudentCount, 3);
  assert.equal(result.assessedMarkCount, 4);
  assert.equal(result.positiveCount, 2);
  assert.equal(result.negativeCount, 2);
  assert.equal(result.subjects.find(({ subject }) => subject === "Matemática").assessedCount, 2);
  assert.equal(result.subjects.find(({ subject }) => subject === "Matemática").positiveCount, 1);
  assert.equal(result.subjects.find(({ subject }) => subject === "Física").assessedCount, 2);
  assert.equal(result.classAverage, 7.5);
});

test("0–10 trimestral statistics use 5 as the positive cutoff", () => {
  const result = aggregateTrimesterStatistics([
    { id: "ana", name: "Ana", subjects: [{ disciplina: "Matemática", mt: 5 }] },
    { id: "bruno", name: "Bruno", subjects: [{ disciplina: "Matemática", mt: 4.99 }] },
    { id: "carla", name: "Carla", subjects: [{ disciplina: "Matemática", mt: 10 }] },
  ], 10);
  assert.equal(result.positiveCount, 2);
  assert.equal(result.negativeCount, 1);
  assert.ok(Math.abs(result.negativeRate - 100 / 3) < 1e-10);
  assert.equal(result.subjects[0].positiveCount, 2);
  assert.equal(result.subjects[0].negativeCount, 1);
  assert.ok(Math.abs(result.subjects[0].passRate - 200 / 3) < 1e-10);
  assert.ok(Math.abs(result.subjects[0].negativeRate - 100 / 3) < 1e-10);
});

test("least-performing subject and top five students use MT means and deterministic ties", () => {
  const students = [
    { id: "z", name: "Zeca", subjects: [{ disciplina: "História", mt: 11 }, { disciplina: "Matemática", mt: 15 }] },
    { id: "b", name: "Bia", subjects: [{ disciplina: "História", mt: 16 }] },
    { id: "a", name: "Ana", subjects: [{ disciplina: "Matemática", mt: 16 }] },
    { id: "n", name: "Nuno", subjects: [{ disciplina: "História", mt: null }, { disciplina: "Matemática", mt: null }] },
  ];
  const result = aggregateTrimesterStatistics(students);
  assert.equal(result.leastPerformingSubject.subject, "História");
  assert.deepEqual(result.topStudents.map(({ id }) => id), ["a", "b", "z"]);
  assert.equal(result.topStudents.find(({ id }) => id === "z").average, 13);
});

test("trimestral statistics API enforces role, school, year and turma assignments", async () => {
  const turmaFixture = {
    id: "turma-a", name: "11 A", educationType: "ENSINO_GERAL", gradeScale: 10, academicYear: "2026/2027",
    matrizCurricular: { classe: 11, disciplinas: [{ id: "math-id", disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false }] },
    students: [
      { id: "student-a", name: "Ana", avatarUrl: null, grades: [], avaliacoesPauta: [] },
    ],
  };
  let role = "COORDENADOR";
  let assigned = true;
  let receivedGradeScale;
  let aggregationCalls = 0;
  const secondTurmaFixture = { ...turmaFixture, id: "turma-b", name: "11 B", gradeScale: 10 };
  const queries = [];
  const prisma = { turma: { findMany: async (query) => { queries.push(query); return assigned ? query.where.id.in.map((id) => [turmaFixture, secondTurmaFixture].find((turma) => turma.id === id)).filter(Boolean) : []; } } };
  const routeMocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "teacher-user" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ schoolId: "school-a", role, academicYear: "2026/2027", closedAcademicYears: [] }) },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
    "@/lib/trimester-bulletin": { calculateStudentBulletinGrades: ({ trimester, disciplines }) => [{ disciplina: disciplines[0].disciplina, mt: trimester === "I" ? 5 : null }] },
    "@/lib/trimestral-statistics": { aggregateTrimesterStatistics: (students, gradeScale) => { aggregationCalls++; receivedGradeScale = gradeScale; return { totalStudents: students.length, positiveCount: students.flatMap(({ subjects }) => subjects).filter(({ mt }) => mt !== null && mt >= gradeScale / 2).length }; } },
  };
  const originalPrisma = globalThis.trimesterStatisticsPrisma;
  delete globalThis.trimesterStatisticsPrisma;
  let GET;
  try { ({ GET } = loadTypeScript("src/app/api/estatisticas/trimestrais/route.ts", routeMocks)); }
  finally {
    if (originalPrisma === undefined) delete globalThis.trimesterStatisticsPrisma;
    else globalThis.trimesterStatisticsPrisma = originalPrisma;
  }
  const get = (turmaId = "turma-a", trimester = "I") => GET(new Request(`http://localhost/api/estatisticas/trimestrais?turmaIds=${turmaId}&trimester=${trimester}`));

  const valid = await get();
  assert.equal(valid.status, 200);
  const result = await valid.json();
  assert.equal(result.turma.trimester, "I");
  assert.equal(result.statistics.positiveCount, 1);
  assert.equal(receivedGradeScale, 10);
  assert.equal(queries[0].where.teacherAssignments.some.teacher.userId, "teacher-user");
  assert.equal(queries[0].where.schoolId, "school-a");
  assert.equal(queries[0].where.academicYear, "2026/2027");
  assert.deepEqual(queries[0].where.id.in, ["turma-a"]);

  const collective = await GET(new Request("http://localhost/api/estatisticas/trimestrais?turmaIds=turma-a%2Cturma-b&trimester=I"));
  assert.equal(collective.status, 200);
  const collectiveResult = await collective.json();
  assert.equal(collectiveResult.turma.count, 2);
  assert.equal(collectiveResult.turma.gradeScale, 10);
  assert.equal(collectiveResult.statistics.totalStudents, 2);

  secondTurmaFixture.gradeScale = 20;
  const aggregationCountBeforeMixedScales = aggregationCalls;
  const mixedScales = await GET(new Request("http://localhost/api/estatisticas/trimestrais?turmaIds=turma-a%2Cturma-b&trimester=I"));
  assert.equal(mixedScales.status, 409);
  assert.deepEqual((await mixedScales.json()).gradeScales, [10, 20]);
  assert.equal(aggregationCalls, aggregationCountBeforeMixedScales);

  assigned = false;
  assert.equal((await get()).status, 404);
  assert.equal((await get("turma-a", "IV")).status, 400);
  role = "PROFESSOR";
  assert.equal((await get()).status, 403);
  role = "DIRECCAO";
  assigned = true;
  assert.equal((await get()).status, 200);
  assert.equal(queries.at(-1).where.direccaoAssignments.some.teacher.userId, "teacher-user");
});
