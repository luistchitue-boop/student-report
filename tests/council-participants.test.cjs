/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript module for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/council-participants.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { parseCouncilParticipants, serializeCouncilParticipants } = mod.exports;

test("round-trips separate professor and direction groups and trims blank entries", () => {
  const saved = serializeCouncilParticipants({ professores: [" Ana ", "", "Beto"], direccao: [" Carla "] });
  assert.deepEqual(parseCouncilParticipants(saved), { professores: ["Ana", "Beto"], direccao: ["Carla"] });
});

test("reads legacy participant lists as professors", () => {
  assert.deepEqual(parseCouncilParticipants("Ana\nBeto; Carla"), { professores: ["Ana", "Beto", "Carla"], direccao: [] });
  assert.deepEqual(parseCouncilParticipants(""), { professores: [], direccao: [] });
});
