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
  "report-observations", "monthly-report-data", "weekly-coordination", "monthly-grade-color", "email-address",
].map((name) => [`@/lib/${name}`, loadTypeScript(path.join(root, `src/lib/${name}.ts`))]));

function observation(date, behavior, teacherObservation = "") {
  return { weekStart: new Date(date), weekEnd: new Date(date), behavior, teacherObservation };
}

function setup(observations) {
  const state = { queries: [], emails: [], deliveries: [], documents: [] };
  const student = {
    id: "student", name: "Ana Silva", active: true, avatarUrl: null,
    parents: [{ id: "parent", name: "Maria Silva", email: "maria@escola.ao", phone: null }],
    grades: [], absences: [],
  };
  const turma = { id: "turma", name: "10 A", gradeScale: 20, coordinator: { name: "Professor" }, teacherAssignments: [] };
  const prisma = {
    turma: { findMany: async (query) => {
      state.queries.push(query);
      if (query.select) return [{ id: turma.id }];
      // Simulate the nested Prisma date filter, rather than returning pre-filtered fixtures.
      const { gte, lt } = query.include.students.include.weeklyObservations.where.weekStart;
      const weeklyObservations = observations.filter(({ weekStart }) => weekStart >= gte && weekStart < lt)
        .sort((a, b) => a.weekStart - b.weekStart);
      return [{ ...turma, students: [{ ...student, weeklyObservations }] }];
    } },
    school: { findUnique: async () => ({ isActive: true, reportsEnabled: true }) },
    reportDelivery: { upsert: async (args) => { state.deliveries.push(args); } },
  };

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
    addImage() { return this; }
    addPage() { return this; }
  }
  const mocks = {
    ...realHelpers,
    "next/server": { NextResponse: Object.assign(class extends Response {}, { json: (body, init) => Response.json(body, init) }) },
    "node:fs/promises": { readFile: async () => { throw new Error("No image assets in test"); } },
    "@prisma/client": { PrismaClient: class { constructor() { return prisma; } } },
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
      school: { id: "school", name: "Escola", reportsEnabled: true, logoUrl: null, address: null, website: null, reportEmailTemplate: null },
    }) },
    "@/lib/academic-year-closures": { isAcademicYearClosed: async () => false, ACADEMIC_YEAR_CLOSED_MESSAGE: "Ano fechado" },
    "@/lib/proofread-observation": { proofreadCoordinatorObservation: async (text) => text },
    "@/lib/school-report-email": { makeSchoolWebsiteQrTarget: () => null },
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
  return { state, post };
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