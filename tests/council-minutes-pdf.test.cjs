/* eslint-disable @typescript-eslint/no-require-imports -- Load the TypeScript module for Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const filename = path.resolve(__dirname, "../src/lib/council-minutes-pdf.ts");
const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = Module._nodeModulePaths(path.dirname(filename));
loaded._compile(code, filename);
const { generateCouncilMinutesPdf, formatLuandaMeetingDate, formatCouncilTurmaName } = loaded.exports;

const base = {
  schoolName: "Escola Técnica São João",
  schoolAddress: "Rua da Educação, Luanda",
  turmaName: "10A",
  coordinatorName: "Professora Coordenadora",
  academicYear: "2026/2027",
  periodLabel: "1.º trimestre",
  participants: { professores: ["Maria da Conceição"], direccao: ["José Manuel"] },
  strugglingStudents: [{ name: "Ana da Silva", subjects: [{ name: "Matemática", mt: 9.5 }, { name: "Física", mt: null }] }],
  exceptionalStudents: [{ name: "João Baptista", subjects: [{ name: "Química", mt: 18.75 }] }],
  lowestSubjects: [{ name: "Física", average: 7.25, studentCount: 5 }, { name: "Química", average: 9, studentCount: 3 }, { name: "Matemática", average: 9.5, studentCount: 4 }],
  scale: 20,
};

async function extract(bytes) {
  assert.ok(bytes instanceof ArrayBuffer);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const items = content.items.filter((item) => "str" in item && item.str);
      pages.push({ text: items.map((item) => item.str).join(" "), items, view: page.view });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

test("gera a acta com metadados, participantes, notas e aviso de dados em falta", async () => {
  const pages = await extract(generateCouncilMinutesPdf(base));
  assert.equal(pages.length, 1);
  const text = pages[0].text;
  for (const expected of [
    "ACTA DO CONSELHO DE NOTAS", "DOCUMENTOS DA TURMA", "Escola Técnica São João",
    "Rua da Educação, Luanda", "Turma: 10ªA", "Ano lectivo: 2026/2027",
    "Coordenador(a) da turma: Professora Coordenadora",
    "Período: 1.º trimestre", `Data da reunião: ${formatLuandaMeetingDate(new Date())}`, "PARTICIPANTES", "PROFESSORES", "DIRECÇÃO",
    "Maria da Conceição", "José Manuel", "DISCIPLINAS COM MÉDIAS MT MAIS BAIXAS", "Física — Média MT: 7.25 (5 aluno(s))", "Química — Média MT: 9.00 (3 aluno(s))", "Matemática — Média MT: 9.50 (4 aluno(s))", "ALUNOS COM DIFICULDADES", "Ana da Silva",
    "Matemática — MT: 9.50", "Física — MT: sem nota", "ALUNOS COM APROVEITAMENTO EXCEPCIONAL",
    "João Baptista", "Química — MT: 18.75", "classificações em falta", "ASSINATURAS", "Página 1 / 1",
  ]) assert.ok(text.includes(expected), `Falta ${expected}`);
  const coordinator = pages[0].items.find((item) => item.str === "Coordenador(a) da turma: Professora Coordenadora");
  assert.ok(coordinator, "the acta should show the coordinator with a clear label");
  const turmaLine = pages[0].items.find((item) => item.str === "Turma: 10ªA");
  assert.ok(coordinator.transform[5] < turmaLine.transform[5], "coordinator should be displayed immediately after turma identification");
  const school = pages[0].items.find((item) => item.str === base.schoolName);
  const title = pages[0].items.find((item) => item.str === "ACTA DO CONSELHO DE NOTAS");
  assert.ok(school.transform[5] > title.transform[5], "school identification must be above the acta title");
});

test("formats numbered turma names with one ordinal feminine marker", async () => {
  for (const [source, expected] of [["6C", "6ªC"], ["10CFB", "10ªCFB"], ["10.ª A", "10ª A"], [" 12ºB ", "12ªB"], ["Turma C", "Turma C"]]) {
    assert.equal(formatCouncilTurmaName(source), expected);
  }
  const text = (await extract(generateCouncilMinutesPdf({ ...base, turmaName: "10CFB" })))[0].text;
  assert.ok(text.includes("Turma: 10ªCFB"));
});

test("apresenta estados vazios e omite alunos excepcionais fora da escala 20", async () => {
  const input = { ...base, schoolAddress: null, participants: { professores: [], direccao: [] }, strugglingStudents: [], lowestSubjects: [], scale: 5 };
  const pages = await extract(generateCouncilMinutesPdf(input));
  const text = pages.map((page) => page.text).join(" ");
  for (const expected of [`Data da reunião: ${formatLuandaMeetingDate(new Date())}`, "Nenhum participante indicado.", "Não existem MT disponíveis para calcular as médias.", "Nenhum aluno com dificuldades indicado.", "classificações em falta"]) {
    assert.ok(text.includes(expected), `Falta ${expected}`);
  }
  assert.ok(!text.includes("ALUNOS COM APROVEITAMENTO EXCEPCIONAL"));
  assert.ok(!text.includes("João Baptista"));

  const [emptyPage] = await extract(generateCouncilMinutesPdf({ ...input, scale: 20, exceptionalStudents: [] }));
  assert.ok(emptyPage.text.includes("Nenhum aluno com aproveitamento excepcional indicado."));
});

  test("lists the complete document roster in order with observation space, including inactive students", async () => {
    const studentRoster = Array.from({ length: 42 }, (_, index) => ({ name: `Aluno da pauta ${String(index + 1).padStart(2, "0")}`, active: index !== 2 }));
    const pages = await extract(generateCouncilMinutesPdf({ ...base, studentRoster }));
    assert.ok(pages.length >= 2, "the observations section should paginate for a full class");
    const text = pages.map((page) => page.text).join(" ");
    assert.ok(text.includes("OBSERVAÇÕES POR ALUNO"));
    assert.ok(text.includes("3. Aluno da pauta 03 (Inactivo)"));
    assert.ok(text.includes("42. Aluno da pauta 42"));
    let prior = -1;
    for (let index = 1; index <= studentRoster.length; index++) {
      const position = text.indexOf(`${index}. Aluno da pauta ${String(index).padStart(2, "0")}`);
      assert.ok(position > prior, `student ${index} should remain in roster order`);
      prior = position;
    }
    assert.ok(text.lastIndexOf("42. Aluno da pauta 42") < text.lastIndexOf("ASSINATURAS"), "roster notes should precede the acta signatures");
  });

test("meeting date follows Luanda time at midnight regardless of the host timezone", () => {
  const original = process.env.TZ;
  try {
    for (const timezone of ["UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
      process.env.TZ = timezone;
      assert.equal(formatLuandaMeetingDate(new Date("2026-12-31T22:59:59Z")), "31/12/2026");
      assert.equal(formatLuandaMeetingDate(new Date("2026-12-31T23:00:00Z")), "01/01/2027");
    }
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
});

test("prints professor and direction groups separately with a signature line before each name", async () => {
  const pages = await extract(generateCouncilMinutesPdf({ ...base, participants: { professores: ["Professora Ana", "Professor Beto"], direccao: ["Directora Carla"] } }));
  const page = pages[0];
  for (const group of ["PROFESSORES", "DIRECÇÃO"]) assert.ok(page.text.includes(group));
  for (const name of ["1. Professora Ana", "2. Professor Beto", "1. Directora Carla"]) {
    const item = page.items.find((candidate) => candidate.str === name);
    assert.ok(item, `missing ${name}`);
    assert.ok(item.transform[4] > 70, `${name} should follow a blank signature line`);
  }
});

test("printed date is current even if an old meeting date is supplied", async () => {
  const text = (await extract(generateCouncilMinutesPdf({ ...base, meetingDate: "2000-01-01" })))[0].text;
  assert.ok(text.includes(`Data da reunião: ${formatLuandaMeetingDate(new Date())}`));
  assert.ok(!text.includes("01/01/2000"));
});

test("preserva todos os nomes e disciplinas ao longo de múltiplas páginas", async () => {
  const longParticipant = `InícioParticipante ${"NomeComprido ".repeat(220)} FimParticipante`;
  const longName = `InícioAluno ${"Sobrenome ".repeat(180)} FimAluno`;
  const longSubject = `InícioDisciplina ${"Conteúdo ".repeat(130)} FimDisciplina`;
  const participants = Array.from({ length: 60 }, (_, index) => `Participante Número ${index + 1}`);
  participants.splice(5, 0, longParticipant);
  const students = Array.from({ length: 50 }, (_, index) => ({
    name: `Estudante Número ${index + 1}`,
    subjects: [{ name: `Disciplina Número ${index + 1}`, mt: index % 20 }],
  }));
  students.splice(5, 0, { name: longName, subjects: [{ name: longSubject, mt: 7.25 }] });
  students.push({ name: "Aluno Sem Disciplinas", subjects: [] });
  const pages = await extract(generateCouncilMinutesPdf({ ...base, participants: { professores: participants, direccao: [] }, strugglingStudents: students }));
  assert.ok(pages.length > 4);
  const text = pages.flatMap((page) => page.items.filter((item) => item.transform[5] > 51 && item.transform[5] < page.view[3] - 120).map((item) => item.str)).join(" ").replace(/\s+/g, " ");
  for (const value of [...participants, ...students.map((student) => student.name), longSubject]) {
    assert.ok(text.includes(value.trim().replace(/\s+/g, " ")), `Conteúdo não preservado: ${value.slice(0, 40)}`);
  }
  for (let index = 0; index < 50; index += 1) assert.ok(text.includes(`Disciplina Número ${index + 1}`));
  assert.ok(text.includes("MT: 7.25"));
  assert.ok(text.includes("Sem disciplinas indicadas."));
  assert.ok(text.includes("João Baptista"));
  pages.forEach((page, index) => {
    assert.ok(page.text.includes(`Página ${index + 1} / ${pages.length}`));
    // Text baselines must remain within the page, including header and footer.
    for (const item of page.items) {
      assert.ok(item.transform[5] > 0 && item.transform[5] < page.view[3], `Texto fora da página: ${item.str}`);
    }
  });
});

test("divide nomes sem espaços e metadados extensos sem ultrapassar as margens", async () => {
  const schoolName = `Escola ${"Internacional ".repeat(110)} FinalEscola`;
  const name = `Inicio${"Sobrenome".repeat(500)}Fim`;
  const pages = await extract(generateCouncilMinutesPdf({
    ...base,
    schoolName,
    participants: { professores: [name], direccao: [] },
    strugglingStudents: [],
    exceptionalStudents: [],
  }));
  assert.ok(pages.length > 1);
  const body = pages.flatMap((page) => page.items.filter((item) => item.transform[5] > 51 && item.transform[5] < page.view[3] - 120).map((item) => item.str)).join("").replace(/\s+/g, "");
  assert.ok(body.includes(schoolName.replace(/\s+/g, "")));
  assert.ok(body.includes(name));
  pages.forEach((page) => page.items.forEach((item) => {
    assert.ok(item.transform[4] >= 30 && item.transform[4] + item.width <= page.view[2] - 30, `Texto fora das margens: ${item.str}`);
  }));
});

test("aceita logo fornecido em memória e não efectua pedidos de rede", async () => {
  const png = await require("sharp")({ create: { width: 2, height: 2, channels: 3, background: "#456789" } }).png().toBuffer();
  const logo = `data:image/png;base64,${png.toString("base64")}`;
  const originalFetch = global.fetch;
  global.fetch = () => { throw new Error("Não deve aceder à rede"); };
  try {
    const bytes = generateCouncilMinutesPdf({ ...base, logo, participants: { professores: Array.from({ length: 100 }, (_, index) => `Participante ${index + 1}`), direccao: [] } });
    const pages = await extract(bytes);
    assert.ok(pages.length > 1);
    for (const page of pages) {
      assert.ok(page.text.includes("ACTA DO CONSELHO DE NOTAS"));
      const school = page.items.find((item) => item.str === base.schoolName);
      const title = page.items.find((item) => item.str === "ACTA DO CONSELHO DE NOTAS");
      assert.ok(school && school.transform[5] > title.transform[5]);
    }
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), useSystemFonts: true });
    const document = await task.promise;
    for (let index = 1; index <= document.numPages; index++) {
      const operators = (await (await document.getPage(index)).getOperatorList()).fnArray;
      assert.ok(operators.includes(pdfjs.OPS.paintImageXObject) || operators.includes(pdfjs.OPS.paintInlineImageXObject), `Missing logo on page ${index}`);
    }
    await task.destroy();
  } finally {
    global.fetch = originalFetch;
  }
});