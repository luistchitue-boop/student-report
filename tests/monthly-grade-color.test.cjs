/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/monthly-grade-color.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const loaded = new Module(filename, module);
loaded._compile(code, filename);
const { monthlyGradeColor, monthlyGradeCssColor } = loaded.exports;

test("monthly report colors use scale-aware passing and high-grade thresholds", () => {
  for (const [scale, pass, high] of [[20, 10, 14], [10, 5, 7]]) {
    assert.deepEqual(monthlyGradeColor(pass - 0.01, scale), [194, 74, 67]);
    assert.deepEqual(monthlyGradeColor(pass, scale), [215, 139, 48]);
    assert.deepEqual(monthlyGradeColor(high - 0.01, scale), [215, 139, 48]);
    assert.deepEqual(monthlyGradeColor(high, scale), [57, 117, 93]);
    assert.equal(monthlyGradeCssColor(0, scale), "rgb(194, 74, 67)");
    assert.equal(monthlyGradeCssColor(String(high), scale), "rgb(57, 117, 93)");
  }
});

test("empty and invalid input drafts remain uncolored", () => {
  for (const value of [null, undefined, "", "  ", "abc", -1, 21, NaN]) assert.equal(monthlyGradeCssColor(value, 20), undefined);
  assert.equal(monthlyGradeCssColor(5, 0), undefined);
});