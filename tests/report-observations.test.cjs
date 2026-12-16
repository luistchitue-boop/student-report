/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript helper for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/report-observations.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, filename);
const { observationPeriodBounds, latestRecordedBehavior, lastTrimesterMonthBehavior } = mod.exports;

test("monthly bounds include both boundary days and exclude the following month", () => {
  const { gte, lt } = observationPeriodBounds(new Date(2026, 8, 1, 12), new Date(2026, 8, 30, 12));
  assert.equal(gte.toISOString(), "2026-09-01T00:00:00.000Z");
  assert.equal(lt.toISOString(), "2026-10-01T00:00:00.000Z");

  const within = (value) => new Date(value) >= gte && new Date(value) < lt;
  for (const value of ["2026-09-01T00:00:00.000Z", "2026-09-01T12:00:00.000Z", "2026-09-30T00:00:00.000Z", "2026-09-30T12:00:00.000Z", "2026-09-30T23:59:59.999Z"]) {
    assert.equal(within(value), true, value);
  }
  for (const value of ["2026-08-31T23:59:59.999Z", "2026-10-01T00:00:00.000Z", "2026-10-01T12:00:00.000Z"]) {
    assert.equal(within(value), false, value);
  }
});

test("bounds use local calendar components across time zones, leap day and year rollover", () => {
  const originalTz = process.env.TZ;
  try {
    for (const timezone of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = timezone;
      for (const [start, end, expectedStart, expectedEnd] of [
        [new Date(2024, 1, 1, 0), new Date(2024, 1, 29, 23), "2024-02-01T00:00:00.000Z", "2024-03-01T00:00:00.000Z"],
        [new Date(2023, 1, 1, 12), new Date(2023, 1, 28, 12), "2023-02-01T00:00:00.000Z", "2023-03-01T00:00:00.000Z"],
        [new Date(2026, 11, 1, 12), new Date(2026, 11, 31, 12), "2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
      ]) {
        const startTime = start.getTime();
        const endTime = end.getTime();
        const { gte, lt } = observationPeriodBounds(start, end);
        assert.equal(gte.toISOString(), expectedStart, timezone);
        assert.equal(lt.toISOString(), expectedEnd, timezone);
        assert.equal(start.getTime(), startTime, "start date must not be mutated");
        assert.equal(end.getTime(), endTime, "end date must not be mutated");
      }
      const leapBounds = observationPeriodBounds(new Date(2024, 1, 1, 12), new Date(2024, 1, 29, 12));
      for (const value of ["2024-02-29T00:00:00.000Z", "2024-02-29T12:00:00.000Z"]) {
        const date = new Date(value);
        assert.ok(date >= leapBounds.gte && date < leapBounds.lt, `${timezone}: ${value}`);
      }
    }
  } finally {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  }
});

test("latest recorded behavior is selected chronologically and trimmed without mutation", () => {
  const observations = Object.freeze([
    Object.freeze({ weekStart: new Date("2026-09-21T00:00:00Z"), behavior: "  Bom  " }),
    Object.freeze({ weekStart: new Date("2026-09-07T00:00:00Z"), behavior: "Anterior" }),
    Object.freeze({ weekStart: new Date("2026-09-28T00:00:00Z"), behavior: null }),
    Object.freeze({ weekStart: new Date("2026-09-14T00:00:00Z"), behavior: "Intermédio" }),
    Object.freeze({ weekStart: new Date("2026-09-25T00:00:00Z"), behavior: "  \t " }),
  ]);
  const before = structuredClone(observations);
  assert.equal(latestRecordedBehavior(observations), "Bom");
  assert.deepEqual(observations, before);
});

test("empty, absent, null and whitespace-only behaviors yield null", () => {
  assert.equal(latestRecordedBehavior([]), null);
  assert.equal(latestRecordedBehavior([
    { weekStart: new Date("2026-09-01T00:00:00Z"), behavior: null },
    { weekStart: new Date("2026-09-08T00:00:00Z") },
    { weekStart: new Date("2026-09-15T00:00:00Z"), behavior: " \n\t " },
    { weekStart: new Date("2026-09-22T00:00:00Z"), behavior: "" },
  ]), null);
});

test("trimester behavior uses only the last month, with UTC boundaries in every timezone", () => {
  const originalTz = process.env.TZ;
  try {
    for (const timezone of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = timezone;
      for (const [month, end] of [["2025-11", "2025-12-01"], ["2026-03", "2026-04-01"], ["2026-06", "2026-07-01"]]) {
        const endExclusive = new Date(`${end}T00:00:00Z`);
        const first = new Date(`${month}-01T00:00:00Z`);
        const observations = [
          { weekStart: new Date(first.getTime() - 1), behavior: "Earlier month" },
          { weekStart: first, behavior: "First day" },
          { weekStart: new Date(`${month}-20T00:00:00Z`), behavior: "  Last recorded  " },
          { weekStart: new Date(endExclusive.getTime() - 1), behavior: "  " },
          { weekStart: endExclusive, behavior: "Next month" },
        ];
        assert.equal(lastTrimesterMonthBehavior(observations, endExclusive), "Last recorded", `${timezone}: ${month}`);
        assert.equal(lastTrimesterMonthBehavior([observations[0], observations[3], observations[4]], endExclusive), null);
      }
    }
  } finally {
    if (originalTz === undefined) delete process.env.TZ; else process.env.TZ = originalTz;
  }
});