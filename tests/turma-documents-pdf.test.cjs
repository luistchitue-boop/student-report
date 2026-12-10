/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const { PDFDocument } = require("pdf-lib");

function load(file) {
  const filename = path.resolve(__dirname, "..", file);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  return mod.exports;
}

const email = load("src/lib/school-report-email.ts");
const documents = load("src/lib/turma-documents.ts");
const originalRequire = Module.prototype.require;
let generateTurmaDocumentPdf;
try {
  Module.prototype.require = function (id) {
    if (id === "@/lib/school-report-email") return email;
    if (id === "@/lib/turma-documents") return documents;
    return originalRequire.call(this, id);
  };
  ({ generateTurmaDocumentPdf } = load("src/lib/turma-documents-pdf.ts"));
} finally {
  Module.prototype.require = originalRequire;
}

const school = { id: "sample", name: "Escola de Exemplo", logoUrl: null, website: null };
const makeTurma = (count) => ({ name: "6A", educationType: "ENSINO_GERAL", isExamClass: true, students: Array.from({ length: count }, (_, index) => ({ name: `Aluno ${index + 1}`, active: true })) });

test("exam attendance includes one occurrence page after all roster pages", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const count of [0, 33, 34, 65]) {
    const bytes = await generateTurmaDocumentPdf(school, makeTurma(count), "presenca-provas", new Date("2026-12-01T12:00:00Z"));
    const expectedRosterPages = Math.max(1, Math.ceil(count / 33));
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), expectedRosterPages + 1);
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
    const pdf = await task.promise;
    const page = await pdf.getPage(expectedRosterPages + 1);
    const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
    for (const expected of ["REGISTO DE OCORRÊNCIAS", "1.ª Chamada", "2.ª Chamada", "N.º de alunos presentes", "N.º de alunos ausentes", "Descrição detalhada", "Vigilância assumida", "falta justificada", `Página ${expectedRosterPages + 1} / ${expectedRosterPages + 1}`]) assert.ok(text.includes(expected), `Missing ${expected}`);
    await task.destroy();
  }
});

test("other turma documents paginate after 33 roster entries", async () => {
  for (const type of ["lista-alunos", "folha-presenca"]) {
    const bytes = await generateTurmaDocumentPdf(school, makeTurma(34), type);
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
  }
});

test("documents retain inactive students in roster order and label them", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const turma = {
    ...makeTurma(3),
    students: [
      { name: "Ana Primeiro", active: true },
      { name: "Bruno Inactivo", active: false },
      { name: "Carla Terceira", active: true },
    ],
  };
  const bytes = await generateTurmaDocumentPdf(school, turma, "lista-alunos");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
  const pdf = await task.promise;
  const page = await pdf.getPage(1);
  const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
  assert.ok(text.indexOf("Ana Primeiro") < text.indexOf("Bruno Inactivo"));
  assert.ok(text.includes("Bruno Inactivo (Inactivo)"));
  assert.ok(text.indexOf("Bruno Inactivo") < text.indexOf("Carla Terceira"));
  await task.destroy();
});

test("school map templates are generated with dynamic turma data and expected fields", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const templates = [
    ["presenca-entrega-provas", ["Assinatura", "Levou as provas", "Observações"]],
    ["presenca-informacoes-gerais", ["Assinatura", "Observações"]],
    ["presenca-visita-estudo", ["Objecto", "Visita de estudo", "Assinatura"]],
    ["objectos-confiscados", ["1.ª vez", "2.ª vez", "3.ª vez", "Assinatura EdE"]],
    ["avaliacoes-faltas", ["AULAS", "RT", "PA", "TP", "OE", "F"]],
    ["faltas-mensal", ["Mês", "F", "J", "N"]],
    ["faltas-totais", ["Disciplina", "1.º TRI", "2.º TRI", "3.º TRI", "TOTAL"]],
    ["registo-ocorrencias", ["REGISTO DE OCORRÊNCIAS", "1.ª Chamada", "2.ª Chamada", "Vigilância assumida"]],
  ];

  for (const [type, expectedText] of templates) {
    const bytes = await generateTurmaDocumentPdf(school, { ...makeTurma(34), name: "7.ª Turma D" }, type);
    const document = await PDFDocument.load(bytes);
    assert.equal(document.getPageCount(), type === "registo-ocorrencias" ? 1 : 2, `${type} page count`);
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
    if (type !== "registo-ocorrencias") {
      assert.ok(text.includes("Classe: 7.ª"), `${type} should use the current class`);
      assert.ok(text.includes("Turma: D"), `${type} should use the current turma`);
      assert.ok(!text.includes("Adail") && !text.includes("4ª"), `${type} should not include template placeholder data`);
    }
    for (const expected of expectedText) assert.ok(text.toLocaleUpperCase().includes(expected.toLocaleUpperCase()), `${type} missing ${expected}`);
    await task.destroy();
  }
});