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

test("pauta bulletin export selects the last month's behavior independently for each student", async () => {
  const students = ["Ana", "Bruno"].map((name) => ({ id: name, name, active: true, avatarUrl: `https://example.test/${name}.png`, grades: [], absences: [], examesPauta: [], avaliacoesPauta: [], notasConclusaoPauta: [] }));
  const observations = [
    { studentId: "Ana", weekStart: new Date("2025-10-10T00:00:00Z"), behavior: "Anterior", teacherObservation: "Observação anterior" },
    { studentId: "Ana", weekStart: new Date("2025-11-10T00:00:00Z"), behavior: "Bom" },
    { studentId: "Ana", weekStart: new Date("2025-11-20T00:00:00Z"), behavior: "Muito bom" },
    { studentId: "Ana", weekStart: new Date("2025-11-28T00:00:00Z"), behavior: " " },
    { studentId: "Bruno", weekStart: new Date("2025-10-10T00:00:00Z"), behavior: "Anterior" },
    { studentId: "Bruno", weekStart: new Date("2025-11-10T00:00:00Z"), behavior: null },
  ];
  const captured = [];
  const turma = { id: "turma", name: "10 A", educationType: "ENSINO_TECNICO", gradeScale: 20, matrizCurricular: { classe: 10, disciplinas: [], signatureStampUrl: "stamp-url" }, students };
  const prisma = { turma: { findFirst: async () => turma }, absence: { findMany: async () => [] }, studentWeeklyObservation: { findMany: async () => observations } };
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, PautaAvaliacaoFinalTipo: {}, PautaEpocaExame: {}, PautaTipoExame: {} },
    "pdf-lib": { PDFDocument: { load: async () => ({ getPageIndices: () => [0] }), create: async () => ({ copyPages: async () => [{}], addPage: () => {}, save: async () => new Uint8Array([1]) }) } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ role: "ADMIN", schoolId: "school", academicYear: "2025/2026", school: { name: "Escola" } }) },
    "@/lib/student-roster-order": { studentRosterOrderBy: [] },
    "@/lib/pauta-calculator": { avaliarTransicao: () => "TRANSITA", calcularMediasMensaisAC1: () => [] },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2025/2026" },
    "@/lib/academic-year-closures": {},
    "@/lib/pauta-export": {},
    "@/lib/trimester-periods": load("src/lib/trimester-periods.ts"),
    "@/lib/report-observations": load("src/lib/report-observations.ts"),
    "@/lib/report-avatar": { loadCircularAvatarDataUrl: async (url) => ({ data: url, format: "PNG" }) },
    "@/lib/pauta-signature-stamp": { loadPautaSignatureStamp: async (url) => ({ data: url, format: "PNG", width: 200, height: 100 }) },
    "@/lib/student-trimester-bulletin": { generateStudentTrimesterBulletinPdf: (data) => { captured.push(data); return new Uint8Array([1]); } },
  };
  const { GET } = load("src/app/api/pautas/route.ts", mocks);
  const response = await GET({ nextUrl: new URL("http://localhost/api/pautas?turmaId=turma&format=boletim&trimester=I") });
  assert.equal(response.status, 200);
  assert.equal(captured.length, 2);
  assert.equal(captured[0].studentName, "Ana");
  assert.equal(captured[0].behavior, "Muito bom");
  assert.equal(captured[0].avatar.data, "https://example.test/Ana.png");
  assert.equal(captured[0].signatureStamp.data, "stamp-url");
  assert.equal(captured[0].weeklyObservations.length, 4);
  assert.equal(captured[1].studentName, "Bruno");
  assert.equal(captured[1].behavior, null);
  assert.equal(captured[1].avatar.data, "https://example.test/Bruno.png");
  assert.equal(captured[1].signatureStamp.data, "stamp-url");
});