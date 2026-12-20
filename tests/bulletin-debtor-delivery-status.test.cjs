/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the TypeScript route with node:test. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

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
  const parent = { id: "parent", name: "Encarregado", email: "parent@example.com", phone: "" };
  const student = { id: "student", name: "José Silva", turmaId: "turma", parents: [parent], grades: [], absences: [], weeklyObservations: [] };
  const state = { debtors: ["jose silva"], clearances: [], deliveries: [], councilNotes: [], councilQueries: [] };
  const prisma = {
    turma: { findMany: async () => [{ id: "turma", name: "Turma" }] },
    student: { findMany: async () => [student] },
    reportDelivery: { findMany: async () => state.deliveries },
    conselhoNotaAluno: { findMany: async (query) => { state.councilQueries.push(query); return state.councilNotes.filter((note) => note.periodKey === query.where.conselho.periodKey && note.schoolId === query.where.conselho.turma.schoolId && note.academicYear === query.where.conselho.turma.academicYear); } },
    bulletinDebtorImport: { findUnique: async () => ({ debtors: state.debtors.map((normalizedName) => ({ normalizedName })), clearances: state.clearances.map((studentId) => ({ studentId })) }) },
  };
  prisma.$transaction = async (fn) => fn(prisma);
  delete global.prismaAdminDeliveryStatus;
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, ReportDeliveryType: { MONTHLY: "MONTHLY", TRIMESTER_BULLETIN: "TRIMESTER_BULLETIN", BULLETIN_PAYMENT_NOTICE: "BULLETIN_PAYMENT_NOTICE" } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ role: "ADMIN", schoolId: "school", academicYear: "2025/2026" }) },
    "@/lib/email-address": { isSendableEmailAddress: (email) => email.includes("@") },
    "@/lib/monthly-report-data": { hasMonthlyReportData: () => false },
    "@/lib/weekly-coordination": { formatPeriodDate: (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`, getWeeklyCoordinationPeriods: () => [] },
    "@/lib/report-observations": { observationPeriodBounds: () => ({}) },
    "@/lib/trimester-bulletin": { getBulletinTrimesterForReportMonth: () => "I", trimesterCalendarBounds: () => ({ start: new Date("2025-09-01"), endExclusive: new Date("2025-12-01") }) },
    "@/lib/pauta-calculator": { getTrimesterMonthlyReportCutoff: () => "2025-11-30" },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2025/2026" },
    "@/lib/bulletin-debtors": load("src/lib/bulletin-debtors.ts"),
  };
  const { GET } = load("src/app/api/admin/reports/delivery-status/route.ts", mocks);
  const query = () => GET(new Request("http://localhost/api/admin/reports/delivery-status?periodKey=2025-12-01%7C2025-12-31&reportType=TRIMESTER_BULLETIN"));
  const delivery = (reportType, status) => ({ id: reportType, turmaId: "turma", studentId: student.id, recipientName: parent.name, recipientEmail: parent.email, status, reportType, error: "Falhou", attemptedAt: new Date(), student: { name: student.name, parents: [parent] }, turma: { name: "Turma" } });
  return { state, student, query, delivery };
}

test("debtors without grade data appear for payment notice and failed notices are distinguishable", async () => {
  const { state, query, delivery } = setup();
  let result = await (await query()).json();
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].status, "NOT_SENT");
  assert.equal(result.issues[0].paymentNotice, true);
  state.deliveries = [delivery("BULLETIN_PAYMENT_NOTICE", "FAILED")];
  result = await (await query()).json();
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].status, "FAILED");
  assert.equal(result.issues[0].paymentNotice, true);
});

test("a successful payment notice does not hide an unsent bulletin after debts are cleared", async () => {
  const { state, student, query, delivery } = setup();
  student.absences.push({ id: "absence" });
  state.deliveries = [delivery("BULLETIN_PAYMENT_NOTICE", "SENT")];
  assert.equal((await (await query()).json()).issues.length, 0);
  state.debtors = [];
  let issues = (await (await query()).json()).issues;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, "NOT_SENT");
  assert.equal(issues[0].paymentNotice, false);
  state.deliveries.push(delivery("TRIMESTER_BULLETIN", "FAILED"));
  issues = (await (await query()).json()).issues;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, "FAILED");
  state.debtors = ["jose silva"];
  assert.equal((await (await query()).json()).issues.length, 0);
});

test("individual clearance switches the matching delivery without changing the imported name", async () => {
  const { state, student, query, delivery } = setup();
  student.absences.push({ id: "absence" });
  state.deliveries = [delivery("BULLETIN_PAYMENT_NOTICE", "SENT"), delivery("TRIMESTER_BULLETIN", "FAILED")];
  assert.equal((await (await query()).json()).issues.length, 0);
  state.clearances = [student.id];
  let issues = (await (await query()).json()).issues;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].paymentNotice, false);
  assert.equal(issues[0].status, "FAILED");
  state.deliveries = [delivery("BULLETIN_PAYMENT_NOTICE", "SENT")];
  issues = (await (await query()).json()).issues;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, "NOT_SENT");
  assert.equal(issues[0].paymentNotice, false);
});

test("delivery status tracks nonblank council notes only for the student's turma and requested period", async () => {
  const { state, query, delivery } = setup();
  state.debtors = [];
  const note = { studentId: "student", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-I", schoolId: "school", academicYear: "2025/2026", observacao: "   " };
  state.councilNotes = [note, { ...note, observacao: "Outra turma", conselho: { turmaId: "other" } }, { ...note, observacao: "Outro período", periodKey: "TRIMESTRAL-II" }, { ...note, observacao: "Outra escola", schoolId: "other" }];
  assert.equal((await (await query()).json()).issues.length, 0);
  note.observacao = "  Nota do conselho  ";
  let issues = (await (await query()).json()).issues;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, "NOT_SENT");
  state.deliveries = [delivery("TRIMESTER_BULLETIN", "FAILED")];
  issues = (await (await query()).json()).issues;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, "FAILED");
  assert.equal(state.councilQueries.length, 3);
  assert.deepEqual(state.councilQueries[0].where.conselho, { periodKey: "TRIMESTRAL-I", turma: { schoolId: "school", academicYear: "2025/2026" } });
});