/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/admin/closed-periods/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const helperFilename = path.resolve(__dirname, "../src/lib/grade-period-closures.ts");
const helperModule = new Module(helperFilename, module);
helperModule.filename = helperFilename;
helperModule.paths = Module._nodeModulePaths(path.dirname(helperFilename));
helperModule._compile(ts.transpileModule(fs.readFileSync(helperFilename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, helperFilename);

function setup() {
  delete globalThis.prismaAdminPeriods;
  const state = {
    user: { id: "admin", name: "School Admin", email: "admin@example.test" },
    school: { schoolId: "school", academicYear: "2026/2027", role: "ADMIN" },
    yearClosed: false,
    turmas: [
      { id: "general", name: "10.ª Geral", educationType: "ENSINO_GERAL", schoolId: "school", academicYear: "2026/2027" },
      { id: "technical", name: "10.ª Técnico", educationType: "ENSINO_TECNICO", schoolId: "school", academicYear: "2026/2027" },
      { id: "foreign", name: "Other School", educationType: "ENSINO_GERAL", schoolId: "other", academicYear: "2026/2027" },
    ],
    closures: [], logs: [],
  };
  let nextId = 1;
  const keyOf = (entry) => [entry.turmaId, entry.periodType, entry.periodKey, entry.assessmentType].join("|");
  const prisma = {
    closedWeeklyPeriod: { findMany: async () => [] },
    closedTurmaMonthlyPeriod: { findMany: async () => [] },
    academicYearClosure: { findUnique: async () => state.yearClosed ? { closedAt: new Date(), closedBy: { name: "Admin", email: "admin@example.test" }, reason: null } : null, deleteMany: async () => ({ count: 0 }), upsert: async () => ({ closedAt: new Date(), closedBy: { name: "Admin", email: "admin@example.test" }, reason: null }) },
    turma: { findMany: async ({ where }) => state.turmas.filter((turma) => where.id ? where.id.in.includes(turma.id) && turma.schoolId === where.schoolId && turma.academicYear === where.academicYear : turma.schoolId === where.schoolId && turma.academicYear === where.academicYear).map(({ id, name, educationType }) => ({ id, name, educationType })) },
    gradePeriodClosure: {
      findMany: async ({ where }) => {
        if (where.OR) return state.closures.filter((closure) => where.OR.some((record) => keyOf(record) === keyOf(closure)));
        return state.closures.filter((closure) => state.turmas.some((turma) => turma.id === closure.turmaId && turma.schoolId === where.turma.schoolId && turma.academicYear === where.turma.academicYear));
      },
      findUnique: async ({ where }) => state.closures.find((closure) => keyOf(closure) === keyOf(where.turmaId_periodType_periodKey_assessmentType)) ?? null,
      create: async ({ data, select }) => {
        const created = { id: `closure-${nextId++}`, ...data };
        state.closures.push(created);
        return Object.keys(select).reduce((result, key) => ({ ...result, [key]: created[key] }), {});
      },
      deleteMany: async ({ where }) => {
        const before = state.closures.length;
        state.closures = state.closures.filter((closure) => !where.id.in.includes(closure.id));
        return { count: before - state.closures.length };
      },
    },
    $transaction: async (callback) => callback(prisma),
  };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => state.user ? { user: state.user } : null },
    "@/lib/school-context": { getSchoolContext: async () => state.school },
    "@/lib/closed-periods": { isWeeklyPeriodClosed: async () => false, getClosedWeeklyPeriods: async () => [] },
    "@/lib/weekly-coordination": { formatPeriodDate: (date) => date.toISOString().slice(0, 10), getMonthlyCoordinationPeriods: () => [], getWeeklyCoordinationPeriods: () => [] },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2026/2027" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isAcademicYearClosed: async () => state.yearClosed },
    "@/lib/grade-period-closures": helperModule.exports,
    "@/lib/activity-log": { describeActorName: (user) => user.name, createActivityLog: async (entry) => state.logs.push(entry) },
  };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => id in mocks ? mocks[id] : require(id);
  mod._compile(code, filename);
  async function post(data) {
    const response = await mod.exports.POST(new Request("http://localhost/api/admin/closed-periods", { method: "POST", body: JSON.stringify(data) }));
    return { status: response.status, body: await response.json() };
  }
  return { state, get: mod.exports.GET, post };
}

const multiMonthly = { action: "closeGradePeriods", turmaIds: ["general", "technical"], periodType: "MONTHLY", periodKeys: ["2026-09", "2026-10"], assessmentTypes: ["AC1"], reason: "Closing monthly assessment" };

test("GET returns active-year turmas with education type and scoped grade closures", async () => {
  const { state, get, post } = setup();
  await post(multiMonthly);
  const response = await get();
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.turmas.map(({ id, educationType }) => [id, educationType]), [["general", "ENSINO_GERAL"], ["technical", "ENSINO_TECNICO"]]);
  assert.equal(data.gradeClosures.length, 4);
  assert.equal(data.gradeClosures[0].reason, "Closing monthly assessment");
  assert.equal(state.logs.length, 4);
});

test("batch close is idempotent and open removes only selected grade closures", async () => {
  const { state, post } = setup();
  const first = await post(multiMonthly);
  assert.deepEqual(first.body, { success: true, changed: 4 });
  assert.equal(state.logs.length, 4);
  assert.equal((await post(multiMonthly)).body.changed, 0);
  assert.equal(state.logs.length, 4);
  const opened = await post({ ...multiMonthly, action: "openGradePeriods", periodKeys: ["2026-09"] });
  assert.deepEqual(opened.body, { success: true, changed: 2 });
  assert.equal(state.closures.length, 2);
  assert.equal(state.logs.length, 6);
  assert.equal(state.logs.some((entry) => JSON.stringify(entry.details).includes("Closing monthly assessment")), false);
});

test("validates every selected turma/type combination and period key", async () => {
  const { post } = setup();
  assert.equal((await post({ ...multiMonthly, assessmentTypes: ["AC1", "NPT"] })).status, 400);
  assert.equal((await post({ ...multiMonthly, periodType: "TRIMESTER", periodKeys: ["I"], assessmentTypes: ["AC2", "NPP"] })).status, 400);
  assert.equal((await post({ ...multiMonthly, turmaIds: ["general"], periodType: "TRIMESTER", periodKeys: ["I"], assessmentTypes: ["AC2"] })).status, 200);
  assert.equal((await post({ ...multiMonthly, turmaIds: ["technical"], periodType: "TRIMESTER", periodKeys: ["II"], assessmentTypes: ["NPP", "NPT"] })).status, 200);
  assert.equal((await post({ ...multiMonthly, periodKeys: ["2027-09"] })).status, 400);
  assert.equal((await post({ ...multiMonthly, turmaIds: ["general", "foreign"] })).status, 400);
});

test("authorization and closed academic year block reads or mutations", async () => {
  const { state, get, post } = setup();
  state.user = null;
  assert.equal((await get()).status, 403);
  assert.equal((await post(multiMonthly)).status, 403);
  state.user = { id: "coordinator" };
  state.school.role = "COORDENADOR";
  assert.equal((await get()).status, 403);
  state.school.role = "ADMIN";
  state.yearClosed = true;
  assert.deepEqual(await post(multiMonthly), { status: 423, body: { error: "Ano fechado" } });
  assert.equal(state.closures.length, 0);
});
