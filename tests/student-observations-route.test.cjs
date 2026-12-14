/* eslint-disable @typescript-eslint/no-require-imports -- Load the route with mocked dependencies for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/app/api/student-observations/route.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function setup() {
  const state = {
    user: { id: "user", name: "Coordenador" },
    school: { schoolId: "school", academicYear: "2025/2026", closedAcademicYears: [], role: "COORDENADOR" },
    student: { id: "student", turmaId: "turma" },
    yearClosed: false,
    periodClosed: false,
    record: null,
    writes: [],
    logs: [],
  };
  const prisma = {
    student: { findFirst: async ({ where }) => where.id === state.student?.id && where.turma.schoolId === "school" ? state.student : null },
    studentWeeklyObservation: {
      upsert: async (args) => {
        state.writes.push({ type: "upsert", args });
        state.record = state.record ? { ...state.record, ...args.update } : { id: "observation", ...args.create };
        return state.record;
      },
      deleteMany: async (args) => {
        state.writes.push({ type: "deleteMany", args });
        if (state.record?.studentId === args.where.studentId && state.record.weekStart.getTime() === args.where.weekStart.getTime()) state.record = null;
        return { count: 1 };
      },
    },
  };
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => state.user ? { user: state.user } : null },
    "@/lib/school-context": { getSchoolContext: async () => state.school },
    "@/lib/activity-log": { describeActorName: (user) => user.name, createActivityLog: async (entry) => { state.logs.push(entry); } },
    "@/lib/weekly-coordination": {
      getWeeklyCoordinationPeriods: () => [{ start: new Date(2025, 8, 8, 12), end: new Date(2025, 8, 12, 12) }],
      formatPeriodDate: (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    },
    "@/lib/closed-periods": { isTurmaWeeklyPeriodClosed: async () => state.periodClosed },
    "@/lib/proofread-observation": { proofreadCoordinatorObservation: async (text) => text },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado", isStudentAcademicYearClosed: async () => state.yearClosed },
    "@/lib/academic-year-access": { academicYearAccessFilter: () => ({}) },
  };
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => id in mocks ? mocks[id] : require(id);
  mod._compile(code, filename);
  const base = { studentId: "student", weekStart: "2025-09-08", weekEnd: "2025-09-12" };
  async function put(changes = {}) {
    const response = await mod.exports.PUT(new Request("http://localhost/api/student-observations", {
      method: "PUT", body: JSON.stringify({ ...base, ...changes }),
    }));
    return { status: response.status, body: await response.json() };
  }
  return { state, base, put };
}

test("PUT creates and updates behavior-only observations instead of deleting them", async () => {
  const { state, put } = setup();
  assert.deepEqual(await put({ teacherObservation: "  ", behavior: "  Bom  " }), { status: 200, body: { success: true, saved: true } });
  assert.deepEqual(state.record, {
    id: "observation", studentId: "student", weekStart: new Date("2025-09-08T00:00:00.000Z"), weekEnd: new Date("2025-09-12T00:00:00.000Z"), teacherObservation: "", behavior: "Bom",
  });
  assert.equal(state.writes[0].type, "upsert");
  assert.equal(state.logs[0].details.behavior, "Bom");

  assert.deepEqual(await put({ behavior: " Muito bom " }), { status: 200, body: { success: true, saved: true } });
  assert.equal(state.record.behavior, "Muito bom");
  assert.equal(state.record.teacherObservation, "");
  assert.deepEqual(state.writes.map((write) => write.type), ["upsert", "upsert"]);
  assert.deepEqual(state.writes[1].args.where, { studentId_weekStart: { studentId: "student", weekStart: new Date("2025-09-08T00:00:00.000Z") } });
});

test("PUT keeps teacher-only text and clears behavior; both blank fields delete the matching record", async () => {
  const { state, put } = setup();
  await put({ teacherObservation: "Anterior", behavior: "Bom" });
  assert.deepEqual(await put({ teacherObservation: "  Observação  ", behavior: " \t " }), { status: 200, body: { success: true, saved: true } });
  assert.equal(state.record.teacherObservation, "Observação");
  assert.equal(state.record.behavior, null);
  assert.equal(state.writes.at(-1).type, "upsert");

  assert.deepEqual(await put({ teacherObservation: " \n", behavior: "  " }), { status: 200, body: { success: true, saved: false } });
  assert.equal(state.record, null);
  assert.deepEqual(state.writes.at(-1), { type: "deleteMany", args: { where: { studentId: "student", weekStart: new Date("2025-09-08T00:00:00.000Z") } } });
  assert.deepEqual(await put(), { status: 200, body: { success: true, saved: false } });
});

test("PUT requires authorization and an open, valid student period before writing", async () => {
  const { state, put } = setup();
  const payload = { behavior: "Bom" };
  state.user = null;
  assert.equal((await put(payload)).status, 401);
  state.user = { id: "user", name: "Coordenador" };
  state.school = null;
  assert.equal((await put(payload)).status, 403);
  state.school = { schoolId: "school", academicYear: "2025/2026", closedAcademicYears: [], role: "DIRECCAO" };
  assert.equal((await put(payload)).status, 403);
  state.school.role = "COORDENADOR";
  assert.equal((await put({ ...payload, weekEnd: "2025-09-13" })).status, 400);
  state.student = null;
  assert.equal((await put(payload)).status, 404);
  state.student = { id: "student", turmaId: "turma" };
  state.yearClosed = true;
  assert.equal((await put(payload)).status, 423);
  state.yearClosed = false;
  state.periodClosed = true;
  assert.equal((await put(payload)).status, 403);
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.logs, []);
});