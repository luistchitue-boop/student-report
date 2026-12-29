/* eslint-disable @typescript-eslint/no-require-imports -- Use Node's test runner for stylesheet contract checks. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
const chart = fs.readFileSync(path.resolve(__dirname, "../src/components/ui/chart.tsx"), "utf8");

test("light mode has a distinct saturated five-color chart palette", () => {
  const lightPalette = css.match(/:root:not\(\.dark\)\s*\{([^}]+)\}/)?.[1] ?? "";
  for (const token of ["--chart-1:", "--chart-2:", "--chart-3:", "--chart-4:", "--chart-5:"]) assert.ok(lightPalette.includes(token), `${token} is defined for light mode`);
  assert.match(lightPalette, /oklch\(0\.58 0\.19 255\)/);
  assert.match(lightPalette, /oklch\(0\.59 0\.2 28\)/);
});

test("shared chart containers and student progress charts use color and rounded surfaces", () => {
  assert.match(chart, /rounded-2xl border border-chart-3\/20 bg-gradient-to-br from-chart-3\/10 via-card to-chart-1\/10/);
  assert.match(css, /\.student-bar-row:nth-child\(5n \+ 1\).*linear-gradient/s);
  assert.match(css, /\.student-column:nth-child\(5n \+ 4\).*linear-gradient/s);
  assert.match(css, /\.student-chart-panel \{ border-color:#ead6c8; background:linear-gradient/);
});
