import { NextRequest, NextResponse } from "next/server";
import { PrismaClient, ReportDeliveryType } from "@prisma/client";
import { auth } from "@/auth";
import { isSendableEmailAddress } from "@/lib/email-address";
import { hasMonthlyReportData } from "@/lib/monthly-report-data";
import { formatPeriodDate, getWeeklyCoordinationPeriods, type MonthlyPeriod } from "@/lib/weekly-coordination";
import { getSchoolContext } from "@/lib/school-context";
import { observationPeriodBounds } from "@/lib/report-observations";
import { getBulletinTrimesterForReportMonth, trimesterCalendarBounds } from "@/lib/trimester-bulletin";
import { getTrimesterMonthlyReportCutoff } from "@/lib/pauta-calculator";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { isBulletinDebtor } from "@/lib/bulletin-debtors";

declare global {
  var prismaAdminDeliveryStatus: PrismaClient | undefined;
}

const prisma = globalThis.prismaAdminDeliveryStatus ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.prismaAdminDeliveryStatus = prisma;

type DeliveryStatusIssue = {
  id: string;
  turmaId: string;
  studentId: string;
  turmaName: string;
  studentName: string;
  parents: Array<{ id: string; name: string; email: string; phone: string }>;
  parentId: string | null;
  recipientName: string | null;
  recipientEmail: string;
  status: "FAILED" | "BOUNCED" | "DELAYED" | "NOT_SENT";
  error: string | null;
  attemptedAt: string | null;
  paymentNotice: boolean;
};

function parseMonthlyPeriod(periodKey: string): MonthlyPeriod | null {
  const [startKey, endKey, ...extra] = periodKey.split("|");
  if (extra.length || !/^\d{4}-\d{2}-\d{2}$/.test(startKey ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(endKey ?? "")) return null;
  const [year, month, day] = startKey.split("-").map(Number);
  const [endYear, endMonth, endDay] = endKey.split("-").map(Number);
  const start = new Date(year, month - 1, day, 12);
  const end = new Date(endYear, endMonth - 1, endDay, 12);
  const lastDay = new Date(year, month, 0, 12).getDate();
  if (formatPeriodDate(start) !== startKey || formatPeriodDate(end) !== endKey || day !== 1 || endYear !== year || endMonth !== month || endDay !== lastDay) return null;
  return { type: "MONTHLY", start, end, key: periodKey };
}

export async function GET(request: NextRequest) {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user || !schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }

  const period = parseMonthlyPeriod(new URL(request.url).searchParams.get("periodKey") ?? "");
  if (!period || period.start > new Date()) {
    return NextResponse.json({ error: "Selecione um período mensal válido." }, { status: 400 });
  }
  const reportType = new URL(request.url).searchParams.get("reportType") === "TRIMESTER_BULLETIN" ? ReportDeliveryType.TRIMESTER_BULLETIN : ReportDeliveryType.MONTHLY;
  const bulletinTrimester = reportType === ReportDeliveryType.TRIMESTER_BULLETIN ? getBulletinTrimesterForReportMonth(period.start.getMonth()) : null;
  if (reportType === ReportDeliveryType.TRIMESTER_BULLETIN && !bulletinTrimester) return NextResponse.json({ error: "Boletim trimestral indisponível neste mês." }, { status: 400 });

  const scheduleYear = period.start.getMonth() >= 8 ? period.start.getFullYear() : period.start.getFullYear() - 1;
  const monthlyWeekTerms = new Set(getWeeklyCoordinationPeriods(scheduleYear)
    .filter((week) => week.start >= period.start && week.end <= period.end)
    .map((week) => `Semanal:${formatPeriodDate(week.start)}:${formatPeriodDate(week.end)}`));
  const periodStartDate = new Date(`${formatPeriodDate(period.start)}T00:00:00.000Z`);
  const [periodEndYear, periodEndMonth, periodEndDay] = formatPeriodDate(period.end).split("-").map(Number);
  const bulletinBounds = bulletinTrimester ? trimesterCalendarBounds(schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR, bulletinTrimester) : null;
  const observationBounds = bulletinBounds ? { gte: bulletinBounds.start, lt: bulletinBounds.endExclusive } : observationPeriodBounds(period.start, period.end);
  const absenceStart = bulletinBounds?.start ?? periodStartDate;
  const absenceEndExclusive = bulletinBounds?.endExclusive ?? new Date(Date.UTC(periodEndYear, periodEndMonth - 1, periodEndDay + 1));
  const [turmas, activeStudents, deliveries, debtorImport, councilNotes] = await Promise.all([
    prisma.turma.findMany({ where: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.student.findMany({
      where: { active: true, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
      select: {
        id: true,
        name: true,
        turmaId: true,
        parents: { orderBy: { name: "asc" }, select: { id: true, name: true, email: true, phone: true } },
        grades: { where: { OR: [{ term: { startsWith: "Semanal:" } }, { assessmentType: { in: ["AC2", "NPP", "NPT"] } }] }, select: { subject: true, term: true, assessmentType: true, trimester: true, value: true } },
        absences: { where: { dia: { gte: absenceStart, lt: absenceEndExclusive } }, select: { id: true } },
        weeklyObservations: { where: { weekStart: observationBounds }, select: { behavior: true, teacherObservation: true } },
      },
    }),
    prisma.reportDelivery.findMany({
      where: { periodStart: period.start, channel: "EMAIL", reportType: reportType === ReportDeliveryType.TRIMESTER_BULLETIN ? { in: [reportType, ReportDeliveryType.BULLETIN_PAYMENT_NOTICE] } : reportType, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
      select: { id: true, turmaId: true, studentId: true, recipientName: true, recipientEmail: true, status: true, reportType: true, error: true, attemptedAt: true, student: { select: { name: true, parents: { orderBy: { name: "asc" }, select: { id: true, name: true, email: true, phone: true } } } }, turma: { select: { name: true } } },
    }),
    reportType === ReportDeliveryType.TRIMESTER_BULLETIN ? prisma.$transaction((tx) => tx.bulletinDebtorImport.findUnique({
      where: { schoolId_academicYear_periodKey: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR, periodKey: period.key } },
      select: { debtors: { select: { normalizedName: true } }, clearances: { select: { studentId: true } } },
    }), { isolationLevel: "RepeatableRead" }) : null,
    bulletinTrimester ? prisma.conselhoNotaAluno.findMany({
      where: { conselho: { periodKey: `TRIMESTRAL-${bulletinTrimester}`, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } }, student: { active: true } },
      select: { studentId: true, observacao: true, conselho: { select: { turmaId: true } } },
    }) : [],
  ]);
  const councilNoteStudents = new Map<string, Set<string>>();
  for (const note of councilNotes) {
    if (!note.observacao.trim()) continue;
    const students = councilNoteStudents.get(note.conselho.turmaId) ?? new Set<string>();
    students.add(note.studentId);
    councilNoteStudents.set(note.conselho.turmaId, students);
  }
  const debtorNames = new Set(debtorImport?.debtors.map((debtor) => debtor.normalizedName) ?? []);
  const clearedStudentIds = new Set(debtorImport?.clearances.map((clearance) => clearance.studentId) ?? []);
  const currentDeliveries = deliveries.filter((delivery) => reportType !== ReportDeliveryType.TRIMESTER_BULLETIN ||
    (delivery.reportType === ReportDeliveryType.BULLETIN_PAYMENT_NOTICE) === isBulletinDebtor(delivery.student.name, debtorNames, delivery.studentId, clearedStudentIds));
  const bulletinCutoff = bulletinTrimester ? getTrimesterMonthlyReportCutoff(schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR, bulletinTrimester) : "";
  const studentsWithMonthlyData = new Set(activeStudents.filter((student) => {
    if (reportType === ReportDeliveryType.MONTHLY) {
      return hasMonthlyReportData({ grades: student.grades.filter((grade) => monthlyWeekTerms.has(grade.term)), absences: student.absences, weeklyObservations: student.weeklyObservations });
    }
    const hasContinuousGrades = student.grades.some((grade) => grade.assessmentType === null && grade.term.startsWith("Semanal:") && grade.term.slice(-10) <= bulletinCutoff);
    const hasTrimesterGrades = student.grades.some((grade) => grade.assessmentType !== null && grade.trimester === bulletinTrimester);
    return student.absences.length > 0 || hasContinuousGrades || hasTrimesterGrades || councilNoteStudents.get(student.turmaId)?.has(student.id) || student.weeklyObservations.some((observation) => observation.teacherObservation?.trim() || observation.behavior?.trim());
  }).map((student) => student.id));

  const countsByTurma = new Map<string, { activeStudentIds: Set<string>; sentEmails: Set<string>; deliveredStudentIds: Set<string>; failed: number; bounced: number; delayed: number }>();
  for (const turma of turmas) countsByTurma.set(turma.id, { activeStudentIds: new Set(), sentEmails: new Set(), deliveredStudentIds: new Set(), failed: 0, bounced: 0, delayed: 0 });
  for (const student of activeStudents) countsByTurma.get(student.turmaId)?.activeStudentIds.add(student.id);
  for (const delivery of deliveries) {
    if (delivery.reportType === ReportDeliveryType.BULLETIN_PAYMENT_NOTICE) continue;
    const counts = countsByTurma.get(delivery.turmaId);
    if (!counts) continue;
    if (delivery.status === "SENT" || delivery.status === "DELIVERED") {
      counts.sentEmails.add(delivery.recipientEmail.trim().toLowerCase());
    }
    if (delivery.status === "DELIVERED") counts.deliveredStudentIds.add(delivery.studentId);
    if (delivery.status === "FAILED") counts.failed += 1;
    if (delivery.status === "BOUNCED") counts.bounced += 1;
    if (delivery.status === "DELAYED") counts.delayed += 1;
  }

  const summary = turmas.map((turma) => {
    const counts = countsByTurma.get(turma.id)!;
    const studentCount = counts.activeStudentIds.size;
    const deliveredCount = [...counts.deliveredStudentIds].filter((studentId) => counts.activeStudentIds.has(studentId)).length;
    return {
      id: turma.id,
      name: turma.name,
      studentCount,
      sentEmailCount: counts.sentEmails.size,
      deliveredCount,
      percentage: studentCount ? Math.round((deliveredCount / studentCount) * 100) : 0,
      failedCount: counts.failed,
      bouncedCount: counts.bounced,
      delayedCount: counts.delayed,
    };
  });

  const issues: DeliveryStatusIssue[] = currentDeliveries
    .filter((delivery) => delivery.reportType === ReportDeliveryType.BULLETIN_PAYMENT_NOTICE || studentsWithMonthlyData.has(delivery.studentId))
    .filter((delivery): delivery is typeof delivery & { status: "FAILED" | "BOUNCED" | "DELAYED" } => delivery.status === "FAILED" || delivery.status === "BOUNCED" || delivery.status === "DELAYED")
    .filter((delivery) => !delivery.student.parents.some((parent) =>
      parent.name.trim().toLowerCase() === delivery.recipientName?.trim().toLowerCase()
      && isSendableEmailAddress(parent.email)
      && parent.email.trim().toLowerCase() !== delivery.recipientEmail.trim().toLowerCase()))
    .sort((a, b) => b.attemptedAt.getTime() - a.attemptedAt.getTime())
    .map((delivery) => ({
      id: delivery.id,
      turmaId: delivery.turmaId,
      studentId: delivery.studentId,
      turmaName: delivery.turma.name,
      studentName: delivery.student.name,
      parents: delivery.student.parents,
      parentId: delivery.student.parents.find((parent) => parent.email.trim().toLowerCase() === delivery.recipientEmail.trim().toLowerCase())?.id
        ?? delivery.student.parents.find((parent) => parent.name.trim().toLowerCase() === delivery.recipientName?.trim().toLowerCase())?.id
        ?? null,
      recipientName: delivery.recipientName,
      recipientEmail: delivery.recipientEmail,
      status: delivery.status,
      error: delivery.error,
      attemptedAt: delivery.attemptedAt.toISOString(),
      paymentNotice: delivery.reportType === ReportDeliveryType.BULLETIN_PAYMENT_NOTICE,
    }));

  const turmaNames = new Map(turmas.map((turma) => [turma.id, turma.name]));
  const trackedEmails = new Set(currentDeliveries.map((delivery) => `${delivery.studentId}:${delivery.recipientEmail.trim().toLowerCase()}`));
  const untrackedIssues = activeStudents.filter((student) => studentsWithMonthlyData.has(student.id) || (reportType === ReportDeliveryType.TRIMESTER_BULLETIN && isBulletinDebtor(student.name, debtorNames, student.id, clearedStudentIds))).flatMap((student) => {
    const turmaName = turmaNames.get(student.turmaId);
    if (!turmaName) return [];
    return student.parents.flatMap((parent) => {
      const email = parent.email.trim().toLowerCase();
      if (!isSendableEmailAddress(email) || trackedEmails.has(`${student.id}:${email}`)) return [];
      trackedEmails.add(`${student.id}:${email}`);
      return [{
        id: `not-sent:${student.id}:${parent.id}`,
        turmaId: student.turmaId,
        studentId: student.id,
        turmaName,
        studentName: student.name,
        parents: student.parents,
        parentId: parent.id,
        recipientName: parent.name,
        recipientEmail: email,
        status: "NOT_SENT" as const,
        error: "Este endereço de e-mail ainda não tem um envio registado para o período selecionado.",
        attemptedAt: null,
        paymentNotice: reportType === ReportDeliveryType.TRIMESTER_BULLETIN && isBulletinDebtor(student.name, debtorNames, student.id, clearedStudentIds),
      }];
    });
  });
  issues.push(...untrackedIssues);
  issues.sort((a, b) => (b.attemptedAt ? new Date(b.attemptedAt).getTime() : 0) - (a.attemptedAt ? new Date(a.attemptedAt).getTime() : 0));

  return NextResponse.json({ summary, issues });
}
