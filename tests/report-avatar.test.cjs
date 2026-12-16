/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript helper in Node. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const sharp = require("sharp");

const filename = path.resolve(__dirname, "../src/lib/report-avatar.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { loadCircularAvatarDataUrl } = mod.exports;

test("student photos are cropped to a transparent circular PNG; missing and invalid photos are omitted", async () => {
  const originalFetch = global.fetch;
  try {
    assert.equal(await loadCircularAvatarDataUrl(null), null);
    const source = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#ce6246" } }).png().toBuffer();
    global.fetch = async () => new Response(source);
    const image = await loadCircularAvatarDataUrl("https://example.test/student.png");
    assert.equal(image.format, "PNG");
    const bytes = Buffer.from(image.data.split(",")[1], "base64");
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 128);
    assert.equal(info.height, 128);
    assert.equal(info.channels, 4);
    assert.equal(data[3], 0, "corner is transparent");
    assert.equal(data[(64 * 128 + 64) * 4 + 3], 255, "center is opaque");
    global.fetch = async () => new Response("not found", { status: 404 });
    assert.equal(await loadCircularAvatarDataUrl("https://example.test/missing"), null);
    global.fetch = async () => new Response("not an image");
    assert.equal(await loadCircularAvatarDataUrl("https://example.test/broken"), null);
  } finally {
    global.fetch = originalFetch;
  }
});