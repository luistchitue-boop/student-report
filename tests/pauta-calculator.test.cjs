/* eslint-disable @typescript-eslint/no-require-imports -- Load TypeScript modules for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "..", "src/lib/pauta-calculator.ts");
const mod = new Module(filename, module);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));
mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const pauta = mod.exports;

test("MAC and intermediate trimester grades retain two decimals", () => {
  assert.equal(pauta.calcularMAC([8, 9, 10]), 9);
  assert.equal(pauta.calcularMT(9.49, 9.5), 9.5);
  assert.equal(pauta.calcularMT3({ classe: 12, temExameFinal: true, mac1: 10.01, npt1: 11.02, mac2: 12.01, npt2: 13.02, mac3: 15.01, npt3: null }), 12.68);
  assert.equal(pauta.calcularMT3({ classe: 11, temExameFinal: false, mac1: 10, npt1: 10, mac2: 10, npt2: 10, mac3: 9, npt3: 12 }), 10.5);
});

test("general education combines AC1 and AC2 into MAC and calculates MT3 with NPT3", () => {
  assert.equal(pauta.calcularMACComAC2(12, 18), 15);
  assert.equal(pauta.calcularMACComAC2(12, null), null);
  const result = pauta.calcularPautaDisciplina({
    disciplina: "Matemática",
    matriz: { disciplina: "Matemática", componente: "CIENTIFICA", isNuclear: false, temExameFinal: true, tipoExame: "ESCRITO", pesoExameEscrito: 0.4, pesoExamePratico: 0.6 },
    classe: 12,
    usarNPT3: true,
    avaliacoes: { mac1: 12, npt1: 14, mac2: 14, npt2: 16, mac3: 16, npt3: 18 },
  });
  assert.equal(result.mt3, 17);
  assert.equal(result.admitidoExame, true);
});

test("technical grade-12 exam subjects retain the no-NPT3 admission-closing formula", () => {
  assert.equal(pauta.calcularMT3({ classe: 12, temExameFinal: true, mac1: 10, npt1: 12, mac2: 14, npt2: 16, mac3: 18, npt3: null }), 14.67);
});

test("technical trimester MT averages MAC, NPP and NPT and requires all three", () => {
  assert.equal(pauta.calcularMTTecnico(12, 15, 18), 15);
  assert.equal(pauta.calcularMTTecnico(10, 10, 11), 10.33);
  assert.equal(pauta.calcularMTTecnico(0, 0, 0), 0);
  assert.equal(pauta.calcularMTTecnico(12, null, 18), null);
  assert.equal(pauta.calcularMTTecnico(12, 15, null), null);
  assert.equal(pauta.calcularMTTecnico(12, 21, 18), null);
});

test("technical discipline results use each trimester's own NPP and propagate to MFD", () => {
  const result = pauta.calcularPautaDisciplina({
    disciplina: "Matemática",
    matriz: { disciplina: "Matemática", componente: "CIENTIFICA", isNuclear: false, temExameFinal: false, tipoExame: "NENHUM", pesoExameEscrito: 0.4, pesoExamePratico: 0.6 },
    classe: 10,
    educationType: "ENSINO_TECNICO",
    avaliacoes: { mac1: 12, npp1: 9, npt1: 15, mac2: 12, npp2: 15, npt2: 18, mac3: 12, npp3: 18, npt3: 18 },
  });
  assert.deepEqual([result.mt1, result.mt2, result.mt3, result.mfd], [12, 15, 16, 14]);
});

test("technical grade-12 exam closure uses the corrected first and second trimester MTs", () => {
  const result = pauta.calcularMT3({ classe: 12, educationType: "ENSINO_TECNICO", temExameFinal: true, mac1: 12, npp1: 9, npt1: 15, mac2: 12, npp2: 15, npt2: 18, mac3: 18, npp3: 10, npt3: null });
  assert.equal(result, 15);
  assert.equal(pauta.calcularMT3({ classe: 12, educationType: "ENSINO_TECNICO", temExameFinal: true, mac1: 12, npp1: null, npt1: 15, mac2: 12, npp2: 15, npt2: 18, mac3: 18, npt3: null }), null);
});

test("pauta MAC uses the latest cumulative monthly AC1 through each trimester report month", () => {
  const grades = [
    { term: "Semanal:2026-09-07:2026-09-11", value: 10, assessmentType: null },
    { term: "Semanal:2026-10-05:2026-10-09", value: 12, assessmentType: null },
    { term: "Semanal:2026-11-02:2026-11-06", value: 14, assessmentType: null },
    { term: "Semanal:2026-12-07:2026-12-11", value: 20, assessmentType: null },
    { term: "Semanal:2027-01-04:2027-01-08", value: 16, assessmentType: null },
    { term: "Semanal:2027-03-01:2027-03-05", value: 18, assessmentType: null },
    { term: "Trimestral:II", value: 19, assessmentType: "NPT" },
  ];
  assert.equal(pauta.getTrimesterMonthlyReportCutoff("2026/2027", "I"), "2026-11-30");
  assert.equal(pauta.calcularMACMaisRecenteAC1(grades, "2026/2027", "I"), 12);
  assert.equal(pauta.getTrimesterMonthlyReportCutoff("2026/2027", "II"), "2027-03-31");
  assert.equal(pauta.calcularMACMaisRecenteAC1(grades, "2026/2027", "II"), 15);
  assert.equal(pauta.getTrimesterMonthlyReportCutoff("2026/2027", "III"), "2027-06-30");
  assert.equal(pauta.calcularMACMaisRecenteAC1(grades, "2026/2027", "III"), 15);
});

test("monthly AC1 chart averages only fully contained weekly grades and preserves missing months and zero", () => {
  const grades = [
    { term: "Semanal:2026-09-07:2026-09-11", value: 10, assessmentType: null },
    { term: "Semanal:2026-09-14:2026-09-18", value: 14, assessmentType: null },
    { term: "Semanal:2026-09-28:2026-10-02", value: 20, assessmentType: null },
    { term: "Semanal:2026-10-05:2026-10-09", value: 0, assessmentType: null },
    { term: "Semanal:2026-11-02:2026-11-06", value: 18, assessmentType: "NPT" },
    { term: "Semanal:2026-12-07:2026-12-11", value: 19, assessmentType: null },
  ];
  assert.deepEqual(pauta.calcularMediasMensaisAC1(grades, new Date("2026-09-01T00:00:00Z")), [12, 0, null]);
  assert.deepEqual(pauta.calcularMediasMensaisAC1([{ term: "Semanal:2027-01-04:2027-01-08", value: 7.55, assessmentType: null }], new Date("2027-01-01T00:00:00Z")), [7.55, null, null]);
});

test("final discipline grade rounds 9.49 down and 9.50 up", () => {
  const base = { classe: 11, temExameFinal: false, mt1: 9.49, mt2: 9.49, mt3: 9.49 };
  assert.equal(pauta.calcularMFD(base).mfd, 9);
  assert.equal(pauta.calcularMFD({ ...base, mt1: 9.5, mt2: 9.5, mt3: 9.5 }).mfd, 10);
});

test("12th-class student below MT3 admission threshold cannot take exam", () => {
  const result = pauta.calcularMFD({ classe: 12, temExameFinal: true, mt1: 10, mt2: 10, mt3: 6.99, exame: { tipo: "ESCRITO", nota: 20 } });
  assert.equal(result.admitidoExame, false);
  assert.equal(result.examePendente, false);
  assert.equal(result.mfd, 7);
});

test("combined examinations use configured 40/60 written and practical weights", () => {
  assert.equal(pauta.calcularNotaExame({ tipo: "COMBINADO", notaEscrita: 10, notaPratica: 20, pesoEscrito: 0.4, pesoPratico: 0.6 }), 16);
  const result = pauta.calcularMFD({ classe: 12, temExameFinal: true, mt1: 10, mt2: 12, mt3: 14, exame: { tipo: "COMBINADO", notaEscrita: 10, notaPratica: 20, pesoEscrito: 0.4, pesoPratico: 0.6 } });
  assert.equal(result.mfd, 15);
});

test("two non-nuclear negatives permit transition in 10th class", () => {
  assert.equal(pauta.avaliarTransicao({ classe: 10 }, [
    { mfd: 9, isNuclear: false }, { mfd: 8, isNuclear: false }, { mfd: 12, isNuclear: true },
  ]), "TRANSITA");
});

test("two nuclear negatives block transition in 10th class", () => {
  assert.equal(pauta.avaliarTransicao({ classe: 10 }, [
    { mfd: 9, isNuclear: true }, { mfd: 8, isNuclear: true },
  ]), "NAO_TRANSITA");
});

test("12th class allows resource exam for up to two ordinary failures", () => {
  assert.equal(pauta.avaliarTransicao({ classe: 12 }, [{ mfd: 9 }, { mfd: 8 }, { mfd: 10 }], "APOS_EXAMES_ORDINARIOS"), "RECURSO");
  assert.equal(pauta.avaliarTransicao({ classe: 12 }, [{ mfd: 9 }, { mfd: 8 }, { mfd: 7 }], "APOS_EXAMES_RECURSO"), "NAO_TRANSITA");
});

test("12th-class admission phase reports exam eligibility before exam grades exist", () => {
  assert.equal(pauta.avaliarTransicao({ classe: 12 }, [
    { mfd: null, mt3: 7, temExameFinal: true },
    { mfd: 12, mt3: 11, temExameFinal: false },
  ], "ANTES_EXAMES"), "ADMITIDO_EXAME");
});

test("13th-class final course classification applies configurable weights and rounds", () => {
  assert.equal(pauta.calcularCFC({ mediaGlobal10a12: 10, nec: 12, npap: 15 }), 12);
  assert.equal(pauta.calcularCFC({ mediaGlobal10a12: 9.49, nec: 9.49, npap: 9.49 }), 9);
  assert.equal(pauta.calcularCFC({ mediaGlobal10a12: 9.5, nec: 9.5, npap: 9.5 }), 10);
});

test("excessive unjustified absences fail the student", () => {
  assert.equal(pauta.avaliarTransicao({ classe: 11, faltasInjustificadas: 11, limiteFaltas: 10 }, []), "REPROVADO_FALTAS");
});
