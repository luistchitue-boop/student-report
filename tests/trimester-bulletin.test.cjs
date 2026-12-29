/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { PDFDocument } = require("pdf-lib");

const filename = path.resolve(__dirname, "../src/lib/trimester-bulletin.ts");
const pautaFilename = path.resolve(__dirname, "../src/lib/pauta-calculator.ts");
const periodsFilename = path.resolve(__dirname, "../src/lib/trimester-periods.ts");
const pautaModule = new Module(pautaFilename, module);
pautaModule.filename = pautaFilename;
pautaModule.paths = Module._nodeModulePaths(path.dirname(pautaFilename));
pautaModule._compile(ts.transpileModule(fs.readFileSync(pautaFilename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, pautaFilename);
const periodsModule = new Module(periodsFilename, module);
periodsModule.filename = periodsFilename;
periodsModule.paths = Module._nodeModulePaths(path.dirname(periodsFilename));
periodsModule._compile(ts.transpileModule(fs.readFileSync(periodsFilename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, periodsFilename);
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod.require = (id) => id === "@/lib/pauta-calculator" ? pautaModule.exports : id === "@/lib/trimester-periods" ? periodsModule.exports : require(id);
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { calculateStudentBulletinGrades, generateTrimesterBulletinPdf, getBulletinTrimesterForReportMonth, trimesterCalendarBounds } = mod.exports;

const months = [
  ["I", "2026-09-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
  ["II", "2027-01-01T00:00:00.000Z", "2027-04-01T00:00:00.000Z"],
  ["III", "2027-04-01T00:00:00.000Z", "2027-07-01T00:00:00.000Z"],
];

test("trimester absence windows cover exactly the three teaching months", () => {
  for (const [trimester, start, endExclusive] of months) {
    const range = trimesterCalendarBounds("2026/2027", trimester);
    assert.equal(range.start.toISOString(), start);
    assert.equal(range.endExclusive.toISOString(), endExclusive);
  }
  assert.throws(() => trimesterCalendarBounds("invalid", "I"), /Ano lectivo inválido/);
});

test("bulletins are released from December, April and August periods only", () => {
  assert.equal(getBulletinTrimesterForReportMonth(11), "I");
  assert.equal(getBulletinTrimesterForReportMonth(3), "II");
  assert.equal(getBulletinTrimesterForReportMonth(7), "III");
  for (const month of [0, 1, 2, 4, 5, 6, 8, 9, 10]) assert.equal(getBulletinTrimesterForReportMonth(month), null);
});

test("student bulletin uses the same saved-assessment fallback and duplicate-grade selection as council", () => {
  const grades = [
    { subject: "Matemática", term: "Trimestral:II", assessmentType: "NPT", trimester: "II", value: 10, createdAt: new Date("2027-03-01") },
    { subject: "Matemática", term: "Trimestral:II", assessmentType: "NPT", trimester: "II", value: 18, createdAt: new Date("2027-03-02") },
    { subject: "Matemática", term: "Trimestral:II", assessmentType: "AC2", trimester: "II", value: 16, createdAt: new Date("2027-03-01") },
    { subject: "Matemática", term: "Trimestral:II", assessmentType: "NPP", trimester: "II", value: 14, createdAt: new Date("2027-03-01") },
  ];
  const saved = { matrizDisciplinaId: "math", mac1: 10, npt1: 12, mac2: 12, npt2: 15, mac3: null, npt3: null };
  const base = { grades, savedAssessments: [saved], academicYear: "2026/2027", trimester: "II", classe: 10, disciplines: [{ id: "math", disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false }] };
  const [technical] = calculateStudentBulletinGrades({ ...base, educationType: "ENSINO_TECNICO" });
  assert.deepEqual([technical.mac, technical.npp, technical.npt, technical.mt], [12, 14, 10, 12]);
  const [general] = calculateStudentBulletinGrades({ ...base, educationType: "ENSINO_GERAL" });
  assert.deepEqual([general.mac, general.ac2, general.npt, general.mt], [14, 16, 10, 12]);
  const [fallback] = calculateStudentBulletinGrades({ ...base, grades: [], educationType: "ENSINO_TECNICO" });
  assert.deepEqual([fallback.mac, fallback.npt, fallback.mt], [12, 15, null]);
});

test("student bulletin derives each subject's three monthly chart averages without mixing terms", () => {
  const grades = [
    { subject: "Matemática", term: "Semanal:2026-09-07:2026-09-11", assessmentType: null, trimester: null, value: 8, createdAt: new Date("2026-09-11") },
    { subject: "Matemática", term: "Semanal:2026-09-14:2026-09-18", assessmentType: null, trimester: null, value: 12, createdAt: new Date("2026-09-18") },
    { subject: "Matemática", term: "Semanal:2026-10-05:2026-10-09", assessmentType: null, trimester: null, value: 14, createdAt: new Date("2026-10-09") },
    { subject: "Física", term: "Semanal:2026-09-07:2026-09-11", assessmentType: null, trimester: null, value: 20, createdAt: new Date("2026-09-11") },
  ];
  const result = calculateStudentBulletinGrades({ grades, academicYear: "2026/2027", trimester: "I", classe: 10, educationType: "ENSINO_TECNICO", disciplines: [
    { disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false },
    { disciplina: "Física", componente: "CIENTIFICA", temExameFinal: false },
  ] });
  assert.deepEqual(result[0].monthlyAc1, [10, 14, null]);
  assert.deepEqual(result[1].monthlyAc1, [20, null, null]);
});

test("bulletin PDF contains trimester grades, monthly absence totals and full absence details", async () => {
  const data = {
    schoolName: "Escola de Exemplo", schoolAddress: "Luanda", academicYear: "2026/2027", turmaName: "10.ª A", curso: "Informática", classe: 10,
    educationType: "ENSINO_TECNICO", gradeScale: 20, trimester: "I", start: new Date("2026-09-01T00:00:00Z"), end: new Date("2026-11-30T23:59:59Z"), paperSize: "a4",
    disciplinas: [{ disciplina: "Matemática", componente: "CIENTIFICA" }],
    students: [
      { name: "Ana Exemplo", active: true, grades: [{ disciplina: "Matemática", componente: "CIENTIFICA", mac: 12.5, npp: 14, npt: 16, mt: 15 }], absences: [
        { dia: "2026-09-09T00:00:00Z", subject: "Matemática", tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false },
        { dia: "2026-10-15T00:00:00Z", subject: "Matemática", tempo: "2.ª Chamada", faultType: "FALTA_DE_MATERIAL", justified: true },
        { dia: "2026-11-20T00:00:00Z", subject: "Física", tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false },
      ] },
      { name: "Bruno Exemplo", active: true, grades: [{ disciplina: "Matemática", componente: "CIENTIFICA", mac: null, npp: null, npt: null, mt: null }], absences: [] },
    ],
  };
  const bytes = generateTrimesterBulletinPdf(data);
  const document = await PDFDocument.load(bytes);
  assert.ok(document.getPageCount() >= 2, "grades and absence sections should be included");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
  const parsed = await task.promise;
      const pages = [];
      for (let pageNumber = 1; pageNumber <= parsed.numPages; pageNumber += 1) {
        const page = await parsed.getPage(pageNumber);
        pages.push((await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" "));
      }
      const text = pages.join(" ");
  for (const value of ["BOLETIM TRIMESTRAL", "CLASSIFICAÇÕES", "MAC", "NPP", "NPT", "MT", "RESUMO DE FALTAS", "set", "out", "nov", "DETALHE DAS FALTAS", "Ana Exemplo", "Justificada", "Injustificada", "FALTA DE MATERIAL", "2.ª Chamada"]) {
    assert.ok(text.toLocaleLowerCase("pt-AO").includes(value.toLocaleLowerCase("pt-AO")), `Expected PDF to contain ${value}`);
  }
  assert.ok(!text.includes("01/09/2026 a 30/11/2026"), "the trimester date range must not appear");
  assert.ok(text.includes("09/09/2026"), "individual absence dates remain visible");
  await task.destroy();
});

test("general education bulletin substitutes AC2 for NPP", async () => {
  const bytes = generateTrimesterBulletinPdf({
    schoolName: "Escola", academicYear: "2026/2027", turmaName: "10.ª B", curso: "Ciências", classe: 10,
    educationType: "ENSINO_GERAL", gradeScale: 20, trimester: "II", start: new Date("2027-01-01T00:00:00Z"), end: new Date("2027-03-31T23:59:59Z"), paperSize: "a3",
    disciplinas: [{ disciplina: "Biologia", componente: "CIENTIFICA" }],
    students: [{ name: "Carla", active: true, grades: [{ disciplina: "Biologia", componente: "CIENTIFICA", mac: 15, ac2: 17, npt: 18, mt: 16.5 }], absences: [
      { dia: "2026-12-15T00:00:00Z", subject: "Biologia", tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false },
      { dia: "2027-01-08T00:00:00Z", subject: "Biologia", tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: true },
    ] }],
  });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const parsed = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= parsed.numPages; pageNumber += 1) {
    const page = await parsed.getPage(pageNumber);
    pages.push((await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" "));
  }
  const text = pages.join(" ");
  assert.ok(text.includes("AC2"));
  assert.ok(!text.includes("NPP"));
  assert.ok(text.includes("08/01/2027"), "January absences should be included in the trimester window");
  assert.ok(!text.includes("15/12/2026"), "December is outside the three-month January–March trimester window");
  await parsed.cleanup();
});

test("student bulletin excludes disciplines removed from turma subjects", () => {
  const result = calculateStudentBulletinGrades({
    grades: [], academicYear: "2026/2027", trimester: "I", classe: 10, educationType: "ENSINO_TECNICO",
    subjectNames: ["Matemática", "Português"],
    disciplines: [
      { disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false },
      { disciplina: "Física", componente: "CIENTIFICA", temExameFinal: false },
      { disciplina: "Português", componente: "SOCIOCULTURAL", temExameFinal: false },
    ],
  });
  assert.deepEqual(result.map((item) => item.disciplina), ["Matemática", "Português"]);
});

test("student bulletin excludes stale Desenho Técnico after it is removed from turma subjects", () => {
  const result = calculateStudentBulletinGrades({
    grades: [], academicYear: "2026/2027", trimester: "I", classe: 12, educationType: "ENSINO_TECNICO",
    subjectNames: ["Matemática", "Português", "Informática"],
    disciplines: [
      { disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false },
      { disciplina: "Desenho Técnico", componente: "TECNICA_PRATICA", temExameFinal: false },
      { disciplina: "Informática", componente: "TECNICA_PRATICA", temExameFinal: false },
    ],
  });
  assert.deepEqual(result.map((item) => item.disciplina), ["Matemática", "Informática"]);
});
