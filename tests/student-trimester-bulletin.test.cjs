/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the PDF renderer in Node. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { PDFDocument } = require("pdf-lib");
const sharp = require("sharp");

function load(file, mocks = {}) {
  const filename = path.resolve(__dirname, `../src/lib/${file}.ts`);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  return mod.exports;
}
const { generateStudentTrimesterBulletinPdf } = load("student-trimester-bulletin", { "@/lib/monthly-grade-color": load("monthly-grade-color") });

async function pdfText(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
  const doc = await task.promise;
  const pages = [];
  for (let index = 1; index <= doc.numPages; index++) {
    const page = await doc.getPage(index);
    pages.push((await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" "));
  }
  await task.destroy();
  return pages.join(" ");
}

const input = {
  schoolName: "Escola Exemplo", schoolAddress: "Huambo", studentName: "Ana Exemplo", turmaName: "10 A", academicYear: "2026/2027",
  trimester: "I", start: new Date("2026-09-01T00:00:00Z"), end: new Date("2026-11-30T23:59:59Z"),
  educationType: "ENSINO_TECNICO", gradeScale: 20,
  grades: [
    { disciplina: "Matemática", componente: "CIENTIFICA", mac: 9.5, npp: 12, npt: 14, mt: 11.75, monthlyAc1: [8, 10, 12] },
    { disciplina: "Física", componente: "CIENTIFICA", mac: 17, npp: null, npt: 18, mt: 17.5, monthlyAc1: [0, null, 18] },
  ],
  absences: [
    { dia: "2026-09-09T00:00:00Z", subject: "Matemática", tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false },
    { dia: "2026-10-15T00:00:00Z", subject: "Física", tempo: "2.ª Chamada", faultType: "FALTA_DE_MATERIAL", justified: true },
  ], behavior: "Bom",
};

test("portrait bulletin presents student identity, council grade columns and complete trimester absences", async () => {
  const bytes = generateStudentTrimesterBulletinPdf(input);
  const doc = await PDFDocument.load(bytes);
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(height > width, "student bulletin must be A4 portrait like the monthly report");
  const text = await pdfText(bytes);
  for (const value of ["BOLETIM TRIMESTRAL", "Ana Exemplo", "Desempenho por disciplina", "Matemática", "Física", "MAC", "NPP", "NPT", "MT", "09.50", "12.00", "14.00", "11.75", "Resumo de faltas por mês", "Detalhe das faltas", "09/09/2026", "15/10/2026", "Justificada", "Injustificada", "Bom"]) {
    assert.ok(text.includes(value), `Missing ${value}`);
  }
  assert.ok(text.includes("I trimestre"));
  assert.ok(!text.includes("Iº trimestre"));
  assert.ok(!text.includes("01/09/2026 a 30/11/2026"), "the trimester date range must not appear");
});

test("each bulletin page labels the trimester without an ordinal suffix", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const trimester of ["I", "II", "III"]) {
    const bytes = generateStudentTrimesterBulletinPdf({ ...input, trimester });
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    const doc = await task.promise;
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
      assert.ok(text.includes(`${trimester} trimestre`));
      assert.ok(!text.includes(`${trimester}º trimestre`));
    }
    await task.destroy();
  }
});

test("first-page identification uses the left margin without a photo and leaves room for a photo otherwise", async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#673b29" } }).png().toBuffer();
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const [avatar, expectedX] of [[null, 40], [{ data: `data:image/png;base64,${image.toString("base64")}`, format: "PNG" }, 135]]) {
    const bytes = generateStudentTrimesterBulletinPdf({ ...input, avatar });
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    const page = await (await task.promise).getPage(1);
    const items = (await page.getTextContent()).items.filter((item) => "str" in item);
    for (const label of ["Ana Exemplo", "Turma: 10 A", "Ano lectivo: 2026/2027"]) {
      const item = items.find((entry) => entry.str === label);
      assert.ok(item, `missing ${label}`);
      assert.equal(item.transform[4], expectedX, `${label} should start at ${expectedX}`);
    }
    await task.destroy();
  }
});

test("student PDF compares three monthly AC1 averages with trimester tests for every subject", async () => {
  const text = await pdfText(generateStudentTrimesterBulletinPdf(input));
  assert.ok(text.includes("Evolução mensal por disciplina"));
  assert.ok(text.includes("Média das notas semanais de cada mês (AC1)"));
  for (const month of ["setembro", "outubro", "novembro"]) assert.ok(text.toLocaleLowerCase("pt-AO").includes(month));
  for (const value of ["08.00", "10.00", "12.00", "00.00"]) assert.ok(text.includes(value), `missing chart value ${value}`);
  assert.ok(text.includes("NPT") && text.includes("NPP"));
  assert.ok(text.includes("Observações semanais do coordenador"), "existing sections are retained");
});

test("subject charts include AC2 for general education and NPP for technical education", async () => {
  for (const [educationType, assessment, other] of [["ENSINO_GERAL", "AC2", "NPP"], ["ENSINO_TECNICO", "NPP", "AC2"]]) {
    const grades = [
      { ...input.grades[0], ac2: 16.25, npp: 16.25, npt: 13.75, monthlyAc1: [1, 2, 3] },
      { ...input.grades[1], ac2: 0, npp: 0, npt: null, monthlyAc1: [4, 5, 6] },
      { ...input.grades[1], disciplina: "Química", ac2: null, npp: null, monthlyAc1: [7, 8, 9] },
    ];
    const text = await pdfText(generateStudentTrimesterBulletinPdf({ ...input, educationType, grades }));
    const chart = text.slice(text.indexOf("Evolução mensal por disciplina"), text.indexOf("Resumo de faltas por mês"));
    assert.ok(chart, "chart section is present");
    assert.equal((chart.match(new RegExp(`\\b${assessment}\\b`, "g")) ?? []).length, 3, `${assessment} appears once per subject`);
    assert.doesNotMatch(chart, new RegExp(`\\b${other}\\b`));
    assert.match(chart, new RegExp(`${assessment}\\s+16\\.25`));
    assert.match(chart, new RegExp(`${assessment}\\s+00\\.00`));
    assert.match(chart, new RegExp(`${assessment}\\s+—`));
    assert.equal((chart.match(/\bNPT\b/g) ?? []).length, 3);
  }
});

test("technical bulletin explains MAC, MT, NPP and the third-trimester exam exception", async () => {
  const text = await pdfText(generateStudentTrimesterBulletinPdf({ ...input, trimester: "III", start: new Date("2027-04-01T00:00:00Z"), end: new Date("2027-06-30T23:59:59Z") }));
  for (const phrase of ["Como são calculadas as médias", "MAC = média acumulada", "MT = (MAC + NPP + NPT) / 3", "MT3 = (MT1 + MT2 + MAC3) / 3", "Os gráficos mensais mostram a média"]) {
    assert.ok(text.includes(phrase), `Missing technical explanation: ${phrase}`);
  }
  assert.ok(!text.includes("MAC = (AC1 + AC2) / 2"));
});

test("general bulletin explains the AC1, AC2, MAC and MT formulas without the technical exam exception", async () => {
  const text = await pdfText(generateStudentTrimesterBulletinPdf({ ...input, trimester: "III", educationType: "ENSINO_GERAL" }));
  for (const phrase of ["Como são calculadas as médias", "AC1 = média acumulada", "MAC = (AC1 + AC2) / 2", "MT = (MAC + NPT) / 2", "duas casas decimais"]) {
    assert.ok(text.includes(phrase), `Missing general explanation: ${phrase}`);
  }
  assert.ok(!text.includes("A NPP é apresentada separadamente"));
  assert.ok(!text.includes("MT3 = (MT1 + MT2 + MAC3) / 3"));
});

test("general education uses AC2 and preserves details across multiple pages", async () => {
  const absences = Array.from({ length: 48 }, (_, index) => ({ dia: "2026-10-15T00:00:00Z", subject: `Disciplina ${index + 1}`, tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false }));
  const bytes = generateStudentTrimesterBulletinPdf({ ...input, educationType: "ENSINO_GERAL", grades: [{ ...input.grades[0], ac2: 15 }], absences });
  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() >= 3);
  const text = await pdfText(bytes);
  assert.ok(text.includes("AC2"));
  assert.ok(!text.includes("NPP"));
  assert.ok(text.includes("15.00"));
  assert.ok(text.includes("Disciplina 48"), "last absence remains present after pagination");
});

test("first-page grade table omits AC2 for general education and retains NPP for technical education", () => {
  const calls = [];
  class MockPdf {
    constructor() { this.internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 } }; }
    text(...args) { calls.push(args); return this; }
    splitTextToSize(value) { return [value]; }
    output() { return new ArrayBuffer(0); }
    setFillColor() { return this; } setTextColor() { return this; } setFont() { return this; }
    setFontSize() { return this; } setDrawColor() { return this; } setLineWidth() { return this; }
    rect() { return this; } circle() { return this; } roundedRect() { return this; }
    line() { return this; } addPage() { return this; } addImage() { return this; }
  }
  const renderer = load("student-trimester-bulletin", { "@/lib/monthly-grade-color": load("monthly-grade-color"), jspdf: { jsPDF: MockPdf } });
  const getTableHeadings = (educationType) => {
    calls.length = 0;
    renderer.generateStudentTrimesterBulletinPdf({ ...input, educationType, grades: [{ ...input.grades[0], ac2: 15, npp: 14 }] });
    const tableY = calls.find(([value]) => value === "Disciplina")?.[2];
    assert.ok(tableY !== undefined, "grade table should render a discipline header");
    return calls.filter(([, , y]) => y === tableY).map(([text]) => text);
  };
  const generalHeadings = getTableHeadings("ENSINO_GERAL");
  assert.deepEqual(generalHeadings, ["Disciplina", "MAC", "NPT", "MT"]);
  const technicalHeadings = getTableHeadings("ENSINO_TECNICO");
  assert.deepEqual(technicalHeadings, ["Disciplina", "MAC", "NPP", "NPT", "MT"]);
});

test("every continuation page identifies the student and repeats their photo when available", async () => {
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#673b29" } }).png().toBuffer();
  const absences = Array.from({ length: 75 }, (_, index) => ({ dia: "2026-10-15T00:00:00Z", subject: `Disciplina ${index + 1}`, tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false }));
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const avatar of [{ data: `data:image/png;base64,${image.toString("base64")}`, format: "PNG" }, null]) {
    const bytes = generateStudentTrimesterBulletinPdf({ ...input, absences, avatar });
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    const doc = await task.promise;
    assert.ok(doc.numPages >= 3);
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
      assert.ok(text.includes("Ana Exemplo"), `page ${index} must identify the student`);
      assert.ok(text.includes("10 A"), `page ${index} must identify the turma`);
      const operators = (await page.getOperatorList()).fnArray;
      const images = operators.filter((operator) => operator === pdfjs.OPS.paintImageXObject || operator === pdfjs.OPS.paintInlineImageXObject);
      assert.equal(images.length, avatar ? 1 : 0, `page ${index} should ${avatar ? "include" : "omit"} the photo`);
    }
    await task.destroy();
  }
});

test("weekly observations are chronological, date-labelled, trimester-scoped and paginate without truncation", async () => {
  const longObservation = `INICIOOBS ${"Acompanhamento e progresso nas actividades. ".repeat(900)} FIMOBS`;
  const weeklyObservations = [
    { weekStart: "2026-11-23T00:00:00Z", weekEnd: "2026-11-27T00:00:00Z", teacherObservation: "TERCEIRA observação." },
    { weekStart: "2026-09-07T00:00:00Z", weekEnd: "2026-09-11T00:00:00Z", teacherObservation: "PRIMEIRA observação." },
    { weekStart: "2026-10-05T00:00:00Z", weekEnd: "2026-10-09T00:00:00Z", teacherObservation: longObservation },
    { weekStart: "2026-10-12T00:00:00Z", weekEnd: "2026-10-16T00:00:00Z", teacherObservation: "  " },
    { weekStart: "2026-12-01T00:00:00Z", weekEnd: "2026-12-05T00:00:00Z", teacherObservation: "FORA do trimestre." },
  ];
  const bytes = generateStudentTrimesterBulletinPdf({ ...input, weeklyObservations });
  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() >= 3);
  const text = await pdfText(bytes);
  for (const phrase of ["Observações semanais do coordenador", "07/09/2026 a 11/09/2026", "PRIMEIRA observação.", "INICIOOBS", "FIMOBS", "TERCEIRA observação.", "continuação"]) assert.ok(text.includes(phrase), phrase);
  assert.ok(text.indexOf("PRIMEIRA observação.") < text.indexOf("INICIOOBS"));
  assert.ok(text.indexOf("FIMOBS") < text.indexOf("TERCEIRA observação."));
  assert.ok(!text.includes("FORA do trimestre."));
});

test("bulletins explicitly show when no weekly observations are recorded", async () => {
  const text = await pdfText(generateStudentTrimesterBulletinPdf({ ...input, weeklyObservations: [] }));
  assert.ok(text.includes("Sem observações semanais registadas no trimestre."));
});

test("council notes are omitted when blank and long notes paginate without loss", async () => {
  for (const councilNote of [undefined, null, "   \n  "]) {
    const text = await pdfText(generateStudentTrimesterBulletinPdf({ ...input, councilNote }));
    assert.ok(!text.includes("Notas do conselho"));
  }
  const councilNote = `INICIONOTA ${"Acompanhamento e progresso nas actividades. ".repeat(1500)} FIMNOTA`;
  const bytes = generateStudentTrimesterBulletinPdf({ ...input, councilNote });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  const doc = await task.promise;
  let text = ""; let notePages = 0;
  for (let index = 1; index <= doc.numPages; index++) {
    const page = await doc.getPage(index);
    const items = (await page.getTextContent()).items.filter((item) => "str" in item);
    const pageText = items.map((item) => item.str).join(" ");
    if (pageText.includes("Notas do conselho")) {
      notePages++;
      assert.ok(pageText.includes("Ana Exemplo") && pageText.includes("10 A"));
      for (const item of items.filter((entry) => entry.str.includes("Acompanhamento"))) assert.ok(item.transform[5] > 46, "note text stays above the footer");
    }
    text += ` ${pageText}`;
  }
  assert.ok(notePages > 1);
  assert.ok(text.includes("INICIONOTA") && text.includes("FIMNOTA") && text.includes("Notas do conselho (continuação)"));
  assert.equal((text.match(/Acompanhamento e progresso nas actividades\./g) ?? []).length, 1500);
  assert.ok(text.indexOf("FIMNOTA") < text.indexOf("A Direcção"));
  await task.destroy();
});

test("the administration signature appears exactly once on the final page", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const cases = [
    { ...input, grades: [], absences: [], weeklyObservations: [] },
    { ...input, teacherName: "Professora Exemplo", teacherPhone: "999999999", weeklyObservations: [{ weekStart: "2026-10-05T00:00:00Z", weekEnd: "2026-10-09T00:00:00Z", teacherObservation: `${"Observação longa. ".repeat(1500)} FIM DA OBSERVAÇÃO` }] },
  ];
  for (const data of cases) {
    const bytes = generateStudentTrimesterBulletinPdf(data);
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
    const doc = await task.promise;
    let occurrences = 0;
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const items = (await page.getTextContent()).items.filter((item) => "str" in item);
      const signatures = items.filter((item) => item.str === "A Direcção");
      occurrences += signatures.length;
      if (signatures.length) {
        assert.equal(index, doc.numPages, "signature must be on the final page");
        assert.ok(signatures[0].transform[5] > 46, "signature must remain above the footer");
      }
    }
    assert.equal(occurrences, 1);
    if (data.teacherName) {
      const text = await pdfText(bytes);
      assert.ok(text.indexOf("FIM DA OBSERVAÇÃO") < text.indexOf("Professora Exemplo"));
      assert.ok(text.indexOf("Professora Exemplo") < text.indexOf("A Direcção"));
    }
    await task.destroy();
  }
});

test("configured stamp is drawn above the signature line on the final page only", () => {
  const operations = [];
  let page = 1;
  class MockPdf {
    constructor() { this.internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 } }; }
    text(...args) { operations.push({ page, op: "text", args }); return this; }
    line(...args) { operations.push({ page, op: "line", args }); return this; }
    addImage(...args) { operations.push({ page, op: "image", args }); return this; }
    addPage() { page++; return this; }
    splitTextToSize(value) { return [value]; }
    output() { return new ArrayBuffer(0); }
    setFillColor() { return this; } setTextColor() { return this; } setFont() { return this; }
    setFontSize() { return this; } setDrawColor() { return this; } setLineWidth() { return this; }
    rect() { return this; } circle() { return this; } roundedRect() { return this; }
  }
  const renderer = load("student-trimester-bulletin", { "@/lib/monthly-grade-color": load("monthly-grade-color"), jspdf: { jsPDF: MockPdf } });
  renderer.generateStudentTrimesterBulletinPdf({ ...input, signatureStamp: { data: "stamp", format: "PNG", width: 400, height: 100 } });
  const image = operations.find((operation) => operation.op === "image" && operation.args[0] === "stamp");
  const label = operations.find((operation) => operation.op === "text" && operation.args[0] === "A Direcção");
  const line = operations.find((operation) => operation.op === "line" && operation.page === label.page && operation.args[0] === 595 / 2 - 120);
  assert.ok(image && line);
  assert.equal(image.page, page);
  assert.equal(label.page, page);
  assert.equal(image.args[4] / image.args[5], 4);
  assert.equal(image.args[4], 240, "stamp should use the larger width");
  assert.ok(image.args[3] > label.args[2] && image.args[3] + image.args[5] < line.args[1]);
});

test("bulletin table headers and rows use the monthly-report palette without cell gridlines", () => {
  const operations = [];
  class MockPdf {
    constructor() { this.internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 } }; }
    setFillColor(...args) { operations.push(["fill", ...args]); return this; }
    setTextColor(...args) { operations.push(["textColor", ...args]); return this; }
    setFont(...args) { operations.push(["font", ...args]); return this; }
    rect(...args) { operations.push(["rect", ...args]); return this; }
    text(...args) { operations.push(["text", ...args]); return this; }
    splitTextToSize(value) { return [value]; }
    output() { return new ArrayBuffer(0); }
    setFontSize() { return this; }
    setDrawColor() { return this; }
    setLineWidth() { return this; }
    line() { return this; }
    circle(...args) { operations.push(["circle", ...args]); return this; }
    roundedRect() { return this; }
    addPage() { return this; }
    addImage() { return this; }
  }
  const renderer = load("student-trimester-bulletin", { "@/lib/monthly-grade-color": load("monthly-grade-color"), jspdf: { jsPDF: MockPdf } });
  renderer.generateStudentTrimesterBulletinPdf(input);
  const labelIndex = operations.findIndex((op) => op[0] === "text" && op[1] === "Disciplina");
  assert.ok(labelIndex > 0);
  assert.ok(operations.slice(labelIndex - 5, labelIndex).some((op) => op[0] === "fill" && op.slice(1).join(",") === "181,132,112"), "header uses monthly terracotta");
  assert.ok(operations.slice(labelIndex - 5, labelIndex).some((op) => op[0] === "textColor" && op.slice(1).join(",") === "255,255,255"), "header text is white");
  const rowFills = operations.filter((op) => op[0] === "fill").map((op) => op.slice(1).join(","));
  assert.ok(rowFills.includes("252,241,235"), "first row uses monthly pale peach");
  assert.ok(rowFills.includes("255,248,244"), "alternating row uses monthly light fill");
  assert.ok(!operations.some((op) => op[0] === "rect" && op.at(-1) === "FD"), "table rows do not draw individual cell borders");
  assert.ok(operations.filter((op) => op[0] === "circle" && op[2] > 842 - 100).length >= 600, "the footer contains a dense halftone pattern");
  assert.ok(operations.some((op) => op[0] === "circle" && op[1] === 12 && op[2] === 105), "the side margins carry the decorative pattern");
});
