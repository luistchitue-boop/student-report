/* eslint-disable @typescript-eslint/no-require-imports -- Inspect the council dialog JSX using the TypeScript parser. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

test("council modal shows the student avatar and name with the grade table and navigation", () => {
  const file = path.resolve(__dirname, "../src/app/pautas/pautas-client.tsx");
  const text = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let modal;
  function visit(node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "Dialog") modal = node;
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(modal, "council dialog exists");
  const jsx = modal.getText(source);
  assert.match(jsx, /<table\b/);
  for (const column of ["Disciplina", "MAC", "NPP", "NPT", "MT"]) assert.ok(jsx.includes(`"${column}"`), column);
  assert.match(jsx, /turma\?\.educationType === "ENSINO_GERAL" \? \[\] : \["NPP"\]/);
  assert.doesNotMatch(jsx, /turma\?\.educationType === "ENSINO_GERAL" \? "AC2"/);
  assert.match(jsx, /councilStudent\.name/);
  assert.match(jsx, /<Avatar className="size-32\b[^"\n]*sm:size-44/);
  assert.match(jsx, /<AvatarImage src=\{councilStudent\.avatarUrl/);
  assert.match(jsx, /\{studentCouncilDisplayName\(councilStudent\.name\)\}/);
  assert.match(jsx, /<AvatarFallback>/);
  assert.match(jsx, /className="z-30 flex shrink-0[^"\n]*bg-background/);
  assert.match(jsx, /className="min-h-0 flex-1 overflow-auto px-6 pb-6"/);
  assert.ok(jsx.indexOf("<Avatar ") < jsx.indexOf('className="min-h-0 flex-1 overflow-auto'), "identity is outside and above the scrollable grade area");
  assert.match(jsx, /moveCouncilStudent\(-1\)/);
  assert.match(jsx, /moveCouncilStudent\(1\)/);
  assert.match(jsx, /councilGradeInput\(subject, "NPT"\)/);
  assert.match(jsx, /flushCouncilGrades\(\)/);
  for (const value of ["Acta da reunião", "Alunos com duas ou mais negativas", "Alunos com aproveitamento excepcional", "Professores", "Direcção", "Imprimir acta"]) assert.ok(jsx.includes(value), value);
  assert.match(jsx, /gradeScale === 20/);
  assert.match(jsx, /hasPendingCouncilGrades/);
  assert.match(jsx, /Notas do conselho/);
  assert.match(jsx, /councilNotes\[councilStudent\.id\]/);
  assert.match(jsx, /saveCouncilNote\(\)/);
  assert.match(jsx, /councilNoteDirty/);
  assert.match(jsx, /Melhorar texto/);
  assert.match(jsx, /improveCouncilNote\(\)/);
  assert.match(jsx, /councilNoteImproving/);
  assert.match(jsx, /serviço externo de IA/);
  assert.match(text, /studentRoster: data\?\.students\.map/);
  assert.match(jsx, /htmlFor="council-professors">Professores/);
  assert.match(jsx, /htmlFor="council-direction">Direcção/);
  assert.match(text, /serializeCouncilParticipants\(/);
  assert.match(text, /function studentCouncilDisplayName\(name: string\)/);
  for (const removed of ["Resumo AI", "Comportamento", "Deliberação", "Observação individual", "Situação calculada"]) assert.ok(!jsx.includes(removed), removed);
  assert.match(text, /councilStudent\?\.subjects \?\? \[\]/);
  assert.match(text, /matrixDisciplineNames\.has\(subject\.disciplina\)/);
  const pautaSource = fs.readFileSync(path.resolve(__dirname, "../src/app/api/pautas/route.ts"), "utf8");
  assert.match(pautaSource, /const subjects = activeDisciplines\.map/);
});