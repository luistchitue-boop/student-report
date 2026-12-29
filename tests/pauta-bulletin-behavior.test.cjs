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
    { studentId: "Ana", weekStart: new Date("2025-10-10T00:00:00Z"), weekEnd: new Date("2025-10-10T00:00:00Z"), behavior: "Anterior", teacherObservation: "Observação anterior" },
    { studentId: "Ana", weekStart: new Date("2025-11-10T00:00:00Z"), behavior: "Bom" },
    { studentId: "Ana", weekStart: new Date("2025-11-20T00:00:00Z"), behavior: "Muito bom" },
    { studentId: "Ana", weekStart: new Date("2025-11-28T00:00:00Z"), behavior: " " },
    { studentId: "Bruno", weekStart: new Date("2025-10-10T00:00:00Z"), behavior: "Anterior" },
    { studentId: "Bruno", weekStart: new Date("2025-11-10T00:00:00Z"), behavior: null },
  ];
  const captured = [];
  const turma = { id: "turma", name: "10 A", subjects: [], coordinator: { name: "Coordenadora fallback" }, teacherAssignments: [{ teacher: { name: "Professora Coordenadora" } }], educationType: "ENSINO_TECNICO", gradeScale: 20, matrizCurricular: { classe: 10, disciplinas: [], signatureStampUrl: "stamp-url" }, students };
  const councilQueries = [];
  const turmaQueries = [];
  const councilNotes = [
    { studentId: "Ana", turmaId: "turma", periodKey: "TRIMESTRAL-I", observacao: "Nota de Ana" },
    { studentId: "Bruno", turmaId: "turma", periodKey: "TRIMESTRAL-I", observacao: "Nota de Bruno" },
    { studentId: "Ana", turmaId: "turma", periodKey: "TRIMESTRAL-II", observacao: "Outro trimestre" },
    { studentId: "Ana", turmaId: "outra", periodKey: "TRIMESTRAL-I", observacao: "Outra turma" },
    { studentId: "Ana", turmaId: "turma", periodKey: "FINAL-ANTES_EXAMES", observacao: "Conselho final" },
  ];
  const prisma = { turma: { findFirst: async (query) => { turmaQueries.push(query); return turma; } }, absence: { findMany: async () => [] }, studentWeeklyObservation: { findMany: async () => observations }, conselhoNotaAluno: { findMany: async (query) => { councilQueries.push(query); return councilNotes.filter((note) => query.where.studentId.in.includes(note.studentId) && note.turmaId === query.where.conselho.turmaId && note.periodKey === query.where.conselho.periodKey); } } };
  const mocks = {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, PautaAvaliacaoFinalTipo: {}, PautaEpocaExame: {}, PautaTipoExame: {} },
    "pdf-lib": require("pdf-lib"),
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
    "@/lib/turma-documents-pdf": { loadTurmaDocumentLogo: async () => null },
    "@/lib/school-report-email": { makeSchoolWebsiteQrTarget: () => null },
    "qrcode": { toDataURL: async () => null },
    "@/lib/grade-period-closures": { getGradePeriodClosureError: async () => null, getGradeTrimesterMonths: () => [] },
    "@/lib/student-trimester-bulletin": { generateStudentTrimesterBulletinPdf: (data) => { captured.push(data); return renderer.generateStudentTrimesterBulletinPdf({ ...data, avatar: null, signatureStamp: null }); } },
  };
  const renderer = load("src/lib/student-trimester-bulletin.ts", { "@/lib/monthly-grade-color": load("src/lib/monthly-grade-color.ts") });
  const { GET } = load("src/app/api/pautas/route.ts", mocks);
  const response = await GET({ nextUrl: new URL("http://localhost/api/pautas?turmaId=turma&format=boletim&trimester=I") });
  assert.equal(response.status, 200);
  assert.equal(captured.length, 2);
  assert.equal(captured[0].studentName, "Ana");
  assert.deepEqual(turmaQueries[0].select.teacherAssignments, {
    where: { isMain: true, teacher: { user: { schoolMemberships: { some: { schoolId: "school", role: "COORDENADOR" } } } } },
    select: { teacher: { select: { name: true } } }, take: 1,
  });
  assert.equal(captured[0].behavior, "Muito bom");
  assert.equal(captured[0].avatar.data, "https://example.test/Ana.png");
  assert.equal(captured[0].signatureStamp.data, "stamp-url");
  assert.equal(captured[0].weeklyObservations.length, 4);
  assert.equal(captured[0].councilNote, "Nota de Ana");
  assert.equal(captured[1].studentName, "Bruno");
  assert.equal(captured[1].behavior, null);
  assert.equal(captured[1].avatar.data, "https://example.test/Bruno.png");
  assert.equal(captured[1].signatureStamp.data, "stamp-url");
  assert.equal(captured[1].councilNote, "Nota de Bruno");
  assert.equal(councilQueries.length, 1);
  assert.deepEqual(councilQueries[0].where, { studentId: { in: ["Ana", "Bruno"] }, conselho: { turmaId: "turma", periodKey: "TRIMESTRAL-I" } });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(await response.arrayBuffer()), useSystemFonts: true });
  const doc = await task.promise;
  const textByStudent = { Ana: "", Bruno: "" };
  for (let index = 1; index <= doc.numPages; index++) {
    const text = (await (await doc.getPage(index)).getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
    const name = text.includes("Turma: 10 A") && (text.includes("Ana") ? "Ana" : text.includes("Bruno") ? "Bruno" : null);
    assert.ok(name, "every exported page identifies its student");
    textByStudent[name] += ` ${text}`;
  }
  await task.destroy();
  for (const [name, other] of [["Ana", "Bruno"], ["Bruno", "Ana"]]) {
    assert.ok(textByStudent[name].includes(`Nota de ${name}`));
    for (const secret of [`Nota de ${other}`, "Outro trimestre", "Outra turma", "Conselho final"]) assert.ok(!textByStudent[name].includes(secret));
  }
  const next = await GET({ nextUrl: new URL("http://localhost/api/pautas?turmaId=turma&format=boletim&trimester=II") });
  assert.equal(next.status, 200);
  assert.equal(captured[2].councilNote, "Outro trimestre");
  assert.equal(captured[3].councilNote, undefined);
  assert.equal(councilQueries[1].where.conselho.periodKey, "TRIMESTRAL-II");

  const coordinatorResponse = await GET({ nextUrl: new URL("http://localhost/api/pautas?turmaId=turma") });
  assert.equal(coordinatorResponse.status, 200);
  const coordinatorData = await coordinatorResponse.json();
  assert.equal(coordinatorData.pauta.coordinatorName, "Professora Coordenadora");
  turma.teacherAssignments = [];
  const fallback = await GET({ nextUrl: new URL("http://localhost/api/pautas?turmaId=turma") });
  assert.equal(fallback.status, 200);
  assert.equal((await fallback.json()).pauta.coordinatorName, "Coordenadora fallback");
});