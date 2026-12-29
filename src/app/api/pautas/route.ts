import { NextRequest, NextResponse } from "next/server";
import { PautaAvaliacaoFinalTipo, PautaEpocaExame, PautaTipoExame, PrismaClient } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { studentRosterOrderBy } from "@/lib/student-roster-order";
import { avaliarTransicao, calcularCFC, calcularMediasMensaisAC1, calcularNotasTrimestrais, calcularPautaDisciplina, type ClassePauta, type Exame, type FaseAvaliacao, type MatrizCurricular } from "@/lib/pauta-calculator";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { generatePautaPdf, generatePautaXlsx, type PautaPaperSize, type PautaReportType } from "@/lib/pauta-export";
import { trimesterCalendarBounds } from "@/lib/trimester-periods";
import { generateStudentTrimesterBulletinPdf } from "@/lib/student-trimester-bulletin";
import { lastTrimesterMonthBehavior } from "@/lib/report-observations";
import { loadCircularAvatarDataUrl } from "@/lib/report-avatar";
import { loadPautaSignatureStamp } from "@/lib/pauta-signature-stamp";
import { getGradePeriodClosureError, getGradeTrimesterMonths } from "@/lib/grade-period-closures";
import { loadTurmaDocumentLogo } from "@/lib/turma-documents-pdf";
import { makeSchoolWebsiteQrTarget } from "@/lib/school-report-email";
import QRCode from "qrcode";

const prisma = new PrismaClient();
const roles = ["ADMIN", "DIRECCAO"];

async function getAccess() {
  const session = await auth();
  if (!session?.user?.id) return { response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) } as const;
  const school = await getSchoolContext(session.user.id);
  if (!school || !roles.includes(school.role)) return { response: NextResponse.json({ error: "Acesso reservado à Administração e à Direção." }, { status: 403 }) } as const;
  return { userId: session.user.id, school } as const;
}

function isClasse(value: unknown): value is ClassePauta {
  return value === 10 || value === 11 || value === 12 || value === 13;
}

function isGrade(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 20;
}

type SubjectConfigInput = {
  disciplina: string;
  componente: "SOCIOCULTURAL" | "CIENTIFICA" | "TECNICA_PRATICA";
  isNuclear: boolean;
  temExameFinal: boolean;
  tipoExame: "NENHUM" | "ESCRITO" | "PRATICO" | "COMBINADO";
  pesoExameEscrito: number;
  pesoExamePratico: number;
  limiteFaltas?: number | null;
};

function isSubjectConfig(value: unknown, subjectNames: Set<string>): value is SubjectConfigInput {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const validComponents = ["SOCIOCULTURAL", "CIENTIFICA", "TECNICA_PRATICA"];
  const validExamTypes = ["NENHUM", "ESCRITO", "PRATICO", "COMBINADO"];
  return typeof item.disciplina === "string" && subjectNames.has(item.disciplina)
    && typeof item.componente === "string" && validComponents.includes(item.componente)
    && typeof item.isNuclear === "boolean" && typeof item.temExameFinal === "boolean"
    && typeof item.tipoExame === "string" && validExamTypes.includes(item.tipoExame)
    && typeof item.pesoExameEscrito === "number" && Number.isFinite(item.pesoExameEscrito) && item.pesoExameEscrito >= 0 && item.pesoExameEscrito <= 1
    && typeof item.pesoExamePratico === "number" && Number.isFinite(item.pesoExamePratico) && item.pesoExamePratico >= 0 && item.pesoExamePratico <= 1
    && Math.abs(item.pesoExameEscrito + item.pesoExamePratico - 1) <= 0.0001
    && (!item.temExameFinal || item.tipoExame !== "NENHUM")
    && (item.limiteFaltas == null || Number.isInteger(item.limiteFaltas) && Number(item.limiteFaltas) >= 0);
}

type PautaTurma = NonNullable<Awaited<ReturnType<typeof findTurma>>>;
type PautaMatrix = NonNullable<PautaTurma["matrizCurricular"]>;

function mapMatriz(matriz: PautaMatrix): MatrizCurricular {
  return {
    curso: matriz.curso,
    classe: matriz.classe as ClassePauta,
    pesoCurricular: matriz.pesoCurricular,
    pesoEstagio: matriz.pesoEstagio,
    pesoPAP: matriz.pesoPAP,
    exameRecursoDirecto: matriz.exameRecursoDirecto,
    limiteFaltasTotal: matriz.limiteFaltasTotal,
    disciplinas: matriz.disciplinas.map((entry) => ({ disciplina: entry.disciplina, componente: entry.componente, isNuclear: entry.isNuclear, temExameFinal: entry.temExameFinal, tipoExame: entry.tipoExame, pesoExameEscrito: entry.pesoExameEscrito, pesoExamePratico: entry.pesoExamePratico })),
  };
}

async function findTurma(turmaId: string, userId: string, schoolId: string, academicYear: string, role: string) {
  return prisma.turma.findFirst({
    where: { id: turmaId, schoolId, academicYear, ...(role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId } } } } : {}) },
    select: {
      id: true, name: true, educationType: true, isInternship: true, gradeScale: true,
      coordinator: { select: { name: true } },
      teacherAssignments: {
        where: { isMain: true, teacher: { user: { schoolMemberships: { some: { schoolId, role: "COORDENADOR" } } } } },
        select: { teacher: { select: { name: true } } },
        take: 1,
      },
      matrizCurricular: { include: { disciplinas: { orderBy: { disciplina: "asc" }, include: { exames: true } } } },
      subjects: { orderBy: { name: "asc" }, select: { name: true } },
      students: { orderBy: studentRosterOrderBy, select: { id: true, name: true, active: true, avatarUrl: true, grades: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, subject: true, value: true, term: true, assessmentType: true, trimester: true, createdAt: true } }, absences: { where: { justified: false }, select: { subject: true } }, examesPauta: { where: { epoca: { in: [PautaEpocaExame.ORDINARIA, PautaEpocaExame.RECURSO] } }, select: { id: true, studentId: true, epoca: true, nota: true, notaEscrita: true, notaPratica: true, matrizDisciplinaId: true } }, avaliacoesPauta: { select: { matrizDisciplinaId: true, mac1: true, npt1: true, mac2: true, npt2: true, mac3: true, npt3: true } }, notasConclusaoPauta: { select: { tipo: true, valor: true } } } },
    },
  });
}

function computePauta(turma: PautaTurma, fase: FaseAvaliacao, trimester: "I" | "II" | "III" = "I", academicYear = DEFAULT_ACADEMIC_YEAR) {
  const matrix = turma.matrizCurricular;
  if (!matrix) return null;
  const activeSubjectNames = new Set(turma.subjects.map((subject) => subject.name.trim().toLocaleLowerCase("pt-AO")));
  const activeDisciplines = matrix.disciplinas.filter((discipline) => activeSubjectNames.has(discipline.disciplina.trim().toLocaleLowerCase("pt-AO")));
  const config = mapMatriz({ ...matrix, disciplinas: activeDisciplines });
  const students = turma.students.map((student) => {
    const subjects = matrix.disciplinas.map((subjectConfig) => {
      const grades = student.grades.filter((grade) => grade.subject === subjectConfig.disciplina);
      const savedAssessment = student.avaliacoesPauta.find((item) => item.matrizDisciplinaId === subjectConfig.id);
      const { avaliacoes: assessment, npp, ac1, ac2 } = calcularNotasTrimestrais(grades, academicYear, trimester, turma.educationType, savedAssessment);
      const ordinary = fase === "ANTES_EXAMES" ? undefined : student.examesPauta.find((exam) => exam.matrizDisciplinaId === subjectConfig.id && exam.epoca === PautaEpocaExame.ORDINARIA);
      const resource = fase === "APOS_EXAMES_RECURSO" ? student.examesPauta.find((exam) => exam.matrizDisciplinaId === subjectConfig.id && exam.epoca === PautaEpocaExame.RECURSO) : undefined;
      const examData = (exam: typeof ordinary): Exame | null => exam ? { tipo: subjectConfig.tipoExame, nota: exam.nota, notaEscrita: exam.notaEscrita, notaPratica: exam.notaPratica, pesoEscrito: subjectConfig.pesoExameEscrito, pesoPratico: subjectConfig.pesoExamePratico } : null;
      const absenceCount = student.absences.filter((absence) => absence.subject === subjectConfig.disciplina).length;
      const result = calcularPautaDisciplina({ disciplina: subjectConfig.disciplina, matriz: { disciplina: subjectConfig.disciplina, componente: subjectConfig.componente, isNuclear: subjectConfig.isNuclear, temExameFinal: subjectConfig.temExameFinal, tipoExame: subjectConfig.tipoExame, pesoExameEscrito: subjectConfig.pesoExameEscrito, pesoExamePratico: subjectConfig.pesoExamePratico }, avaliacoes: assessment, classe: config.classe, educationType: turma.educationType, usarNPT3: turma.educationType === "ENSINO_GERAL", exame: examData(ordinary), exameRecurso: examData(resource), exameRecursoDirecto: config.exameRecursoDirecto, faltasInjustificadas: absenceCount, limiteFaltas: subjectConfig.limiteFaltas });
      return { ...result, componente: subjectConfig.componente, npp, ac1, ac2, exameOrdinario: examData(ordinary), exameRecurso: examData(resource), faltasInjustificadas: absenceCount };
    });
    const finalGrades = student.notasConclusaoPauta;
    const mediaGlobal10a12 = finalGrades.find((grade) => grade.tipo === PautaAvaliacaoFinalTipo.MEDIA_GLOBAL_10_12)?.valor ?? null;
    const nec = finalGrades.find((grade) => grade.tipo === PautaAvaliacaoFinalTipo.NEC)?.valor ?? null;
    const npap = finalGrades.find((grade) => grade.tipo === PautaAvaliacaoFinalTipo.NPAP)?.valor ?? null;
    const cfc = matrix.classe === 13 && mediaGlobal10a12 !== null && nec !== null && npap !== null ? calcularCFC({ mediaGlobal10a12, nec, npap, pesoCurricular: config.pesoCurricular, pesoEstagio: config.pesoEstagio, pesoPAP: config.pesoPAP }) : null;
    const negatives = subjects.filter((subject) => subject.mfd !== null && subject.mfd < 10);
    const eligible = subjects.filter((subject) => subject.admitidoExame).length;
    const totalAbsences = student.absences.length;
    const situation = matrix.classe === 13 ? (cfc !== null && cfc >= 10 ? "CONCLUIDO" : "NAO_TRANSITA") : (fase !== "ANTES_EXAMES" && subjects.some((subject) => subject.mfd === null) ? "NAO_TRANSITA" : avaliarTransicao({ classe: config.classe, faltasInjustificadas: totalAbsences, limiteFaltas: matrix.limiteFaltasTotal, nec, npap, mediaGlobal10a12, pesoCurricular: config.pesoCurricular, pesoEstagio: config.pesoEstagio, pesoPAP: config.pesoPAP, classificacaoFinalCurso: cfc }, subjects.map((subject) => ({ mfd: subject.mfd, mt3: subject.mt3, isNuclear: subject.isNuclear, temExameFinal: subject.temExameFinal, faltasInjustificadas: subject.faltasInjustificadas, limiteFaltas: matrix.disciplinas.find((entry) => entry.disciplina === subject.disciplina)?.limiteFaltas })), fase));
    const trimesterSourceGrades = student.grades.filter((grade) => {
      if (grade.assessmentType === null) {
        const match = /^Semanal:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(grade.term);
        if (!match) return false;
        const bounds = trimesterCalendarBounds(academicYear, trimester);
        const start = new Date(`${match[1]}T00:00:00.000Z`);
        const end = new Date(`${match[2]}T00:00:00.000Z`);
        return start >= bounds.start && end < bounds.endExclusive;
      }
      return grade.trimester === trimester && ["AC2", "NPP", "NPT"].includes(grade.assessmentType);
    }).map((grade) => ({ id: grade.id, subject: grade.subject, value: Number(grade.value), term: grade.term, assessmentType: grade.assessmentType, trimester: grade.trimester, createdAt: grade.createdAt }));
    return { id: student.id, name: student.name, active: student.active, avatarUrl: student.avatarUrl, subjects, sourceGrades: trimesterSourceGrades, negativeCount: negatives.length, nuclearNegativeCount: negatives.filter((subject) => subject.isNuclear).length, examEligibleCount: eligible, situation, mediaGlobal10a12, nec, npap, cfc };
  });
  return { matrix: { ...config, signatureStampUrl: matrix.signatureStampUrl }, students, coordinatorName: turma.teacherAssignments[0]?.teacher.name ?? turma.coordinator?.name ?? null };
}

export async function GET(request: NextRequest) {
  const access = await getAccess();
  if ("response" in access) return access.response;
  const turmaId = request.nextUrl.searchParams.get("turmaId") ?? "";
  const phaseParam = request.nextUrl.searchParams.get("fase") ?? "ANTES_EXAMES";
  const fase: FaseAvaliacao = ["ANTES_EXAMES", "APOS_EXAMES_ORDINARIOS", "APOS_EXAMES_RECURSO"].includes(phaseParam) ? phaseParam as FaseAvaliacao : "ANTES_EXAMES";
  const format = request.nextUrl.searchParams.get("format");
  const reportTypeParam = request.nextUrl.searchParams.get("reportType") ?? "FINAL";
  const reportType: PautaReportType = reportTypeParam === "TRIMESTRAL" ? "TRIMESTRAL" : "FINAL";
  const trimesterParam = request.nextUrl.searchParams.get("trimester") ?? "I";
  if (format === "boletim" && !["I", "II", "III"].includes(trimesterParam)) return NextResponse.json({ error: "Selecione um trimestre válido para o boletim." }, { status: 400 });
  const trimester: "I" | "II" | "III" = ["I", "II", "III"].includes(trimesterParam) ? trimesterParam as "I" | "II" | "III" : "I";
  const paperSizeParam = (request.nextUrl.searchParams.get("paperSize") ?? "a3").toLowerCase();
  const paperSize: PautaPaperSize = ["a2", "a3", "a4"].includes(paperSizeParam) ? paperSizeParam as PautaPaperSize : "a3";
  if (!turmaId) return NextResponse.json({ error: "Selecione uma turma." }, { status: 400 });
  const turma = await findTurma(turmaId, access.userId, access.school.schoolId, access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR, access.school.role);
  if (!turma) return NextResponse.json({ error: "Turma não encontrada ou sem permissão." }, { status: 404 });
  if (format === "boletim") {
    if (!turma.matrizCurricular || ![10, 11, 12].includes(turma.matrizCurricular.classe)) return NextResponse.json({ error: "Configure a matriz curricular de uma classe trimestral antes de exportar o boletim." }, { status: 409 });
    const academicYear = access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR;
    const bounds = trimesterCalendarBounds(academicYear, trimester);
    const studentIds = turma.students.map((student) => student.id);
    const [absences, observations, councilNotes] = studentIds.length ? await Promise.all([
      prisma.absence.findMany({
        where: { studentId: { in: studentIds }, dia: { gte: bounds.start, lt: bounds.endExclusive } },
        select: { studentId: true, subject: true, dia: true, tempo: true, faultType: true, justified: true },
        orderBy: [{ dia: "asc" }, { tempo: "asc" }],
      }),
      prisma.studentWeeklyObservation.findMany({
        where: { studentId: { in: studentIds }, weekStart: { gte: bounds.start, lt: bounds.endExclusive } },
        select: { studentId: true, weekStart: true, weekEnd: true, teacherObservation: true, behavior: true },
        orderBy: { weekStart: "asc" },
      }),
      prisma.conselhoNotaAluno.findMany({
        where: { studentId: { in: studentIds }, conselho: { turmaId: turma.id, periodKey: `TRIMESTRAL-${trimester}` } },
        select: { studentId: true, observacao: true },
      }),
    ]) : [[], [], []];
    const absencesByStudent = new Map<string, typeof absences>();
    for (const absence of absences) absencesByStudent.set(absence.studentId, [...(absencesByStudent.get(absence.studentId) ?? []), absence]);
    const observationsByStudent = new Map<string, typeof observations>();
    for (const observation of observations) observationsByStudent.set(observation.studentId, [...(observationsByStudent.get(observation.studentId) ?? []), observation]);
    const councilNotesByStudent = new Map(councilNotes.map((note) => [note.studentId, note.observacao]));
    const pauta = computePauta(turma, "ANTES_EXAMES", trimester, academicYear);
    if (!pauta) return NextResponse.json({ error: "Configure a matriz curricular antes de exportar o boletim." }, { status: 409 });
    const activeStudents = pauta.students.filter((student) => student.active);
    if (!activeStudents.length) return NextResponse.json({ error: "Não existem alunos activos para emitir boletins." }, { status: 404 });
    let signatureStamp;
    try { signatureStamp = await loadPautaSignatureStamp(turma.matrizCurricular.signatureStampUrl, access.school.schoolId, turma.id); }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível carregar a assinatura." }, { status: 502 }); }
    const [schoolLogo, schoolQrCode] = await Promise.all([
      loadTurmaDocumentLogo(access.school.school),
      (() => {
        const target = makeSchoolWebsiteQrTarget(access.school.school.website);
        return target ? QRCode.toDataURL(target, { errorCorrectionLevel: "M", margin: 1, width: 256, type: "image/png" }).catch(() => null) : null;
      })(),
    ]);
    const merged = await PDFDocument.create();
    for (const student of activeStudents) {
      const sourceGrades = turma.students.find((entry) => entry.id === student.id)?.grades ?? [];
      const bytes = generateStudentTrimesterBulletinPdf({
        schoolName: access.school.school.name,
        schoolAddress: access.school.school.address,
        schoolWebsite: access.school.school.website,
        academicYear,
        turmaName: turma.name,
        studentName: student.name,
        educationType: turma.educationType,
        gradeScale: turma.gradeScale,
        trimester,
        start: bounds.start,
        end: new Date(bounds.endExclusive.getTime() - 1),
        grades: student.subjects.map((subject) => ({ disciplina: subject.disciplina, componente: subject.componente, mac: subject[`mac${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}` as "mac1" | "mac2" | "mac3"], npp: subject.npp, ac2: subject.ac2, npt: subject[`npt${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}` as "npt1" | "npt2" | "npt3"], mt: subject[`mt${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}` as "mt1" | "mt2" | "mt3"], monthlyAc1: calcularMediasMensaisAC1(sourceGrades.filter((grade) => grade.subject === subject.disciplina), bounds.start) })),
        absences: (absencesByStudent.get(student.id) ?? []).map(({ dia, subject, tempo, faultType, justified }) => ({ dia, subject, tempo, faultType, justified })),
        weeklyObservations: observationsByStudent.get(student.id) ?? [],
        councilNote: councilNotesByStudent.get(student.id),
        behavior: lastTrimesterMonthBehavior(observationsByStudent.get(student.id) ?? [], bounds.endExclusive),
        avatar: await loadCircularAvatarDataUrl(student.avatarUrl),
        signatureStamp,
        logo: schoolLogo ? { data: schoolLogo, format: "PNG" as const } : null,
        qrCode: schoolQrCode ? { data: schoolQrCode, format: "PNG" as const } : null,
      });
      const pdf = await PDFDocument.load(bytes);
      for (const page of await merged.copyPages(pdf, pdf.getPageIndices())) merged.addPage(page);
    }
    const bytes = await merged.save();
    const filename = `boletim-trimestral-${trimester.toLowerCase()}-${turma.name.toLocaleLowerCase().replace(/[^\p{L}\p{N}-]+/gu, "-")}.pdf`;
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  }
  const pauta = computePauta(turma, fase, trimester, access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR);
  if (format === "pdf" || format === "xlsx") {
    if (!pauta) return NextResponse.json({ error: "Configure a matriz curricular antes de exportar a pauta." }, { status: 409 });
    const trimesterIndex = trimester === "I" ? "1" : trimester === "II" ? "2" : "3";
    const exportData = {
      schoolName: access.school.school.name,
      schoolAddress: access.school.school.address,
      turmaName: turma.name,
      academicYear: access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR,
      curso: pauta.matrix.curso,
      classe: pauta.matrix.classe,
      gradeScale: turma.gradeScale,
      educationType: turma.educationType,
      reportType,
      trimester,
      phase: fase,
      paperSize,
      disciplinas: pauta.matrix.disciplinas.map((subject) => ({ disciplina: subject.disciplina, componente: subject.componente })),
      students: pauta.students.map((student) => ({
        name: student.name,
        active: student.active,
        situation: student.situation,
        negativeCount: student.negativeCount,
        cfc: student.cfc,
        comportamento: reportType === "TRIMESTRAL" && student.subjects.every((subject) => subject[`mac${trimesterIndex}` as "mac1" | "mac2" | "mac3"] == null && subject[`npt${trimesterIndex}` as "npt1" | "npt2" | "npt3"] == null && (turma.educationType === "ENSINO_GERAL" ? subject.ac2 == null : subject.npp == null)) ? "S.E.A." : "",
        subjects: student.subjects.map((subject) => ({
          disciplina: subject.disciplina,
          componente: subject.componente,
          npp: subject.npp,
          ac1: subject.ac1,
          ac2: subject.ac2,
          mac: subject[`mac${trimesterIndex}` as "mac1" | "mac2" | "mac3"],
          npt: subject[`npt${trimesterIndex}` as "npt1" | "npt2" | "npt3"],
          mt: subject[`mt${trimesterIndex}` as "mt1" | "mt2" | "mt3"],
          mfd: subject.mfd,
        })),
      })),
    };
    const pdfBranding = format === "pdf" ? await Promise.all([
      loadTurmaDocumentLogo(access.school.school),
      (() => {
        const target = makeSchoolWebsiteQrTarget(access.school.school.website);
        return target ? QRCode.toDataURL(target, { errorCorrectionLevel: "M", margin: 1, width: 256, type: "image/png" }).catch(() => null) : null;
      })(),
    ]) : [null, null];
    const bytes = format === "pdf"
      ? generatePautaPdf({ ...exportData, schoolLogo: pdfBranding[0], schoolQrCode: pdfBranding[1] })
      : generatePautaXlsx(exportData);
    const filename = `pauta-${reportType.toLocaleLowerCase()}-${turma.name.toLocaleLowerCase().replace(/[^\p{L}\p{N}-]+/gu, "-")}${reportType === "TRIMESTRAL" ? `-${trimester.toLowerCase()}` : ""}.${format}`;
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  }
  return NextResponse.json({ turma: { id: turma.id, name: turma.name, educationType: turma.educationType, isInternship: turma.isInternship }, subjects: turma.subjects.map((subject) => subject.name), pauta }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  const access = await getAccess();
  if ("response" in access) return access.response;
  if (access.school.role !== "ADMIN") return NextResponse.json({ error: "Apenas administradores podem configurar matrizes e registar classificações." }, { status: 403 });
  try {
    const body = await request.json();
    const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
    const action = body.action;
    const turma = turmaId ? await findTurma(turmaId, access.userId, access.school.schoolId, access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR, access.school.role) : null;
    if (!turma) return NextResponse.json({ error: "Turma não encontrada." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, access.school.schoolId, turmaId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    if (action === "save-matrix") {
      const { curso, classe, disciplinas, pesoCurricular = 0.5, pesoEstagio = 0.2, pesoPAP = 0.3, exameRecursoDirecto = false, limiteFaltasTotal = null } = body;
      if (typeof curso !== "string" || !curso.trim() || !isClasse(classe) || !Array.isArray(disciplinas) || disciplinas.length > 200) return NextResponse.json({ error: "Informe curso, classe e disciplinas válidos." }, { status: 400 });
      const validSubjects = new Set(turma.subjects.map((subject) => subject.name));
      const cleanSubjects = (disciplinas as unknown[]).filter((item) => isSubjectConfig(item, validSubjects));
      if (cleanSubjects.length !== disciplinas.length || new Set(cleanSubjects.map((item) => item.disciplina)).size !== cleanSubjects.length || cleanSubjects.length !== validSubjects.size) return NextResponse.json({ error: "Configure cada disciplina da turma uma única vez, com pesos e regras válidos." }, { status: 400 });
      if (![pesoCurricular, pesoEstagio, pesoPAP].every((weight) => Number.isFinite(weight) && weight >= 0) || Math.abs(pesoCurricular + pesoEstagio + pesoPAP - 1) > 0.0001 || (limiteFaltasTotal !== null && (!Number.isInteger(limiteFaltasTotal) || limiteFaltasTotal < 0))) return NextResponse.json({ error: "Os pesos de conclusão e o limite de faltas são inválidos." }, { status: 400 });
      const matriz = await prisma.matrizCurricular.upsert({
        where: { turmaId },
        create: { turmaId, curso: curso.trim(), classe, pesoCurricular, pesoEstagio, pesoPAP, exameRecursoDirecto: Boolean(exameRecursoDirecto), limiteFaltasTotal },
        update: { curso: curso.trim(), classe, pesoCurricular, pesoEstagio, pesoPAP, exameRecursoDirecto: Boolean(exameRecursoDirecto), limiteFaltasTotal },
      });
      await prisma.$transaction(async (tx) => {
        for (const item of cleanSubjects) {
          await tx.matrizDisciplina.upsert({
            where: { matrizId_disciplina: { matrizId: matriz.id, disciplina: item.disciplina } },
            create: { matrizId: matriz.id, disciplina: item.disciplina, componente: item.componente, isNuclear: item.isNuclear, temExameFinal: item.temExameFinal, tipoExame: item.tipoExame, pesoExameEscrito: item.pesoExameEscrito, pesoExamePratico: item.pesoExamePratico, limiteFaltas: item.limiteFaltas ?? null },
            update: { componente: item.componente, isNuclear: item.isNuclear, temExameFinal: item.temExameFinal, tipoExame: item.tipoExame, pesoExameEscrito: item.pesoExameEscrito, pesoExamePratico: item.pesoExamePratico, limiteFaltas: item.limiteFaltas ?? null },
          });
        }
      });
      if (matriz.classe === 13) await prisma.turma.update({ where: { id: turmaId }, data: { isInternship: true } });
      return NextResponse.json({ success: true });
    }

    if (action === "save-trimester") {
      const studentId = typeof body.studentId === "string" ? body.studentId : "";
      const subject = typeof body.subject === "string" ? body.subject : "";
      const config = turma.matrizCurricular?.disciplinas.find((item) => item.disciplina === subject);
      const student = await prisma.student.findFirst({ where: { id: studentId, turmaId, active: true }, select: { id: true } });
      if (!config || !student || !turma.matrizCurricular || ![10, 11, 12].includes(turma.matrizCurricular.classe)) return NextResponse.json({ error: "Aluno, disciplina ou classe inválidos para avaliações trimestrais." }, { status: 400 });
      const assessment = body.assessment ?? {};
      if (!assessment || typeof assessment !== "object" || Array.isArray(assessment)) return NextResponse.json({ error: "Informe as avaliações trimestrais num formato válido." }, { status: 400 });
      const fields = ["mac1", "npt1", "mac2", "npt2", "mac3", "npt3"] as const;
      const values = Object.fromEntries(fields.map((field) => [field, assessment[field] == null || assessment[field] === "" ? null : typeof assessment[field] === "number" ? Math.round((assessment[field] + Number.EPSILON) * 100) / 100 : assessment[field]])) as Record<(typeof fields)[number], number | null>;
      if (fields.some((field) => values[field] !== null && !isGrade(values[field]))) return NextResponse.json({ error: "As notas trimestrais devem estar entre 0 e 20." }, { status: 400 });
      if (turma.educationType === "ENSINO_TECNICO" && turma.matrizCurricular.classe === 12 && config.temExameFinal && values.npt3 !== null) return NextResponse.json({ error: "As disciplinas com exame na 12.ª classe do ensino técnico não têm NPT3." }, { status: 400 });
      const academicYear = access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR;
      const trimesterFields = [
        { trimester: "I", mac: values.mac1, npt: values.npt1 },
        { trimester: "II", mac: values.mac2, npt: values.npt2 },
        { trimester: "III", mac: values.mac3, npt: values.npt3 },
      ] as const;
      for (const entry of trimesterFields) {
        if (entry.mac !== null) {
          for (const periodKey of getGradeTrimesterMonths(academicYear, entry.trimester)) {
            const closureError = await getGradePeriodClosureError(prisma, turmaId, { periodType: "MONTHLY", periodKey, assessmentType: "AC1" });
            if (closureError) return NextResponse.json({ error: closureError }, { status: 403 });
          }
          const continuousAssessment = turma.educationType === "ENSINO_GERAL" ? "AC2" : turma.educationType === "ENSINO_TECNICO" ? "NPP" : null;
          if (continuousAssessment) {
            const closureError = await getGradePeriodClosureError(prisma, turmaId, { periodType: "TRIMESTER", periodKey: entry.trimester, assessmentType: continuousAssessment });
            if (closureError) return NextResponse.json({ error: closureError }, { status: 403 });
          }
        }
        if (entry.npt !== null) {
          const closureError = await getGradePeriodClosureError(prisma, turmaId, { periodType: "TRIMESTER", periodKey: entry.trimester, assessmentType: "NPT" });
          if (closureError) return NextResponse.json({ error: closureError }, { status: 403 });
        }
      }
      const saved = await prisma.pautaAvaliacaoTrimestral.upsert({ where: { matrizDisciplinaId_studentId: { matrizDisciplinaId: config.id, studentId } }, create: { matrizDisciplinaId: config.id, studentId, ...values }, update: values });
      return NextResponse.json({ success: true, id: saved.id });
    }

    if (action === "save-exam") {
      const studentId = typeof body.studentId === "string" ? body.studentId : "";
      const subject = typeof body.subject === "string" ? body.subject : "";
      const epocaValue = body.epoca;
      const epoca = typeof epocaValue === "string" && Object.values(PautaEpocaExame).includes(epocaValue as PautaEpocaExame) ? epocaValue as PautaEpocaExame : null;
      const config = turma.matrizCurricular?.disciplinas.find((item) => item.disciplina === subject);
      const student = await prisma.student.findFirst({ where: { id: studentId, turmaId, active: true }, select: { id: true, examesPauta: { where: { epoca: PautaEpocaExame.ORDINARIA }, select: { matrizDisciplinaId: true } } } });
      if (!config || !student || !turma.matrizCurricular || !config.temExameFinal || turma.matrizCurricular.classe !== 12 || epoca === null) return NextResponse.json({ error: "Disciplina, aluno ou época de exame inválidos." }, { status: 400 });
      const currentPauta = computePauta(turma, "APOS_EXAMES_ORDINARIOS", "I", access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR);
      const currentStudent = currentPauta?.students.find((entry) => entry.id === studentId);
      const currentSubject = currentStudent?.subjects.find((entry) => entry.disciplina === subject);
      if (epoca === PautaEpocaExame.ORDINARIA && !currentSubject?.admitidoExame) return NextResponse.json({ error: "O aluno não cumpre o requisito MT3 ≥ 7 ou está reprovado por faltas." }, { status: 400 });
      const missingOrdinaryExam = currentStudent?.subjects.some((item) => {
        const subjectConfig = turma.matrizCurricular?.disciplinas.find((entry) => entry.disciplina === item.disciplina);
        return item.mfd === null || (subjectConfig?.temExameFinal && item.admitidoExame && !student.examesPauta.some((examRecord) => examRecord.matrizDisciplinaId === subjectConfig.id));
      });
      if (epoca === PautaEpocaExame.RECURSO && (!currentStudent || missingOrdinaryExam || currentStudent.negativeCount > 2 || currentSubject?.mfd == null || currentSubject.mfd >= 10 || !student.examesPauta.some((item) => item.matrizDisciplinaId === config.id))) return NextResponse.json({ error: "O aluno não reúne os requisitos para exame de recurso." }, { status: 400 });
      const exam = body.exam ?? {};
      const gradeValues = [exam.nota, exam.notaEscrita, exam.notaPratica].filter((value: unknown) => value !== undefined && value !== null);
      if (gradeValues.some((value: unknown) => !isGrade(value))) return NextResponse.json({ error: "As notas de exame devem estar entre 0 e 20." }, { status: 400 });
      if (config.tipoExame === PautaTipoExame.COMBINADO ? (!isGrade(exam.notaEscrita) || !isGrade(exam.notaPratica)) : !isGrade(exam.nota)) return NextResponse.json({ error: "Preencha as notas conforme o tipo de exame configurado." }, { status: 400 });
      const saved = await prisma.examePauta.upsert({ where: { matrizDisciplinaId_studentId_epoca: { matrizDisciplinaId: config.id, studentId, epoca } }, create: { matrizDisciplinaId: config.id, studentId, epoca, nota: config.tipoExame === PautaTipoExame.COMBINADO ? null : exam.nota, notaEscrita: exam.notaEscrita ?? null, notaPratica: exam.notaPratica ?? null }, update: { nota: config.tipoExame === PautaTipoExame.COMBINADO ? null : exam.nota, notaEscrita: exam.notaEscrita ?? null, notaPratica: exam.notaPratica ?? null } });
      return NextResponse.json({ success: true, id: saved.id });
    }

    if (action === "save-final") {
      const studentId = typeof body.studentId === "string" ? body.studentId : "";
      const tipoValue = body.tipo;
      const tipo = typeof tipoValue === "string" && Object.values(PautaAvaliacaoFinalTipo).includes(tipoValue as PautaAvaliacaoFinalTipo) ? tipoValue as PautaAvaliacaoFinalTipo : null;
      const valor = body.valor;
      const student = await prisma.student.findFirst({ where: { id: studentId, turmaId, active: true }, select: { id: true } });
      if (!student || !turma.matrizCurricular || turma.matrizCurricular.classe !== 13 || tipo === null || !isGrade(valor)) return NextResponse.json({ error: "Aluno ou classificação final inválidos. As classificações de conclusão são exclusivas da 13.ª classe." }, { status: 400 });
      const saved = await prisma.notaConclusaoPauta.upsert({ where: { turmaId_studentId_tipo: { turmaId, studentId, tipo } }, create: { turmaId, studentId, tipo, valor }, update: { valor } });
      return NextResponse.json({ success: true, id: saved.id });
    }
    return NextResponse.json({ error: "Acção de pauta inválida." }, { status: 400 });
  } catch (error) {
    console.error("Pautas API error:", error);
    return NextResponse.json({ error: "Não foi possível guardar a configuração ou classificação." }, { status: 500 });
  }
}
