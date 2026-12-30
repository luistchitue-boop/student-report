/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/trimestral-statistics-pdf.ts");
const generated = [];
class MockPdf {
  constructor(options) {
    this.options = options;
    this.images = [];
    this.textItems = [];
    this.circles = 0;
    this.pages = 1;
    const dimensions = { a4: [297, 210], a3: [420, 297], a2: [594, 420] }[options.format];
    this.internal = { pageSize: { getWidth: () => dimensions[0], getHeight: () => dimensions[1] } };
    generated.push(this);
  }
  addPage() { this.pages++; }
  addImage(...args) { this.images.push(args); }
  splitTextToSize(value) { return [value]; }
  text(value) { this.textItems.push(value); }
  circle() { this.circles++; }
  setFillColor() {}
  setDrawColor() {}
  setLineWidth() {}
  roundedRect() {}
  rect() {}
  setTextColor() {}
  setFont() {}
  setFontSize() {}
  line() {}
}

const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod.require = (id) => id === "jspdf" ? { jsPDF: MockPdf } : id === "qrcode" ? { __esModule: true, default: { toDataURL: async () => "data:image/png;base64,qr" } } : require(id);
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { generateTrimestralStatisticsPdf } = mod.exports;

const stats = {
  schoolName: "Escola de Teste", logoDataUrl: "data:image/png;base64,logo", qrTarget: "https://escola.example",
  turmaName: "11.ª A", academicYear: "2026/2027", trimester: "II", classe: 11, gradeScale: 20,
  activeStudentCount: 20, assessedStudentCount: 18, assessedMarkCount: 36, classAverage: 12.5,
  positiveCount: 24, negativeCount: 12,
  leastPerformingSubject: { subject: "Física", average: 8.5, positiveCount: 2, negativeCount: 8, assessedCount: 10, passRate: 20 },
  subjects: [{ subject: "Matemática", average: 13.2, positiveCount: 12, negativeCount: 3, assessedCount: 15, passRate: 80 }],
  topStudents: [{ id: "ana", name: "Ana Silva", average: 17.25, assessedCount: 5 }],
};

test("statistics PDF supports A4, A3, A2, logo and website QR with orange dotted report styling", async () => {
  for (const paperSize of ["a4", "a3", "a2"]) {
    const before = generated.length;
    const pdf = await generateTrimestralStatisticsPdf({ ...stats, paperSize });
    const doc = generated[before];
    assert.equal(doc.options.format, paperSize);
    assert.equal(doc.options.orientation, "landscape");
    assert.equal(pdf, doc);
    assert.ok(doc.images.some((image) => image[0] === stats.logoDataUrl));
    assert.ok(doc.images.some((image) => image[0] === "data:image/png;base64,qr"));
    assert.ok(doc.circles > 0);
    assert.ok(doc.textItems.flat().includes("ESTATÍSTICAS TRIMESTRAIS"));
    assert.ok(doc.textItems.flat().includes("Positivas e negativas por disciplina"));
    assert.ok(doc.textItems.flat().includes("MT ≥ 10 · MT < 10 · 33.3% negativas"));
    assert.ok(doc.textItems.flat().includes("Top 5 alunos"));
  }
});

test("PDF export omits the QR image when no website is configured", async () => {
  const before = generated.length;
  await generateTrimestralStatisticsPdf({ ...stats, qrTarget: null, logoDataUrl: null, paperSize: "a4" });
  const doc = generated[before];
  assert.equal(doc.images.length, 0);
});

test("statistics PDF displays a pass cutoff matching a 0–10 turma scale", async () => {
  const before = generated.length;
  await generateTrimestralStatisticsPdf({ ...stats, gradeScale: 10, paperSize: "a4" });
  const doc = generated[before];
  assert.ok(doc.textItems.flat().includes("MT ≥ 5 · MT < 5 · 33.3% negativas"));
});

test("statistics dashboard offers A4/A3/A2 and triggers the branded PDF generator", () => {
  const client = fs.readFileSync(path.resolve(__dirname, "../src/app/estatisticas/trimestre-client.tsx"), "utf8");
  assert.match(client, /SelectItem value="a4">A4/);
  assert.match(client, /SelectItem value="a3">A3/);
  assert.match(client, /SelectItem value="a2">A2/);
  assert.match(client, /generateTrimestralStatisticsPdf/);
  assert.match(client, /Exportar PDF/);
});
