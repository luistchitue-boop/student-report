/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/council-grade-format.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const loaded = new Module(filename, module);
loaded._compile(code, filename);
const { formatCouncilGrade } = loaded.exports;

test("formats council grades with two digits before and after the decimal point", () => {
  for (const [value, expected] of [[0, "00.00"], [9, "09.00"], [9.5, "09.50"], [10, "10.00"], [17.25, "17.25"], [20, "20.00"], ["7.5", "07.50"]]) {
    assert.equal(formatCouncilGrade(value), expected);
  }
});

test("preserves missing and invalid drafts without inventing a grade", () => {
  for (const value of [null, undefined, "", "  "]) assert.equal(formatCouncilGrade(value), "");
  for (const value of ["abc", "21", "-1"]) assert.equal(formatCouncilGrade(value), value);
});