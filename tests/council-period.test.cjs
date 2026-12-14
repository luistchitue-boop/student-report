/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/council-period.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const loaded = new Module(filename, module);
loaded._compile(code, filename);
const { councilPeriodTrimester } = loaded.exports;

test("council grades use the entire selected trimester and final councils use III", () => {
  for (const trimester of ["I", "II", "III"]) assert.equal(councilPeriodTrimester(`TRIMESTRAL-${trimester}`), trimester);
  assert.equal(councilPeriodTrimester("FINAL-ANTES_EXAMES"), "III");
  assert.equal(councilPeriodTrimester("TRIMESTRAL-IV"), "III");
});