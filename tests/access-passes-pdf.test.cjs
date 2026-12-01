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

const original = Module.prototype.require;
let generateAccessPassesPdf;
try {
  Module.prototype.require = function (id) {
    if (id === "@/lib/student-id-cards-pdf") return { loadCardSchoolBranding: async () => ({ logo: null, qrCode: null }) };
    return original.call(this, id);
  };
  ({ generateAccessPassesPdf } = load("src/lib/access-passes-pdf.ts"));
} finally { Module.prototype.require = original; }

test("portrait passes paginate and show the selected category", async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const [type, label] of [["CONVIDADO", "CONVIDADO(A)"], ["ENCARREGADO", "ENCARREGADO(A)"]]) {
    for (const quantity of [1, 4, 5]) {
      const bytes = await generateAccessPassesPdf({ id: "school", name: "Escola Exemplo", logoUrl: null, address: null, website: null }, type, quantity);
      assert.equal((await PDFDocument.load(bytes)).getPageCount(), Math.ceil(quantity / 4));
      const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
      const pdf = await task.promise;
      const page = await pdf.getPage(1);
      const text = (await page.getTextContent()).items.filter((item) => "str" in item).map((item) => item.str).join(" ");
      assert.ok(text.includes(label));
      assert.ok(!text.includes("NOME"));
      assert.ok(!text.includes("CREDENCIAIS DE ACESSO"));
      assert.ok(!text.includes("Imprima em tamanho real"));
      assert.equal(text.split(label).length - 1, Math.min(quantity, 4));
      await task.destroy();
    }
  }
});