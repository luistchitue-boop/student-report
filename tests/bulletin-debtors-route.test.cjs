/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the TypeScript route with node:test. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const XLSX = require("xlsx");

const root = path.resolve(__dirname, "..");
function load(file, mocks = {}) {
  const filename = path.join(root, file);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

function setup() {
  const state = { context: { schoolId: "school-a", academicYear: "2025/2026", role: "ADMIN" }, closed: false, member: true, schoolActive: true, failLog: false, snapshots: new Map(), logs: [], locks: [], students: [
    { id: "ana-1", name: "Ana Silva", turmaId: "turma-a", schoolId: "school-a", academicYear: "2025/2026", active: true },
    { id: "ana-2", name: "ÁNA  SILVA", turmaId: "turma-a", schoolId: "school-a", academicYear: "2025/2026", active: true },
    { id: "other", name: "Bruno", turmaId: "turma-a", schoolId: "school-a", academicYear: "2025/2026", active: true },
  ] };
  const key = (scope) => [scope.schoolId, scope.academicYear, scope.periodKey].join(":");
  const prisma = {
    bulletinDebtorImport: {
      findUnique: async ({ where }) => state.snapshots.get(key(where.schoolId_academicYear_periodKey)) ?? null,
      findUniqueOrThrow: async ({ where }) => state.snapshots.get(where.id),
      upsert: async ({ where, create, update }) => {
        const k = key(where.schoolId_academicYear_periodKey);
        const existing = state.snapshots.get(k);
        const snapshot = existing ? { ...existing, ...update } : { ...create, id: k, importedAt: new Date(), debtors: [], clearances: [] };
        state.snapshots.set(k, snapshot);
        return snapshot;
      },
    },
    bulletinDebtor: {
      deleteMany: async ({ where }) => { state.snapshots.get(where.importId).debtors = []; },
      createMany: async ({ data }) => { state.snapshots.get(data[0].importId).debtors.push(...data); },
      findUnique: async ({ where }) => state.snapshots.get(where.importId_normalizedName.importId).debtors.find((d) => d.normalizedName === where.importId_normalizedName.normalizedName) ?? null,
    },
    bulletinDebtorClearance: {
      deleteMany: async ({ where }) => {
        const snapshot = state.snapshots.get(where.importId);
        const original = snapshot.clearances.length;
        snapshot.clearances = where.studentId ? snapshot.clearances.filter((item) => item.studentId !== where.studentId) : [];
        return { count: original - snapshot.clearances.length };
      },
      createMany: async ({ data }) => {
        const { importId, studentId } = data[0];
        const clearances = state.snapshots.get(importId).clearances;
        if (clearances.some((item) => item.studentId === studentId)) return { count: 0 };
        clearances.push({ studentId });
        return { count: 1 };
      },
    },
    student: { findFirst: async ({ where }) => state.students.find((s) => s.id === where.id && s.turmaId === where.turmaId && s.active && s.schoolId === where.turma.schoolId && s.academicYear === where.turma.academicYear) ?? null },
    $queryRaw: async (parts, ...values) => {
      state.locks.push(parts.join("?"));
      const snapshot = state.snapshots.get(key({ schoolId: values[0], academicYear: values[1], periodKey: values[2] }));
      return snapshot ? [{ id: snapshot.id }] : [];
    },
    schoolMembership: { findUnique: async () => state.member ? { role: "ADMIN", school: { isActive: state.schoolActive } } : null },
    academicYearClosure: { findUnique: async () => state.closed ? { id: "closed" } : null },
    activityLog: { create: async ({ data }) => { if (state.failLog) throw new Error("audit failure"); state.logs.push(data); } },
  };
  prisma.$transaction = async (fn) => {
    const before = structuredClone(state.snapshots);
    const logCount = state.logs.length;
    try { return await fn(prisma); }
    catch (error) { state.snapshots = before; state.logs.length = logCount; throw error; }
  };
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "admin", name: "Admin" } }) },
    "@/lib/school-context": { getSchoolContext: async () => state.context },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2025/2026" },
    "@/lib/academic-year-closures": { ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado" },
    "@/lib/activity-log": { describeActorName: (user) => user.name },
    "@/lib/bulletin-debtors": load("src/lib/bulletin-debtors.ts"),
    "@/lib/weekly-coordination": load("src/lib/weekly-coordination.ts"),
    "@/lib/trimester-periods": load("src/lib/trimester-periods.ts"),
  };
  return { state, ...load("src/app/api/admin/reports/debtors/route.ts", mocks), clearance: load("src/app/api/admin/reports/debtors/clearance/route.ts", mocks) };
}

const period = "2025-12-01|2025-12-31";
function file(rows) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Lista");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" });
}
function upload(rows, selectedPeriod = period) {
  const form = new FormData();
  form.append("periodKey", selectedPeriod);
  form.append("file", new Blob([file(rows)]), "lista.xlsx");
  return new Request("http://localhost/api/admin/reports/debtors", { method: "POST", body: form });
}
function query(selectedPeriod = period) {
  return new Request(`http://localhost/api/admin/reports/debtors?periodKey=${encodeURIComponent(selectedPeriod)}`);
}

function change(method, overrides = {}) {
  return new Request("http://localhost/api/admin/reports/debtors/clearance", { method, body: JSON.stringify({ periodKey: period, turmaId: "turma-a", studentId: "ana-1", ...overrides }) });
}

test("import, isolated status, atomic-replacement sequence, and explicit empty list", async () => {
  const { state, GET, POST } = setup();
  assert.equal((await (await GET(query())).json()).imported, false);
  let res = await POST(upload([["Nome do Aluno"], ["Ana"], ["Bruno"]]));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).count, 2);
  assert.equal(state.logs.length, 1);
  assert.deepEqual(state.logs[0].details, { academicYear: "2025/2026", periodKey: period, count: 2 });
  state.context.schoolId = "school-b";
  assert.equal((await (await GET(query())).json()).imported, false);
  state.context.schoolId = "school-a";
  assert.deepEqual((await (await GET(query())).json()).names, ["Ana", "Bruno"]);
  res = await POST(upload([["Nome do Aluno"]]));
  assert.equal(res.status, 200);
  const cleared = await (await GET(query())).json();
  assert.equal(cleared.imported, true);
  assert.equal(cleared.count, 0);
  assert.deepEqual(cleared.names, []);
});

test("invalid imports, closed years and revoked permissions never replace the list", async () => {
  const { state, GET, POST } = setup();
  await POST(upload([["Nome"], ["Ana"]]));
  assert.equal((await POST(upload([["Nome"], ["Ana"], [123]]))).status, 400);
  assert.equal((await POST(upload([["Turma"]]))).status, 400);
  assert.equal((await POST(upload([["Nome"]], "2025-11-01|2025-11-30"))).status, 400);
  state.closed = true;
  assert.equal((await POST(upload([["Nome"]]))).status, 409);
  state.closed = false;
  state.member = false;
  assert.equal((await POST(upload([["Nome"]]))).status, 403);
  state.context.role = "DIRECCAO";
  assert.equal((await GET(query())).status, 403);
  assert.equal((await POST(upload([["Nome"]]))).status, 403);
  state.context.role = "ADMIN";
  assert.deepEqual((await (await GET(query())).json()).names, ["Ana"]);
  assert.equal(state.logs.length, 1);
});

test("duplicate names are imported once and the unique count is returned", async () => {
  const { state, GET, POST } = setup();
  const res = await POST(upload([["Nome do Aluno", "Turma"], ["Ana Silva", "A"], ["  ÁNA   SILVA ", "B"], ["Bruno", "A"], ["bruno", "C"]]));
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.count, 2);
  assert.deepEqual(result.names, ["Ana Silva", "Bruno"]);
  const snapshot = await (await GET(query())).json();
  assert.equal(snapshot.count, 2);
  assert.deepEqual(snapshot.names, ["Ana Silva", "Bruno"]);
  assert.equal(state.logs[0].details.count, 2);
});

test("clearance is individual for homonyms, audited only on changes, and reversible", async () => {
  const { state, GET, POST, clearance } = setup();
  assert.equal((await clearance.POST(change("POST"))).status, 409);
  await POST(upload([["Nome"], ["Ana Silva"]]));
  let res = await clearance.POST(change("POST"));
  assert.equal(res.status, 200);
  let snapshot = await res.json();
  assert.deepEqual(snapshot.names, ["Ana Silva"]);
  assert.deepEqual(snapshot.clearedStudentIds, ["ana-1"]);
  assert.equal(snapshot.changed, true);
  assert.deepEqual((await (await GET(query())).json()).clearedStudentIds, ["ana-1"]);
  assert.equal((await (await clearance.POST(change("POST"))).json()).changed, false);
  assert.equal(state.logs.length, 2);
  assert.equal(state.logs[1].details.studentId, "ana-1");
  assert.ok(state.locks.every((sql) => /FOR UPDATE/.test(sql)));
  assert.equal((await (await clearance.POST(change("POST", { studentId: "ana-2" }))).json()).changed, true);
  snapshot = await (await clearance.DELETE(change("DELETE"))).json();
  assert.deepEqual(snapshot.clearedStudentIds, ["ana-2"]);
  assert.deepEqual(snapshot.names, ["Ana Silva"]);
  assert.equal((await (await clearance.DELETE(change("DELETE"))).json()).changed, false);
  assert.equal(state.logs.length, 4);
});

test("clearances are scoped to school, year and period and reset only when their import is replaced", async () => {
  const { state, GET, POST, clearance } = setup();
  const april = "2026-04-01|2026-04-30";
  await POST(upload([["Nome"], ["Ana Silva"]]));
  await POST(upload([["Nome"], ["Ana Silva"]], april));
  await clearance.POST(change("POST"));
  await clearance.POST(change("POST", { periodKey: april, studentId: "ana-2" }));
  state.context.schoolId = "school-b";
  assert.equal((await clearance.POST(change("POST"))).status, 409);
  await POST(upload([["Nome"], ["Ana Silva"]]));
  assert.equal((await clearance.POST(change("POST"))).status, 404);
  state.context.schoolId = "school-a";
  state.context.academicYear = "2024/2025";
  assert.equal((await clearance.POST(change("POST", { periodKey: "2024-12-01|2024-12-31" }))).status, 409);
  state.context.academicYear = "2025/2026";
  assert.deepEqual((await (await GET(query())).json()).clearedStudentIds, ["ana-1"]);
  const replacement = await (await POST(upload([["Nome"], ["Ana Silva"]]))).json();
  assert.deepEqual(replacement.clearedStudentIds, []);
  assert.deepEqual((await (await GET(query())).json()).clearedStudentIds, []);
  assert.deepEqual((await (await GET(query(april))).json()).clearedStudentIds, ["ana-2"]);
});

test("clearance enforces active admin, open year, period, student and imported name", async () => {
  const { state, POST, clearance } = setup();
  await POST(upload([["Nome"], ["Ana Silva"]]));
  assert.equal((await clearance.POST(change("POST", { periodKey: "2025-11-01|2025-11-30" }))).status, 400);
  assert.equal((await clearance.POST(change("POST", { turmaId: "wrong" }))).status, 404);
  assert.equal((await clearance.POST(change("POST", { studentId: "other" }))).status, 409);
  state.students[0].active = false;
  assert.equal((await clearance.POST(change("POST"))).status, 404);
  state.students[0].active = true;
  state.students[0].academicYear = "2024/2025";
  assert.equal((await clearance.POST(change("POST"))).status, 404);
  state.students[0].academicYear = "2025/2026";
  state.closed = true;
  assert.equal((await clearance.POST(change("POST"))).status, 409);
  state.closed = false;
  state.member = false;
  assert.equal((await clearance.POST(change("POST"))).status, 403);
  state.member = true;
  state.schoolActive = false;
  assert.equal((await clearance.DELETE(change("DELETE"))).status, 403);
  state.schoolActive = true;
  state.context.role = "DIRECCAO";
  assert.equal((await clearance.POST(change("POST"))).status, 403);
  assert.equal(state.logs.length, 1);
});

test("failed replacement rolls back both names and per-student clearances", async () => {
  const { state, GET, POST, clearance } = setup();
  await POST(upload([["Nome"], ["Ana Silva"]]));
  await clearance.POST(change("POST"));
  state.failLog = true;
  const previousError = console.error;
  console.error = () => {};
  try { assert.equal((await POST(upload([["Nome"], ["Bruno"]]))).status, 500); }
  finally { console.error = previousError; }
  const snapshot = await (await GET(query())).json();
  assert.deepEqual(snapshot.names, ["Ana Silva"]);
  assert.deepEqual(snapshot.clearedStudentIds, ["ana-1"]);
});