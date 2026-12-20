/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/council-minutes.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = Module._nodeModulePaths(path.dirname(filename));
loaded._compile(code, filename);
const { classifyCouncilMinutesStudents, lowestCouncilSubjectAverages } = loaded.exports;

const subject = (disciplina, mt1, mt2 = mt1, mt3 = mt1) => ({ disciplina, mt1, mt2, mt3 });
const student = (id, name, subjects, active = true) => ({ id, name, active, subjects });

test("only two or more strictly negative grades qualify, preserving student and subject order", () => {
  const students = [
    student("1", "Ana", [subject("A", 9.99), subject("B", 10), subject("C", 0), subject("D", 9)]),
    student("2", "Beto", [subject("A", 9.99), subject("B", 10)]),
    student("3", "Carla", [subject("B", 8), subject("A", 7)]),
    student("4", "Inactiva", [subject("A", 0), subject("B", 0)], false),
  ];
  const before = structuredClone(students);
  assert.deepEqual(classifyCouncilMinutesStudents(students, 20, "I"), {
    strugglingStudents: [
      { name: "Ana", subjects: [{ name: "A", mt: 9.99 }, { name: "C", mt: 0 }, { name: "D", mt: 9 }] },
      { name: "Carla", subjects: [{ name: "B", mt: 8 }, { name: "A", mt: 7 }] },
    ],
    exceptionalStudents: [],
  });
  assert.deepEqual(students, before);
});

test("exceptional requires all subjects above 14, finite, present and nonempty", () => {
  const students = [
    student("1", "Primeira", [subject("B", 14.01), subject("A", 20)]),
    student("2", "Limite", [subject("A", 14), subject("B", 19)]),
    student("3", "Em falta", [subject("A", 19), subject("B", null)]),
    student("4", "Ausente", [subject("A", 19), { disciplina: "B" }]),
    student("5", "Não finita", [subject("A", 19), subject("B", Infinity)]),
    student("6", "Sem disciplinas", []),
    student("7", "Inactiva", [subject("A", 19)], false),
    student("8", "Última", [subject("C", 15)]),
  ];
  assert.deepEqual(classifyCouncilMinutesStudents(students, 20, "I"), {
    strugglingStudents: [],
    exceptionalStudents: [
      { name: "Primeira", subjects: [{ name: "B", mt: 14.01 }, { name: "A", mt: 20 }] },
      { name: "Última", subjects: [{ name: "C", mt: 15 }] },
    ],
  });
});

test("missing and non-finite MTs are not negatives but do not prevent known negatives from qualifying", () => {
  const students = [
    student("1", "Duas", [subject("A", 8), subject("B", null), subject("C", 9), subject("D", NaN), subject("E", -Infinity), { disciplina: "F" }]),
    student("2", "Uma", [subject("A", 8), subject("B", null), subject("C", NaN), subject("D", -Infinity)]),
  ];
  assert.deepEqual(classifyCouncilMinutesStudents(students, 20, "I"), {
    strugglingStudents: [{ name: "Duas", subjects: [{ name: "A", mt: 8 }, { name: "C", mt: 9 }] }],
    exceptionalStudents: [],
  });
});

test("selects only the requested trimester", () => {
  const students = [student("1", "Ana", [subject("A", 9, 15, 10), subject("B", 8, 16, 9.99)])];
  assert.deepEqual(classifyCouncilMinutesStudents(students, 20, "I"), {
    strugglingStudents: [{ name: "Ana", subjects: [{ name: "A", mt: 9 }, { name: "B", mt: 8 }] }],
    exceptionalStudents: [],
  });
  assert.deepEqual(classifyCouncilMinutesStudents(students, 20, "II"), {
    strugglingStudents: [],
    exceptionalStudents: [{ name: "Ana", subjects: [{ name: "A", mt: 15 }, { name: "B", mt: 16 }] }],
  });
  assert.deepEqual(classifyCouncilMinutesStudents(students, 20, "III"), {
    strugglingStudents: [],
    exceptionalStudents: [],
  });
});

test("uses half of other scales and disables exceptional classification", () => {
  const students = [
    student("1", "Duas", [subject("A", 2.49), subject("B", 2.5), subject("C", 0)]),
    student("2", "Alta", [subject("A", 19), subject("B", 20)]),
  ];
  assert.deepEqual(classifyCouncilMinutesStudents(students, 5, "I"), {
    strugglingStudents: [{ name: "Duas", subjects: [{ name: "A", mt: 2.49 }, { name: "C", mt: 0 }] }],
    exceptionalStudents: [],
  });
  assert.deepEqual(classifyCouncilMinutesStudents([], 20, "I"), { strugglingStudents: [], exceptionalStudents: [] });
});

test("ranks the three lowest unrounded class MT averages using active students and the selected trimester", () => {
  const students = [
    student("1", "Ana", [subject("A", 1, 8, 20), subject("B", 1, 10, 0), subject("C", 1, 0, 0), subject("D", 1, 6, 0), subject("Sem notas", 1, null, 0)]),
    student("2", "Beto", [subject("A", 1, 12, 0), subject("B", 1, 10, 0), subject("C", 1, null, 0), subject("D", 1, 14.01, 0), subject("Sem notas", 1, NaN, 0)]),
    student("3", "Inactivo", [subject("A", 1, 0, 0), subject("C", 1, 20, 0)], false),
  ];
  const before = structuredClone(students);
  assert.deepEqual(lowestCouncilSubjectAverages(students, "II"), [
    { name: "C", average: 0, studentCount: 1 },
    { name: "A", average: 10, studentCount: 2 },
    { name: "B", average: 10, studentCount: 2 },
  ]);
  assert.deepEqual(students, before);
  assert.deepEqual(lowestCouncilSubjectAverages([], "I"), []);
});

test("excludes missing values, counts zero, and ranks by precision before display rounding", () => {
  const students = [student("1", "Ana", [subject("Z", 9.991), subject("A", 9.994), subject("B", null), subject("C", 0), subject("C", 20)])];
  assert.deepEqual(lowestCouncilSubjectAverages(students, "I"), [
    { name: "C", average: 0, studentCount: 1 },
    { name: "Z", average: 9.991, studentCount: 1 },
    { name: "A", average: 9.994, studentCount: 1 },
  ]);
  assert.deepEqual(lowestCouncilSubjectAverages([student("2", "Beto", [subject("A", null), subject("B", Infinity)])], "I"), []);
});