/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript helper in Node. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const sharp = require("sharp");

const filename = path.resolve(__dirname, "../src/lib/pauta-signature-stamp.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const { loadPautaSignatureStamp } = mod.exports;

test("stamp loader accepts only the expected school and turma and rejects broken images", async () => {
  const originalFetch = global.fetch;
  const image = await sharp({ create: { width: 120, height: 60, channels: 4, background: "#c4343466" } }).png().toBuffer();
  let fetches = 0;
  try {
    global.fetch = async (_url, options) => { fetches++; assert.equal(options.redirect, "error"); return new Response(image); };
    assert.equal(await loadPautaSignatureStamp(null, "school", "turma"), null);
    const url = "https://abc.public.blob.vercel-storage.com/schools/school/turmas/turma/pautas/stamp-123.png";
    const result = await loadPautaSignatureStamp(url, "school", "turma");
    assert.equal(result.width, 120);
    assert.equal(result.height, 60);
    assert.match(result.data, /^data:image\/png;base64,/);
    for (const invalid of ["http://abc.public.blob.vercel-storage.com/schools/school/turmas/turma/pautas/stamp-123.png", "https://evil.test/schools/school/turmas/turma/pautas/stamp-123.png", "https://abc.public.blob.vercel-storage.com/schools/other/turmas/turma/pautas/stamp-123.png", "https://abc.public.blob.vercel-storage.com/schools/school/turmas/turma/pautas/stamp-123/other"]) {
      await assert.rejects(loadPautaSignatureStamp(invalid, "school", "turma"), /Não foi possível carregar/);
    }
    assert.equal(fetches, 1);
    global.fetch = async () => new Response("broken image");
    await assert.rejects(loadPautaSignatureStamp(url, "school", "turma"), /Não foi possível carregar/);
    global.fetch = async () => new Response("not found", { status: 404 });
    await assert.rejects(loadPautaSignatureStamp(url, "school", "turma"), /Não foi possível carregar/);
  } finally { global.fetch = originalFetch; }
});