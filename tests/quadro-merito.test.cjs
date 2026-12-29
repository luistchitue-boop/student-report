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

const { selectMeritStudents } = loadTypeScript("src/lib/quadro-merito.ts");

test("merit eligibility requires a 0–20 scale and every MT strictly above 14", () => {
  const students = [
    { id: "qualified", name: "Ana", turmaName: "8 A", subjects: [{ disciplina: "Matemática", mt: 14.01 }, { disciplina: "Português", mt: 16 }] },
    { id: "boundary", name: "Bia", turmaName: "8 A", subjects: [{ disciplina: "Matemática", mt: 14 }, { disciplina: "Português", mt: 18 }] },
    { id: "missing", name: "Carlos", turmaName: "8 A", subjects: [{ disciplina: "Matemática", mt: 17 }, { disciplina: "Português", mt: null }] },
    { id: "low", name: "Dário", turmaName: "8 A", subjects: [{ disciplina: "Matemática", mt: 19 }, { disciplina: "Português", mt: 13 }] },
  ];
  assert.deepEqual(selectMeritStudents(students, 20).map(({ id }) => id), ["qualified"]);
  assert.deepEqual(selectMeritStudents(students, 10), []);
});

test("merit certificate PDF creates one branded page per qualified student", async () => {
  const created = [];
  class MockPdf {
    constructor(options) { this.options = options; this.pages = 1; this.texts = []; this.images = []; this.circles = 0; this.fills = []; this.rectangles = []; this.roundedRectangles = []; this.internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } }; created.push(this); }
    addPage() { this.pages++; }
    setFillColor(...color) { this.fills.push(color); } setTextColor() {} setFont() {} setFontSize() {} setDrawColor() {} setLineWidth() {}
    rect(...args) { this.rectangles.push(args); } roundedRect(...args) { this.roundedRectangles.push(args); } line() {} circle() { this.circles++; }
    text(value) { this.texts.push(String(value)); }
    getTextWidth(value) { return String(value).length * 2; }
    splitTextToSize(value) { return [String(value)]; }
    addImage(...args) { this.images.push(args); }
    output() { return new ArrayBuffer(16); }
  }
  const filename = path.resolve(root, "src/lib/quadro-merito-pdf.ts");
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => id === "jspdf" ? { jsPDF: MockPdf } : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  const { generateMeritBoardPdf } = mod.exports;
  const result = generateMeritBoardPdf({ schoolName: "Complexo Escolar", schoolAddress: "Huambo", schoolWebsite: "https://escola.example", academicYear: "2025/2026", trimester: "III", logo: { data: "data:image/png;base64,logo", format: "PNG" }, qrCode: { data: "data:image/png;base64,qr", format: "PNG" }, certificates: [
    { id: "ana", name: "Ana Manuel", turmaName: "10CEJ", educationType: "ENSINO_GERAL", subjects: [{ disciplina: "Matemática", mt: 16 }], avatar: { data: "data:image/png;base64,avatar-a", format: "PNG" } },
    { id: "bruno", name: "Bruno Paulo", turmaName: "8 B", educationType: "ENSINO_TECNICO", subjects: [{ disciplina: "Português", mt: 17 }], avatar: { data: "data:image/png;base64,avatar-b", format: "PNG" } },
  ] });
  assert.equal(result.byteLength, 16);
  assert.equal(created[0].options.format, "a4");
  assert.equal(created[0].options.orientation, "landscape");
  assert.equal(created[0].pages, 2);
  assert.ok(created[0].images.some(([data]) => data.includes("logo")));
  assert.ok(created[0].images.some(([data]) => data.includes("qr")));
  const avatarImages = created[0].images.filter(([data]) => data.includes("avatar-"));
  assert.equal(avatarImages.length, 2);
  assert.notEqual(avatarImages[0][6], avatarImages[1][6], "different students need different image aliases");
  assert.ok(created[0].texts.some((text) => text.includes("QUADRO DE MÉRITO / III TRIMESTRE")));
  assert.ok(created[0].texts.includes("Margarido António"));
  assert.ok(created[0].texts.includes("Isaías Chitue"));
  assert.ok(created[0].texts.includes("Complexo Escolar Privado do Huambo"));
  assert.ok(created[0].texts.includes("Instituto Médio Privado Politécnico do Huambo"));
  assert.ok(created[0].circles > 0);
  assert.ok(created[0].fills.some(([r, g, b]) => r === 255 && g === 250 && b === 241), "page uses a warm ivory background");
  assert.equal(created[0].fills.some(([r, g, b]) => r === 255 && g === 255 && b === 255), false, "certificate no longer paints the page or inset pure white");
  assert.equal(created[0].roundedRectangles.some(([x, y, w, h]) => x === 4 && y === 4 && w > 280 && h > 190), false, "no enclosing blue outline is drawn around the page");
  assert.ok(created[0].texts.some((text) => text.includes("10ªCEJ")), "turma name uses compact ordinal format");
  assert.ok(created[0].fills.some(([r, g, b]) => r === 225 && g === 214 && b === 205), "avatar shadow is soft and light");
});

test("merit endpoint exports only eligible students across assigned 0–20 turmas", async () => {
  const state = { query: null, pdfInput: null };
  const turmas = [
    { id: "turma-a", name: "8 A", gradeScale: 20, educationType: "ENSINO_GERAL", academicYear: "2025/2026", matrizCurricular: { classe: 11, disciplinas: [{ id: "math", disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false }] }, students: [{ id: "ana", name: "Ana", avatarUrl: null, grades: [], avaliacoesPauta: [] }] },
    { id: "turma-scale10", name: "7 B", gradeScale: 10, educationType: "ENSINO_GERAL", academicYear: "2025/2026", matrizCurricular: { classe: 10, disciplinas: [], }, students: [] },
  ];
  const prisma = { turma: { findMany: async (query) => { state.query = query; return turmas; } } };
  const mocks = {
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
    "@/auth": { auth: async () => ({ user: { id: "coordinator" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({ schoolId: "school-a", role: "COORDENADOR", academicYear: undefined, closedAcademicYears: [], school: { name: "Escola", address: null, website: "https://escola.example" } }) },
    "@/lib/academic-years": { DEFAULT_ACADEMIC_YEAR: "2025/2026" },
    "@/lib/trimester-bulletin": { calculateStudentBulletinGrades: ({ disciplines }) => disciplines.map(({ disciplina }) => ({ disciplina, mt: 15 })) },
    "@/lib/quadro-merito": { selectMeritStudents: (students, scale) => scale === 20 ? students : [] },
    "@/lib/quadro-merito-pdf": { generateMeritBoardPdf: (input) => { state.pdfInput = input; return new ArrayBuffer(8); } },
    "@/lib/turma-documents-pdf": { loadTurmaDocumentLogo: async () => "data:image/png;base64,logo" },
    "@/lib/school-report-email": { makeSchoolWebsiteQrTarget: () => "https://escola.example" },
    "@/lib/report-avatar": { loadCircularAvatarDataUrl: async () => null },
    "qrcode": { toDataURL: async () => "data:image/png;base64,qr" },
  };
  const filename = path.resolve(root, "src/app/api/estatisticas/merit/route.ts");
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  const originalPrisma = globalThis.meritBoardPrisma;
  delete globalThis.meritBoardPrisma;
  let GET;
  try { mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename); ({ GET } = mod.exports); }
  finally {
    if (originalPrisma === undefined) delete globalThis.meritBoardPrisma;
    else globalThis.meritBoardPrisma = originalPrisma;
  }
  const response = await GET(new Request("http://localhost/api/estatisticas/merit?trimester=III"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(state.query.where.gradeScale, 20);
  assert.equal(state.query.where.schoolId, "school-a");
  assert.equal(state.query.where.academicYear, "2025/2026");
  assert.equal(state.query.where.teacherAssignments.some.teacher.userId, "coordinator");
  assert.equal(state.pdfInput.certificates.length, 1);
  assert.equal(state.pdfInput.certificates[0].name, "Ana");
  assert.equal(state.pdfInput.trimester, "III");
});
