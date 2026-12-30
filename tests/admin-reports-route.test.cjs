/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the TypeScript route with Node's test runner. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const routeFile = path.join(root, "src/app/api/admin/reports/route.ts");

function loadTypeScript(filename, mocks = {}) {
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => Object.hasOwn(mocks, id) ? mocks[id] : require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

const realHelpers = Object.fromEntries([
  "report-observations", "monthly-report-data", "weekly-coordination", "monthly-grade-color", "email-address", "pauta-calculator", "trimester-periods", "school-report-email", "bulletin-debtors",
].map((name) => [`@/lib/${name}`, loadTypeScript(path.join(root, `src/lib/${name}.ts`))]));

function observation(date, behavior, teacherObservation = "") {
  return { weekStart: new Date(date), weekEnd: new Date(date), behavior, teacherObservation };
}

function setup(observations, includeSibling = false) {
  const state = { queries: [], councilQueries: [], councilNotes: [], emails: [], deliveries: [], existingDeliveries: [], documents: [], stamps: [], reportEmailTemplate: null, debtors: [], clearances: [], clearancesOnDispatch: null, debtorImportExists: true, debtorsOnDispatch: null };
  const student = {
    id: "student", name: "Ana Silva", active: true, avatarUrl: null,
    parents: [{ id: "parent", name: "Maria Silva", email: "maria@escola.ao", phone: null }],
    avaliacoesPauta: [],
    grades: [
      { subject: "Matemática", value: 12, term: "Semanal:2025-09-01:2025-09-05", assessmentType: null, trimester: null, createdAt: new Date("2025-09-06T00:00:00Z") },
      { subject: "Matemática", value: 14, term: "Trimestral:I", assessmentType: "NPP", trimester: "I", createdAt: new Date("2025-11-01T00:00:00Z") },
      { subject: "Matemática", value: 16, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
    ], absences: [{ subject: "Matemática", dia: new Date("2025-09-09T00:00:00Z"), tempo: "1.ª Chamada", faultType: "AUSENCIA_NA_SALA", justified: false }],
  };
  const sibling = {
    id: "sibling", name: "Bruno Silva", active: true, avatarUrl: null,
    parents: [{ id: "sibling-parent", name: "José Silva", email: "jose@escola.ao", phone: null }],
    avaliacoesPauta: [],
    grades: [{ subject: "Matemática", value: 18, term: "Semanal:2025-09-01:2025-09-05", assessmentType: null, trimester: null, createdAt: new Date("2025-09-06T00:00:00Z") }],
    absences: [],
  };
  const turma = { id: "turma", name: "10 A", gradeScale: 20, educationType: "ENSINO_TECNICO", subjects: [{ name: "Matemática" }], matrizCurricular: { curso: "Informática", classe: 10, disciplinas: [{ id: "math", disciplina: "Matemática", componente: "CIENTIFICA", temExameFinal: false }] }, coordinator: { name: "Professora Coordenadora" }, teacherAssignments: [] };
  const prisma = {
    turma: { findMany: async (query) => {
      state.queries.push(query);
      if (query.select) return [{ id: turma.id }];
      // Simulate the nested Prisma date filter, rather than returning pre-filtered fixtures.
      const observationRange = query.include.students.include.weeklyObservations.where.weekStart;
      const absenceRange = query.include.students.include.absences.where.dia;
      const students = [student, ...(includeSibling ? [sibling] : [])].map((current) => ({
        ...current,
        weeklyObservations: observations.filter(({ weekStart, studentId }) => (!studentId || studentId === current.id) && weekStart >= observationRange.gte && weekStart < observationRange.lt).sort((a, b) => a.weekStart - b.weekStart),
        absences: current.absences.filter((absence) => absence.dia >= absenceRange.gte && absence.dia < absenceRange.lt),
      }));
      return [{ ...turma, students }];
    } },
    school: { findUnique: async () => ({ isActive: true, reportsEnabled: true }) },
    conselhoNotaAluno: { findMany: async (query) => {
      state.councilQueries.push(query);
      return state.councilNotes.filter((note) => query.where.studentId.in.includes(note.studentId) && query.where.conselho.turmaId.in.includes(note.conselho.turmaId) && query.where.conselho.periodKey === note.periodKey);
    } },
    bulletinDebtorImport: { findUnique: async (args) => {
      const names = args.select && state.debtorsOnDispatch ? state.debtorsOnDispatch : state.debtors;
      const clearances = args.select && state.clearancesOnDispatch !== null ? state.clearancesOnDispatch : state.clearances;
      return state.debtorImportExists ? { debtors: names.filter((name) => !args.select?.debtors?.where || name === args.select.debtors.where.normalizedName).map((normalizedName) => ({ id: normalizedName, normalizedName })), clearances: clearances.filter((id) => !args.select?.clearances?.where || id === args.select.clearances.where.studentId).map((studentId) => ({ id: studentId, studentId })) } : null;
    } },
    reportDelivery: {
      findMany: async ({ where }) => state.existingDeliveries
        .filter((delivery) => delivery.reportType === where.reportType && where.status.in.includes(delivery.status))
        .map(({ studentId, recipientEmail }) => ({ studentId, recipientEmail })),
      upsert: async (args) => { state.deliveries.push(args); },
    },
  };
  prisma.$transaction = async (fn) => fn(prisma);

  // The fake output serializes the actual text passed to jsPDF, allowing assertions
  // against the final merged preview or the exact PDF attachment sent by the route.
  class FakePdf {
    constructor() {
      this.texts = [];
      this.internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 } };
      state.documents.push(this);
    }
    text(value) { this.texts.push(...(Array.isArray(value) ? value : [value])); return this; }
    splitTextToSize(value) { return [value]; }
    output(type) { assert.equal(type, "arraybuffer"); return Buffer.from(JSON.stringify(this.texts)); }
    setFillColor() { return this; }
    setDrawColor() { return this; }
    setTextColor() { return this; }
    setLineWidth() { return this; }
    setFont() { return this; }
    setFontSize() { return this; }
    rect() { return this; }
    roundedRect() { return this; }
    circle() { return this; }
    line() { return this; }
    addImage(...args) { state.stamps.push(args); return this; }
    addPage() { return this; }
  }
  const mocks = {
    ...realHelpers,
    "next/server": { NextResponse: Object.assign(class extends Response {}, { json: (body, init) => Response.json(body, init) }) },
    "node:fs/promises": { readFile: async () => { throw new Error("No image assets in test"); } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } }, ReportDeliveryType: { MONTHLY: "MONTHLY", TRIMESTER_BULLETIN: "TRIMESTER_BULLETIN", BULLETIN_PAYMENT_NOTICE: "BULLETIN_PAYMENT_NOTICE" } },
    "resend": { Resend: class { constructor() { this.emails = { send: async (email) => { state.emails.push(email); return { data: { id: "sent-id" }, error: null }; } }; } } },
    "sharp": () => { throw new Error("Unexpected image processing"); },
    "twilio": () => { throw new Error("Unexpected WhatsApp send"); },
    "@vercel/blob": { put: async () => { throw new Error("Unexpected blob upload"); } },
    "jspdf": { jsPDF: FakePdf },
    "qrcode": { toDataURL: async () => { throw new Error("Unexpected QR code"); } },
    "pdf-lib": { PDFDocument: {
      load: async (pdf) => ({ pdf, getPageIndices: () => [0] }),
      create: async () => {
        const pages = [];
        return { copyPages: async (source) => [source.pdf], addPage: (page) => pages.push(page), save: async () => Buffer.concat(pages) };
      },
    } },
    "@/auth": { auth: async () => ({ user: { id: "admin" } }) },
    "@/lib/school-context": { getSchoolContext: async () => ({
      role: "ADMIN", schoolId: "school", academicYear: "2025/2026",
      school: { id: "school", name: "Escola", reportsEnabled: true, logoUrl: null, address: null, website: null, reportEmailTemplate: state.reportEmailTemplate },
    }) },
    "@/lib/academic-year-closures": { isAcademicYearClosed: async () => false, ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado" },
    "@/lib/proofread-observation": { proofreadCoordinatorObservation: async (text) => text },
    "@/lib/report-avatar": { loadCircularAvatarDataUrl: async () => null },
    "@/lib/pauta-signature-stamp": { loadPautaSignatureStamp: async (url) => url ? { data: url, format: "PNG", width: 200, height: 100 } : null, PautaSignatureStampError: class extends Error {} },
    "@/lib/trimester-bulletin": loadTypeScript(path.join(root, "src/lib/trimester-bulletin.ts"), {
      "@/lib/pauta-calculator": realHelpers["@/lib/pauta-calculator"],
      "@/lib/trimester-periods": realHelpers["@/lib/trimester-periods"],
      "jspdf": { jsPDF: FakePdf },
    }),
    "@/lib/student-trimester-bulletin": loadTypeScript(path.join(root, "src/lib/student-trimester-bulletin.ts"), {
      "@/lib/monthly-grade-color": realHelpers["@/lib/monthly-grade-color"],
      "jspdf": { jsPDF: FakePdf },
    }),
  };
  // Isolate the route's cached Prisma client without altering any existing global.
  const originalPrisma = globalThis.prismaAdminReports;
  delete globalThis.prismaAdminReports;
  let post;
  try { post = loadTypeScript(routeFile, mocks).POST; }
  finally {
    if (originalPrisma === undefined) delete globalThis.prismaAdminReports;
    else globalThis.prismaAdminReports = originalPrisma;
  }
  return { state, post, student, sibling, turma };
}

const cases = [
  {
    name: "latest nonblank behavior wins over earlier and later blank entries",
    observations: [
      observation("2025-10-01T00:00:00.000Z", "Comportamento do mês seguinte", "Observação do mês seguinte"),
      observation("2025-09-30T00:00:00.000Z", "  "),
      observation("2025-09-21T00:00:00.000Z", "  Muito bom  ", "Observação de setembro"),
      observation("2025-09-01T00:00:00.000Z", "Anterior"),
    ],
    expected: "Muito bom", expectedObservation: "Observação de setembro", excluded: ["Anterior", "Comportamento do mês seguinte", "Observação do mês seguinte"],
  },
  {
    name: "first-day midnight is included and the next month starts exclusively",
    observations: [
      observation("2025-08-31T23:59:59.999Z", "Mês anterior"),
      observation("2025-09-01T00:00:00.000Z", "Primeiro dia", "Observação do primeiro dia"),
      observation("2025-10-01T00:00:00.000Z", "Mês seguinte", "Observação fora do mês"),
    ],
    expected: "Primeiro dia", expectedObservation: "Observação do primeiro dia", excluded: ["Mês anterior", "Mês seguinte", "Observação fora do mês"],
  },
];

for (const preview of [true, false]) {
  for (const scenario of cases) {
    test(`POST ${preview ? "preview" : "email send"}: ${scenario.name}`, async () => {
      const { state, post } = setup(scenario.observations);
      const previousKey = process.env.RESEND_API_KEY;
      const previousFrom = process.env.RESEND_FROM_EMAIL;
      process.env.RESEND_API_KEY = "mock-key";
      process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
      try {
        const response = await post(new Request("http://localhost/api/admin/reports", {
          method: "POST",
          body: JSON.stringify({ preview, periodKey: "2025-09-01|2025-09-30", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"] }),
        }));
        assert.equal(response.status, 200);
        const query = state.queries.find((entry) => entry.include);
        assert.ok(query, "the report must query the turma with observations");
        const observationQuery = query.include.students.include.weeklyObservations;
        assert.deepEqual(observationQuery.where.weekStart, {
          gte: new Date("2025-09-01T00:00:00.000Z"), lt: new Date("2025-10-01T00:00:00.000Z"),
        });
        assert.deepEqual(observationQuery.orderBy, { weekStart: "asc" });
        assert.deepEqual(observationQuery.select, { weekStart: true, weekEnd: true, behavior: true, teacherObservation: true });
        let output;
        if (preview) {
          assert.match(response.headers.get("content-type"), /application\/pdf/);
          output = Buffer.from(await response.arrayBuffer());
          assert.equal(state.emails.length, 0);
          assert.equal(state.deliveries.length, 0);
        } else {
          const result = await response.json();
          assert.equal(result.sent, 1);
          assert.equal(result.success, true);
          assert.equal(state.emails.length, 1);
          assert.equal(state.emails[0].to, "maria@escola.ao");
          assert.equal(state.deliveries.length, 1);
          assert.equal(state.deliveries[0].create.status, "SENT");
          output = state.emails[0].attachments[0].content;
        }
        assert.equal(state.documents.length, 1);
        const texts = JSON.parse(output.toString());
        assert.ok(texts.includes("COMPORTAMENTO"));
        assert.ok(texts.includes(scenario.expected), `PDF must include ${scenario.expected}`);
        assert.ok(texts.includes(scenario.expectedObservation), `PDF must include ${scenario.expectedObservation}`);
        for (const excluded of scenario.excluded) assert.ok(!texts.includes(excluded), `PDF must exclude ${excluded}`);
      } finally {
        if (previousKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previousKey;
        if (previousFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = previousFrom;
      }
    });
  }
}

test("December trimester bulletin is emailed as a private per-student PDF and tracked separately", async () => {
  const { state, post, sibling } = setup([], true);
  sibling.grades.push(
    { subject: "Matemática", value: 13, term: "Trimestral:I", assessmentType: "NPP", trimester: "I", createdAt: new Date("2025-11-01T00:00:00Z") },
    { subject: "Matemática", value: 15, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
  );
  const previousKey = process.env.RESEND_API_KEY;
  const previousFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.sent, 2);
    assert.equal(state.emails.length, 2);
    assert.equal(state.deliveries.length, 2);
    assert.ok(state.deliveries.every(({ create }) => create.reportType === "TRIMESTER_BULLETIN"));
    const ana = state.emails.find((email) => email.to === "maria@escola.ao");
    const bruno = state.emails.find((email) => email.to === "jose@escola.ao");
    assert.match(ana.subject, /boletim trimestral do I trimestre/i);
    assert.match(ana.text, /boletim trimestral do I trimestre/i);
    assert.match(ana.html, /boletim trimestral do I trimestre/i);
    assert.match(ana.text, /Segue em anexo o boletim trimestral do I trimestre de Ana Silva\./);
    for (const body of [ana.subject, ana.text, ana.html]) assert.doesNotMatch(body, /2025-09-01|2025-11-30|01\/09\/2025|30\/11\/2025/);
    assert.doesNotMatch(ana.html, /A nossa equipa preparou este documento/);
    const anaText = JSON.parse(ana.attachments[0].content.toString()).join(" ");
    const brunoText = JSON.parse(bruno.attachments[0].content.toString()).join(" ");
    assert.ok(anaText.includes("BOLETIM TRIMESTRAL"));
    assert.ok(anaText.includes("Ana Silva"));
    assert.ok(anaText.includes("Professora Coordenadora"), "existing bulletin teacher/coordinator identification remains present");
    assert.ok(!anaText.includes("Bruno Silva"), "parent PDF must not expose another student's record");
    assert.ok(brunoText.includes("Bruno Silva"));
    assert.ok(!brunoText.includes("Ana Silva"), "each parent receives only their own student's bulletin");
    assert.ok(anaText.includes("NPP") && anaText.includes("NPT") && anaText.includes("MT"));
    assert.ok(anaText.includes("Evolução mensal por disciplina") && anaText.toLocaleLowerCase("pt-AO").includes("setembro"), "parent attachment includes monthly grade graphs");
    assert.ok(anaText.includes("1.ª Chamada"));
    const query = state.queries.find((entry) => entry.include);
    assert.deepEqual(query.include.students.include.absences.where.dia, {
      gte: new Date("2025-09-01T00:00:00.000Z"), lt: new Date("2025-12-01T00:00:00.000Z"),
    });
  } finally {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = previousKey;
    if (previousFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = previousFrom;
  }
});

test("bulk bulletin sends to cleared debtors without resending to recipients who already got the bulletin", async () => {
  const { state, post, student } = setup([]);
  student.parents.push({ id: "parent-two", name: "Carlos Silva", email: "carlos@escola.ao", phone: null });
  state.debtors = ["ana silva"];
  state.clearances = ["student"];
  state.existingDeliveries = [
    { studentId: "student", recipientEmail: "maria@escola.ao", reportType: "BULLETIN_PAYMENT_NOTICE", status: "SENT" },
    { studentId: "student", recipientEmail: "carlos@escola.ao", reportType: "TRIMESTER_BULLETIN", status: "DELIVERED" },
  ];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.sent, 1);
    assert.equal(result.alreadySentBulletins, 1);
    assert.deepEqual(state.emails.map((email) => email.to), ["maria@escola.ao"]);
    assert.ok(state.emails[0].attachments?.length, "a cleared debtor receives the actual bulletin rather than another payment notice");
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("individual trimester bulletin goes only to selected parents of a non-debtor or cleared student", async () => {
  for (const cleared of [false, true]) {
    const { state, post, student } = setup([]);
    student.parents.push({ id: "parent-two", name: "Carlos Silva", email: "carlos@escola.ao", phone: null });
    if (cleared) { state.debtors = ["ana silva"]; state.clearances = ["student"]; }
    const oldKey = process.env.RESEND_API_KEY;
    const oldFrom = process.env.RESEND_FROM_EMAIL;
    process.env.RESEND_API_KEY = "mock-key";
    process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
    try {
      const response = await post(new Request("http://localhost/api/admin/reports", {
        method: "POST",
        body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent-two"], channel: "EMAIL" }),
      }));
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.sent, 1);
      assert.equal(result.noticesSent, 0);
      assert.equal(state.emails.length, 1);
      assert.equal(state.emails[0].to, "carlos@escola.ao");
      assert.equal(state.emails[0].attachments.length, 1);
      const pdf = JSON.parse(state.emails[0].attachments[0].content.toString()).flat(Infinity).join(" ");
      assert.match(pdf, /Ana Silva/);
      assert.equal(state.deliveries[0].create.reportType, "TRIMESTER_BULLETIN");
    } finally {
      if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
      if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
    }
  }
});

test("bulletin email embeds the configured turma stamp", async () => {
  const { state, post, turma } = setup([]);
  turma.matrizCurricular.signatureStampUrl = "school-stamp";
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"] }),
    }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 1);
    assert.equal(state.stamps.filter((args) => args[0] === "school-stamp").length, 1);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("individual bulletin requires a debtor list and cannot be sent to a debtor", async () => {
  const { state, post, student } = setup([]);
  student.parents.push({ id: "parent-two", name: "Carlos Silva", email: "carlos@escola.ao", phone: null });
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  const send = (parentIds) => post(new Request("http://localhost/api/admin/reports", {
    method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds, channel: "EMAIL" }),
  }));
  try {
    state.debtorImportExists = false;
    assert.equal((await send(["parent-two"])).status, 409);
    assert.equal(state.emails.length, 0);
    state.debtorImportExists = true;
    assert.equal((await send(["other-parent"])).status, 400);
    assert.equal(state.emails.length, 0);
    state.debtors = ["ana silva"];
    const response = await send(["parent-two"]);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.sent, 0);
    assert.equal(result.noticesSent, 1);
    assert.equal(state.emails.length, 1);
    assert.equal(state.emails[0].to, "carlos@escola.ao");
    assert.equal(state.emails[0].attachments, undefined);
    assert.match(state.emails[0].text, /pagamentos em atraso/i);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("general education bulletin sends when only weekly AC1 grades are available", async () => {
  const { state, post, student, turma } = setup([]);
  turma.educationType = "ENSINO_GERAL";
  student.absences = [];
  student.grades = student.grades.filter((grade) => grade.assessmentType === null);
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"] }),
    }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 1);
    const pdf = JSON.parse(state.emails[0].attachments[0].content.toString()).flat(Infinity).join(" ");
    assert.match(pdf, /Evolução mensal por disciplina/);
    assert.match(pdf, /12\.00/);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("bulk bulletin skips students with any uncalculable MT while sending complete classmates", async () => {
  const { state, post, student, sibling, turma } = setup([], true);
  turma.educationType = "ENSINO_GERAL";
  student.absences = [];
  student.grades = [
    { subject: "Matemática", value: 12, term: "Semanal:2025-09-01:2025-09-05", assessmentType: null, trimester: null, createdAt: new Date("2025-09-06T00:00:00Z") },
    { subject: "Matemática", value: 16, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
  ];
  student.avaliacoesPauta = [];
  sibling.grades = [
    { subject: "Matemática", value: 12, term: "Semanal:2025-09-01:2025-09-05", assessmentType: null, trimester: null, createdAt: new Date("2025-09-06T00:00:00Z") },
    { subject: "Matemática", value: 14, term: "Trimestral:I", assessmentType: "AC2", trimester: "I", createdAt: new Date("2025-11-01T00:00:00Z") },
    { subject: "Matemática", value: 16, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
  ];
  sibling.absences = [];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.sent, 1);
    assert.equal(result.skippedStudents.length, 1);
    assert.equal(result.skippedStudents[0].studentName, "Ana Silva");
    assert.match(result.skippedStudents[0].reason, /Matemática/);
    assert.match(result.skippedStudents[0].reason, /Complete as classificações necessárias/);
    assert.deepEqual(state.emails.map((email) => email.to), ["jose@escola.ao"]);
    assert.equal(state.emails[0].attachments.length, 1);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("admin trimester bulletins exclude matrix disciplines removed from the turma, like pauta exports", async () => {
  const { state, post, student, turma } = setup([]);
  turma.educationType = "ENSINO_GERAL";
  turma.subjects = [{ name: "Matemática" }];
  turma.matrizCurricular.disciplinas.push({ id: "physics", disciplina: "Física", componente: "CIENTIFICA", temExameFinal: false });
  student.absences = [];
  student.grades = [
    { subject: "Matemática", value: 12, term: "Semanal:2025-09-01:2025-09-05", assessmentType: null, trimester: null, createdAt: new Date("2025-09-06T00:00:00Z") },
    { subject: "Matemática", value: 14, term: "Trimestral:I", assessmentType: "AC2", trimester: "I", createdAt: new Date("2025-11-01T00:00:00Z") },
    { subject: "Matemática", value: 16, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
  ];

  const previewResponse = await post(new Request("http://localhost/api/admin/reports", {
    method: "POST",
    body: JSON.stringify({ preview: true, reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"] }),
  }));
  assert.equal(previewResponse.status, 200);
  const previewText = Buffer.from(await previewResponse.arrayBuffer()).toString();
  assert.match(previewText, /Matemática/);
  assert.doesNotMatch(previewText, /Física/);

  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const sendResponse = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], channel: "EMAIL" }),
    }));
    assert.equal(sendResponse.status, 200);
    const result = await sendResponse.json();
    assert.equal(result.sent, 1);
    assert.equal(result.skippedStudents.length, 0);
    const sentPdf = state.emails[0].attachments[0].content.toString();
    assert.match(sentPdf, /Matemática/);
    assert.doesNotMatch(sentPdf, /Física/);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("blocked individual and bulk bulletin sends report their actual trimester or matrix reason", async () => {
  const { state, post, student, turma } = setup([]);
  student.grades = [];
  student.absences = [];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  const send = (individual) => post(new Request("http://localhost/api/admin/reports", {
    method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], ...(individual ? { studentIds: ["student"], parentIds: ["parent"] } : {}) }),
  }));
  try {
    let response = await send(true);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /classificações, faltas nem observações registadas no trimestre/);
    turma.matrizCurricular = null;
    response = await send(true);
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /matriz curricular trimestral configurada/);
    response = await send(false);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.match(result.skippedStudents[0].reason, /matriz curricular/);
    assert.equal(state.emails.length, 0);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("trimester bulletin cannot be sent in a month outside its release schedule", async () => {
  const { post } = setup([]);
  const originalError = console.error;
  console.error = () => {};
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-11-01|2025-11-30", turmaIds: ["turma"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Dezembro, Abril e Agosto/);
  } finally { console.error = originalError; }
});

test("debtors receive only a payment notice while other parents receive their bulletin", async () => {
  const { state, post, sibling } = setup([], true);
  sibling.grades.push(
    { subject: "Matemática", value: 13, term: "Trimestral:I", assessmentType: "NPP", trimester: "I", createdAt: new Date("2025-11-01T00:00:00Z") },
    { subject: "Matemática", value: 15, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
  );
  state.debtors = ["ana silva"];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.sent, 1);
    assert.equal(result.noticesSent, 1);
    const debtorEmail = state.emails.find((email) => email.to === "maria@escola.ao");
    const otherEmail = state.emails.find((email) => email.to === "jose@escola.ao");
    assert.match(debtorEmail.text, /pagamentos em atraso/);
    assert.match(debtorEmail.html, /pagamentos em atraso/);
    assert.equal(debtorEmail.attachments, undefined, "payment notice must not contain a bulletin");
    assert.ok(otherEmail.attachments?.length);
    assert.equal(state.deliveries.find((entry) => entry.create.studentId === "student").create.reportType, "BULLETIN_PAYMENT_NOTICE");
    assert.equal(state.deliveries.find((entry) => entry.create.studentId === "sibling").create.reportType, "TRIMESTER_BULLETIN");
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("bulletin sending fails closed without an imported debtor list, but preview remains available", async () => {
  const { state, post } = setup([]);
  state.debtorImportExists = false;
  const params = { reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" };
  const send = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify(params) }));
  assert.equal(send.status, 409);
  assert.equal(state.emails.length, 0);
  const preview = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ ...params, preview: true }) }));
  assert.equal(preview.status, 200);
});

test("a debtor added after report preparation is rechecked and receives no PDF", async () => {
  const { state, post } = setup([]);
  state.debtorsOnDispatch = ["ana silva"];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).noticesSent, 1);
    assert.equal(state.emails[0].attachments, undefined);
    assert.match(state.emails[0].text, /pagamentos em atraso/);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("only the cleared homonym receives a bulletin", async () => {
  const { state, post, sibling } = setup([], true);
  sibling.name = "Ána  Silva";
  state.debtors = ["ana silva"];
  state.clearances = ["student"];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], channel: "EMAIL" }) }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 1);
    assert.ok(state.emails.find((email) => email.to === "maria@escola.ao").attachments?.length);
    assert.equal(state.emails.find((email) => email.to === "jose@escola.ao").attachments, undefined);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("dispatch rechecks revoked and newly granted clearance", async () => {
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    for (const revoked of [true, false]) {
      const { state, post } = setup([]);
      state.debtors = ["ana silva"];
      state.clearances = revoked ? ["student"] : [];
      state.clearancesOnDispatch = revoked ? [] : ["student"];
      const response = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" }) }));
      assert.equal(response.status, 200);
      const result = await response.json();
      if (revoked) {
        assert.equal(result.noticesSent, 1);
        assert.equal(state.emails[0].attachments, undefined);
      } else {
        assert.equal(state.emails.length, 0);
        assert.equal(result.results[0].success, false);
      }
    }
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("debtors with no valid parent email are reported as failed notifications", async () => {
  const { state, post, student } = setup([]);
  state.debtors = ["ana silva"];
  student.parents[0].email = "";
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" }),
    }));
    const result = await response.json();
    assert.equal(result.success, false);
    assert.equal(result.noticesFailed, 1);
    assert.equal(state.emails.length, 0);
    assert.equal(state.deliveries[0].create.reportType, "BULLETIN_PAYMENT_NOTICE");
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("custom bulletin templates use the trimester name, not a date range", async () => {
  const { state, post } = setup([]);
  state.reportEmailTemplate = "Olá {{recipientName}}, relatório de {{studentName}}. Período: {{period}}. Escola: {{schoolName}}.";
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST",
      body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    const email = state.emails[0];
    assert.match(email.subject, /boletim trimestral do I trimestre/i);
    assert.match(email.text, /Olá Maria, relatório de Ana Silva/);
    for (const body of [email.text, email.html]) {
      assert.match(body, /boletim trimestral do I trimestre/i);
      assert.match(body, /Em anexo: boletim trimestral do I trimestre de Ana Silva\./i);
      assert.match(body, /Período: I trimestre\./);
      assert.doesNotMatch(body, /2025-09-01|2025-11-30|01\/09\/2025|30\/11\/2025/);
    }
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("custom monthly report template retains the monthly date range", async () => {
  const { state, post } = setup([]);
  state.reportEmailTemplate = "Período: {{period}}.";
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", {
      method: "POST", body: JSON.stringify({ reportType: "MONTHLY", periodKey: "2025-09-01|2025-09-30", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" }),
    }));
    assert.equal(response.status, 200);
    for (const body of [state.emails[0].text, state.emails[0].html]) assert.match(body, /Período: 2025-09-01 a 2025-09-30\./);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("bulletin emails label all trimesters with Roman numerals and no ordinal sign", async () => {
  const { state, post, student } = setup([]);
  state.reportEmailTemplate = "Período: {{period}}.";
  student.absences = [];
  student.grades.push(
    { subject: "Matemática", value: 13, term: "Trimestral:II", assessmentType: "NPT", trimester: "II", createdAt: new Date("2026-03-01T00:00:00Z") },
    { subject: "Matemática", value: 14, term: "Trimestral:III", assessmentType: "NPT", trimester: "III", createdAt: new Date("2026-06-01T00:00:00Z") },
  );
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    for (const [periodKey, trimester] of [["2025-12-01|2025-12-31", "I"], ["2026-04-01|2026-04-30", "II"], ["2026-08-01|2026-08-31", "III"]]) {
      const response = await post(new Request("http://localhost/api/admin/reports", {
        method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey, turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"], channel: "EMAIL" }),
      }));
      assert.equal(response.status, 200);
      assert.equal((await response.json()).sent, 1);
      const email = state.emails.at(-1);
      for (const body of [email.subject, email.text, email.html]) {
        assert.ok(body.includes(`${trimester} trimestre`));
        assert.ok(!body.includes(`${trimester}º trimestre`));
      }
    }
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("bulletin preview displays council fallback MAC and NPT when no mini-pauta grades exist", async () => {
  const { state, post, student } = setup([]);
  student.grades = [];
  student.avaliacoesPauta = [{ matrizDisciplinaId: "math", mac1: 12, npt1: 16, mac2: null, npt2: null, mac3: null, npt3: null }];
  const response = await post(new Request("http://localhost/api/admin/reports", {
    method: "POST",
    body: JSON.stringify({ preview: true, reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"] }),
  }));
  assert.equal(response.status, 200);
  const text = JSON.parse(Buffer.from(await response.arrayBuffer()).toString()).flat(Infinity).join(" ");
  assert.match(text, /12\.00/);
  assert.match(text, /16\.00/);
  assert.ok(!text.includes("14.00"), "MT must remain blank when technical NPP is missing");
  const query = state.queries.find((entry) => entry.include);
  assert.ok(query.include.students.include.avaliacoesPauta);
});

test("trimester preview and email contain only that student's in-period coordinator observations", async () => {
  const observations = [
    { ...observation("2025-09-01T00:00:00Z", "Bom", "Observação privada de Ana"), studentId: "student" },
    { ...observation("2025-11-30T00:00:00Z", null, "Último dia do trimestre"), studentId: "student" },
    { ...observation("2025-12-01T00:00:00Z", null, "Não pertence ao trimestre"), studentId: "student" },
    { ...observation("2025-10-06T00:00:00Z", "Bom", "Observação privada de Bruno"), studentId: "sibling" },
  ];
  const { state, post, student } = setup(observations, true);
  student.grades = [];
  student.absences = [];
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    for (const preview of [true, false]) {
      const response = await post(new Request("http://localhost/api/admin/reports", {
        method: "POST",
        body: JSON.stringify({ preview, reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"] }),
      }));
      assert.equal(response.status, 200);
      const output = preview ? Buffer.from(await response.arrayBuffer()) : state.emails.at(-1).attachments[0].content;
      const text = JSON.parse(output.toString()).flat(Infinity).join(" ");
      assert.ok(text.includes("Observação privada de Ana"));
      assert.ok(text.includes("Último dia do trimestre"));
      assert.ok(!text.includes("Observação privada de Bruno"));
      assert.ok(!text.includes("Não pertence ao trimestre"));
    }
    assert.deepEqual(state.queries.find((entry) => entry.include).include.students.include.weeklyObservations.where.weekStart, {
      gte: new Date("2025-09-01T00:00:00.000Z"), lt: new Date("2025-12-01T00:00:00.000Z"),
    });
    assert.equal(state.emails.length, 1, "an observation-only bulletin is eligible for sending");
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("council notes are private to each student, turma and trimester in previews and note-only emails", async () => {
  const { state, post, student, sibling } = setup([], true);
  student.grades = []; student.absences = [];
  sibling.grades = []; sibling.absences = [];
  state.councilNotes = [
    { studentId: "student", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-I", observacao: "Nota privada de Ana" },
    { studentId: "sibling", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-I", observacao: "Nota privada de Bruno" },
    { studentId: "student", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-II", observacao: "Nota do segundo trimestre" },
    { studentId: "student", conselho: { turmaId: "turma" }, periodKey: "FINAL-ANTES_EXAMES", observacao: "Nota de conselho final" },
    { studentId: "student", conselho: { turmaId: "outra" }, periodKey: "TRIMESTRAL-I", observacao: "Nota da outra turma" },
  ];
  const oldKey = process.env.RESEND_API_KEY; const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key"; process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    for (const [preview, studentId, parentId, expected, excluded] of [
      [true, "student", "parent", "Nota privada de Ana", "Nota privada de Bruno"],
      [true, "sibling", "sibling-parent", "Nota privada de Bruno", "Nota privada de Ana"],
      [false, "student", "parent", "Nota privada de Ana", "Nota privada de Bruno"],
      [false, "sibling", "sibling-parent", "Nota privada de Bruno", "Nota privada de Ana"],
    ]) {
      const response = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ preview, reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: [studentId], parentIds: [parentId] }) }));
      assert.equal(response.status, 200);
      const output = preview ? Buffer.from(await response.arrayBuffer()) : state.emails.at(-1).attachments[0].content;
      const text = JSON.parse(output.toString()).join(" ");
      assert.ok(text.includes("Notas do conselho") && text.includes(expected));
      for (const secret of [excluded, "Nota do segundo trimestre", "Nota de conselho final", "Nota da outra turma"]) assert.ok(!text.includes(secret));
    }
    assert.equal(state.emails.length, 2);
    assert.equal(state.councilQueries.length, 4, "one bulk query per request");
    assert.deepEqual(state.councilQueries[0].where, { studentId: { in: ["student"] }, conselho: { turmaId: { in: ["turma"] }, periodKey: "TRIMESTRAL-I" } });
    const response = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ preview: true, reportType: "TRIMESTER_BULLETIN", periodKey: "2026-04-01|2026-04-30", turmaIds: ["turma"], studentIds: ["student"] }) }));
    const text = JSON.parse(Buffer.from(await response.arrayBuffer()).toString()).join(" ");
    assert.ok(text.includes("Nota do segundo trimestre"));
    assert.ok(!text.includes("Nota privada de Ana"));
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("blank council notes do not make a bulletin sendable", async () => {
  const { state, post, student } = setup([]);
  student.grades = []; student.absences = [];
  state.councilNotes = [{ studentId: "student", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-I", observacao: "  \n " }];
  const oldKey = process.env.RESEND_API_KEY; const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key"; process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"] }) }));
    assert.equal(response.status, 409);
    assert.equal(state.emails.length, 0);
    assert.match((await response.json()).error, /Não existem classificações/);
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("batch bulletin sending loads council notes once and attaches only each student's note", async () => {
  const { state, post, student, sibling } = setup([], true);
  student.absences = []; sibling.absences = [];
  for (const recipient of [student, sibling]) recipient.grades.push(
    { subject: "Matemática", value: 13, term: "Trimestral:I", assessmentType: "NPP", trimester: "I", createdAt: new Date("2025-11-01T00:00:00Z") },
    { subject: "Matemática", value: 15, term: "Trimestral:I", assessmentType: "NPT", trimester: "I", createdAt: new Date("2025-11-02T00:00:00Z") },
  );
  state.councilNotes = [
    { studentId: "student", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-I", observacao: "Segredo Ana" },
    { studentId: "sibling", conselho: { turmaId: "turma" }, periodKey: "TRIMESTRAL-I", observacao: "Segredo Bruno" },
  ];
  const oldKey = process.env.RESEND_API_KEY; const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key"; process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const response = await post(new Request("http://localhost/api/admin/reports", { method: "POST", body: JSON.stringify({ reportType: "TRIMESTER_BULLETIN", periodKey: "2025-12-01|2025-12-31", turmaIds: ["turma"] }) }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).sent, 2);
    assert.equal(state.councilQueries.length, 1);
    for (const [email, own, other] of [["maria@escola.ao", "Segredo Ana", "Segredo Bruno"], ["jose@escola.ao", "Segredo Bruno", "Segredo Ana"]]) {
      const text = JSON.parse(state.emails.find((item) => item.to === email).attachments[0].content.toString()).join(" ");
      assert.ok(text.includes(own));
      assert.ok(!text.includes(other));
    }
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});

test("bulletin previews and emails use exactly the last monthly report's behavior, without falling back", async () => {
  const observations = [
    observation("2025-10-31T00:00:00Z", "Comportamento anterior"),
    observation("2025-11-01T00:00:00Z", "Bom"),
    observation("2025-11-20T00:00:00Z", "Muito bom"),
    observation("2025-11-28T00:00:00Z", "  "),
    observation("2025-12-01T00:00:00Z", "Mês seguinte"),
    observation("2026-02-20T00:00:00Z", "Não deve transitar"),
    observation("2026-03-10T00:00:00Z", "  "),
  ];
  const { state, post } = setup(observations);
  const oldKey = process.env.RESEND_API_KEY;
  const oldFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = "mock-key";
  process.env.RESEND_FROM_EMAIL = "reports@escola.ao";
  try {
    const render = async (periodKey, reportType, preview = true) => {
      const response = await post(new Request("http://localhost/api/admin/reports", {
        method: "POST",
        body: JSON.stringify({ preview, periodKey, reportType, turmaIds: ["turma"], studentIds: ["student"], parentIds: ["parent"] }),
      }));
      assert.equal(response.status, 200);
      const pdf = preview ? Buffer.from(await response.arrayBuffer()) : state.emails.at(-1).attachments[0].content;
      return JSON.parse(pdf.toString());
    };
    const monthly = await render("2025-11-01|2025-11-30", "MONTHLY");
    const monthIndex = monthly.indexOf("COMPORTAMENTO");
    assert.ok(monthIndex >= 0);
    assert.equal(monthly[monthIndex + 1], "Muito bom");
    for (const preview of [true, false]) {
      const bulletin = await render("2025-12-01|2025-12-31", "TRIMESTER_BULLETIN", preview);
      assert.equal(bulletin[bulletin.indexOf("COMPORTAMENTO") + 1], monthly[monthIndex + 1]);
    }
    const blankMonthly = await render("2026-03-01|2026-03-31", "MONTHLY");
    assert.equal(blankMonthly.indexOf("COMPORTAMENTO"), -1);
    const blankBulletin = await render("2026-04-01|2026-04-30", "TRIMESTER_BULLETIN");
    assert.equal(blankBulletin[blankBulletin.indexOf("COMPORTAMENTO") + 1], "—");
  } finally {
    if (oldKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.RESEND_FROM_EMAIL; else process.env.RESEND_FROM_EMAIL = oldFrom;
  }
});