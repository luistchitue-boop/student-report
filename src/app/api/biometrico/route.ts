import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { formatPeriodDate, getWeeklyCoordinationPeriods } from "@/lib/weekly-coordination";
import { isWeeklyPeriodClosed } from "@/lib/closed-periods";
import { hasTurmaPeriodActivity } from "@/lib/turma-completeness";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

export async function POST(request: Request) {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;

  if (!session?.user?.id || !schoolContext || schoolContext.role !== "COORDENADOR") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
    const weekStart = typeof body.weekStart === "string" ? body.weekStart : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const description = typeof body.descricao === "string" ? body.descricao.trim() : "";
    const periods = getWeeklyCoordinationPeriods(Number((schoolContext.academicYear ?? `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`).slice(0, 4)));
    const period = periods.find((item) => item.key === weekStart);

    if (!period || period.start > new Date()) {
      return NextResponse.json({ error: "Não é possível preencher um período futuro." }, { status: 400 });
    }
    const turma = await prisma.turma.findFirst({
      where: { id: turmaId, schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { isMain: true, teacher: { userId: session.user.id } } } },
      select: { id: true },
    });

    if (!turma) {
      return NextResponse.json({ error: "Não tem acesso a esta turma." }, { status: 403 });
    }
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, turmaId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    if (await isWeeklyPeriodClosed(period.start, period.end, prisma, schoolContext.schoolId)) {
      return NextResponse.json({ error: "Este período semanal está fechado. Não é possível registar o relatório." }, { status: 403 });
    }

    const hasActivity = await hasTurmaPeriodActivity(prisma, turma.id, period);
    if (!hasActivity) {
      return NextResponse.json({ error: "Registe faltas, notas ou um relatório semanal de aluno antes de marcar o biométrico." }, { status: 409 });
    }

    if (!title || !description) {
      return NextResponse.json({ error: "O título e a descrição são obrigatórios." }, { status: 400 });
    }

    const report = await prisma.weeklyCoordinationReport.upsert({
      where: { userId_turmaId_weekStart: { userId: session.user.id, turmaId: turma.id, weekStart: period.start } },
      create: {
        userId: session.user.id,
        turmaId: turma.id,
        weekStart: period.start,
        weekEnd: period.end,
        title,
        description,
      },
      update: { title, description, weekEnd: period.end },
    });

    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Registou coordenação semanal",
      entity: "WeeklyCoordinationReport",
      entityId: report.id,
      details: { weekStart: formatPeriodDate(period.start), weekEnd: formatPeriodDate(period.end), title },
    });

    return NextResponse.json({ id: report.id, title: report.title, descricao: report.description });
  } catch (error) {
    console.error("Weekly coordination report error:", error);
    return NextResponse.json({ error: "Não foi possível guardar o relatório semanal." }, { status: 500 });
  }
}