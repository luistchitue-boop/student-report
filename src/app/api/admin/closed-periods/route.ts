import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { isWeeklyPeriodClosed, getClosedWeeklyPeriods } from "@/lib/closed-periods";
import { formatPeriodDate, getMonthlyCoordinationPeriods, getWeeklyCoordinationPeriods } from "@/lib/weekly-coordination";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isAcademicYearClosed } from "@/lib/academic-year-closures";
import type { GradeClosureAssessmentType, GradeClosurePeriodType } from "@prisma/client";
import { isGradeClosureAssessmentType, isGradeClosureCombinationSupported, isGradeClosurePeriodKeyValid, isGradeClosurePeriodType } from "@/lib/grade-period-closures";

declare global {
  var prismaAdminPeriods: PrismaClient | undefined;
}

const prisma = globalThis.prismaAdminPeriods ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaAdminPeriods = prisma;
}

export async function GET() {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user?.id || !schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }
  try {
    const [closedPeriods, monthlyClosures, turmas, gradeClosures, academicYearClosure] = await Promise.all([
      getClosedWeeklyPeriods(prisma, schoolContext.schoolId),
      prisma.closedTurmaMonthlyPeriod.findMany({
        where: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
        include: {
          turma: { select: { id: true, name: true } },
          closedBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: [{ periodStart: "desc" }, { turma: { name: "asc" } }],
      }),
      prisma.turma.findMany({ where: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, orderBy: { name: "asc" }, select: { id: true, name: true, educationType: true } }),
      prisma.gradePeriodClosure.findMany({
        where: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
        select: { id: true, turmaId: true, periodType: true, periodKey: true, assessmentType: true, closedAt: true, reason: true },
        orderBy: [{ periodType: "asc" }, { periodKey: "desc" }, { assessmentType: "asc" }],
      }),
      prisma.academicYearClosure.findUnique({
        where: { schoolId_academicYear: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR } },
        select: { closedAt: true, closedBy: { select: { name: true, email: true } }, reason: true },
      }),
    ]);
    return NextResponse.json({ closedPeriods, monthlyClosures, turmas, gradeClosures, academicYearClosure });
  } catch (error) {
    console.error("Error fetching closed periods:", error);
    return NextResponse.json({ error: "Não foi possível carregar os períodos fechados." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user?.id || !schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }
  const academicYear = schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR;

  try {
    const body = await request.json();
    const { action, weekStart, weekEnd, reason } = body;

    if (action === "closeGradePeriods" || action === "openGradePeriods") {
      const periodTypeValue: unknown = body.periodType;
      const rawTurmaIds: unknown[] = Array.isArray(body.turmaIds) ? body.turmaIds : [];
      const rawPeriodKeys: unknown[] = Array.isArray(body.periodKeys) ? body.periodKeys : [];
      const rawAssessmentTypes: unknown[] = Array.isArray(body.assessmentTypes) ? body.assessmentTypes : [];
      const turmaIds = [...new Set(rawTurmaIds.filter((value): value is string => typeof value === "string"))];
      const periodKeys = [...new Set(rawPeriodKeys.filter((value): value is string => typeof value === "string"))];
      const assessmentTypes = [...new Set(rawAssessmentTypes.filter(isGradeClosureAssessmentType))];
      const periodType = isGradeClosurePeriodType(periodTypeValue) ? periodTypeValue : null;
      const activeAcademicYear = schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR;
      if (await isAcademicYearClosed(prisma, schoolContext.schoolId, activeAcademicYear)) {
        return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
      }
      if (!periodType || rawTurmaIds.length !== turmaIds.length || rawPeriodKeys.length !== periodKeys.length || rawAssessmentTypes.length !== assessmentTypes.length || !turmaIds.length || !periodKeys.length || !assessmentTypes.length
        || turmaIds.length > 100 || periodKeys.length > 12 || assessmentTypes.length > 4
        || turmaIds.some((id) => !id.trim())
        || periodKeys.some((key) => !isGradeClosurePeriodKeyValid(periodType, key, activeAcademicYear))) {
        return NextResponse.json({ error: "Turmas, períodos ou tipos de avaliação inválidos para o ano lectivo activo." }, { status: 400 });
      }

      const turmas = await prisma.turma.findMany({
        where: { id: { in: turmaIds }, schoolId: schoolContext.schoolId, academicYear: activeAcademicYear },
        select: { id: true, educationType: true },
      });
      if (turmas.length !== turmaIds.length) return NextResponse.json({ error: "Uma ou mais turmas não pertencem à escola ou ao ano lectivo activo." }, { status: 400 });
      if (turmas.some((turma) => assessmentTypes.some((assessmentType) => !isGradeClosureCombinationSupported(turma.educationType, periodType, assessmentType)))) {
        return NextResponse.json({ error: "Um ou mais tipos de avaliação não são suportados por todas as turmas seleccionadas." }, { status: 400 });
      }

      const reasonValue = typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null;
      const changed = await prisma.$transaction(async (tx) => {
        const records: Array<{ turmaId: string; periodType: GradeClosurePeriodType; periodKey: string; assessmentType: GradeClosureAssessmentType }> = turmaIds.flatMap((turmaId) => periodKeys.flatMap((periodKey) => assessmentTypes.map((assessmentType) => ({
          turmaId,
          periodType,
          periodKey,
          assessmentType,
        }))));
        if (action === "closeGradePeriods") {
          const created = [];
          for (const record of records) {
            const existing = await tx.gradePeriodClosure.findUnique({
              where: { turmaId_periodType_periodKey_assessmentType: record },
              select: { id: true },
            });
            if (existing) continue;
            created.push(await tx.gradePeriodClosure.create({
              data: { ...record, closedByUserId: session.user.id!, reason: reasonValue },
              select: { id: true, turmaId: true, periodType: true, periodKey: true, assessmentType: true },
            }));
          }
          return created;
        }
        const existing = await tx.gradePeriodClosure.findMany({ where: { OR: records }, select: { id: true, turmaId: true, periodType: true, periodKey: true, assessmentType: true } });
        if (existing.length) await tx.gradePeriodClosure.deleteMany({ where: { id: { in: existing.map((record) => record.id) } } });
        return existing;
      });

      for (const record of changed) {
        try {
          await createActivityLog({
            actorId: session.user.id!,
            actorName: describeActorName(session.user),
            action: action === "closeGradePeriods" ? "Fechou período de avaliação" : "Reabriu período de avaliação",
            entity: "GradePeriodClosure",
            entityId: record.id,
            details: { turmaId: record.turmaId, periodType: record.periodType, periodKey: record.periodKey, assessmentType: record.assessmentType },
          });
        } catch (error) {
          console.error("Grade period closure audit error:", error);
        }
      }
      return NextResponse.json({ success: true, changed: changed.length });
    }

    if (action === "closeAcademicYear" || action === "openAcademicYear") {
      const academicYear = schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR;
      if (action === "closeAcademicYear") {
        const closure = await prisma.academicYearClosure.upsert({
          where: { schoolId_academicYear: { schoolId: schoolContext.schoolId, academicYear } },
          update: { closedByUserId: session.user.id!, reason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null },
          create: { schoolId: schoolContext.schoolId, academicYear, closedByUserId: session.user.id!, reason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null },
          select: { closedAt: true, closedBy: { select: { name: true, email: true } }, reason: true },
        });
        return NextResponse.json({ success: true, academicYearClosure: closure });
      }

      await prisma.academicYearClosure.deleteMany({ where: { schoolId: schoolContext.schoolId, academicYear } });
      return NextResponse.json({ success: true, academicYearClosure: null });
    }

    if (action === "closeTurmaMonth" || action === "openTurmaMonth") {
      const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
      const periodKey = typeof body.periodKey === "string" ? body.periodKey : "";
      const period = getMonthlyCoordinationPeriods(Number(academicYear.slice(0, 4))).find((item) => item.key === periodKey);
      if (!turmaId || !period || period.start > new Date()) {
        return NextResponse.json({ error: "Selecione uma turma e um período mensal válido, não futuro." }, { status: 400 });
      }

      const start = new Date(`${formatPeriodDate(period.start)}T12:00:00.000Z`);
      const end = new Date(`${formatPeriodDate(period.end)}T12:00:00.000Z`);
      const turma = await prisma.turma.findFirst({ where: { id: turmaId, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } });
      if (!turma) return NextResponse.json({ error: "Turma não encontrada." }, { status: 404 });

      if (action === "closeTurmaMonth") {
        const closure = await prisma.closedTurmaMonthlyPeriod.upsert({
          where: { turmaId_periodStart: { turmaId, periodStart: start } },
          update: { periodEnd: end, closedByUserId: session.user.id!, reason: typeof reason === "string" && reason.trim() ? reason.trim() : null },
          create: { turmaId, periodStart: start, periodEnd: end, closedByUserId: session.user.id!, reason: typeof reason === "string" && reason.trim() ? reason.trim() : null },
          include: { turma: { select: { id: true, name: true } }, closedBy: { select: { id: true, name: true, email: true } } },
        });
        return NextResponse.json({ success: true, monthlyClosure: closure });
      }

      const result = await prisma.closedTurmaMonthlyPeriod.deleteMany({ where: { turmaId, periodStart: start } });
      if (!result.count) return NextResponse.json({ error: "Este período mensal não está fechado para esta turma." }, { status: 400 });
      return NextResponse.json({ success: true });
    }

    if (!weekStart || !weekEnd) {
      return NextResponse.json({ error: "Data de início e fim do período são obrigatórias." }, { status: 400 });
    }

    const requestedStart = new Date(weekStart);
    const requestedEnd = new Date(weekEnd);
    const period = getWeeklyCoordinationPeriods(Number(academicYear.slice(0, 4))).find((item) => formatPeriodDate(item.start) === formatPeriodDate(requestedStart) && formatPeriodDate(item.end) === formatPeriodDate(requestedEnd));
    if (!period) return NextResponse.json({ error: "Período semanal inválido." }, { status: 400 });
    const start = new Date(`${formatPeriodDate(period.start)}T12:00:00.000Z`);
    const end = new Date(`${formatPeriodDate(period.end)}T12:00:00.000Z`);

    if (action === "close") {
      const alreadyClosed = await isWeeklyPeriodClosed(start, end, prisma, schoolContext.schoolId);
      if (alreadyClosed) {
        return NextResponse.json({ error: "Este período já está fechado." }, { status: 400 });
      }

      const closedPeriod = await prisma.closedWeeklyPeriod.create({
        data: {
          schoolId: schoolContext.schoolId,
          academicYear: schoolContext.academicYear,
          weekStart: start,
          weekEnd: end,
          closedByUserId: session.user.id!,
          reason: reason || null,
        },
        select: {
          id: true,
          weekStart: true,
          weekEnd: true,
          closedAt: true,
          closedBy: { select: { id: true, name: true, email: true } },
          reason: true,
        },
      });

      return NextResponse.json({ success: true, closedPeriod });
    } else if (action === "open") {
      const matchingPeriods = await prisma.closedWeeklyPeriod.findMany({
        where: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear, weekStart: { gte: new Date(`${formatPeriodDate(period.start)}T00:00:00.000Z`), lt: new Date(`${formatPeriodDate(period.start)}T23:59:59.999Z`) } },
        select: { id: true, weekEnd: true },
      });
      const ids = matchingPeriods.filter((closedPeriod) => formatPeriodDate(closedPeriod.weekEnd) === formatPeriodDate(period.end)).map((closedPeriod) => closedPeriod.id);
      const result = ids.length ? await prisma.closedWeeklyPeriod.deleteMany({ where: { id: { in: ids }, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } }) : { count: 0 };

      if (result.count === 0) {
        return NextResponse.json({ error: "Este período não está fechado." }, { status: 400 });
      }

      return NextResponse.json({ success: true, message: "Período reabrerto com sucesso." });
    } else {
      return NextResponse.json({ error: "Ação não suportada." }, { status: 400 });
    }
  } catch (error) {
    console.error("Error managing closed periods:", error);
    return NextResponse.json({ error: "Não foi possível gerenciar os períodos fechados." }, { status: 500 });
  }
}
