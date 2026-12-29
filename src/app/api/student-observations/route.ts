import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { formatPeriodDate, getWeeklyCoordinationPeriods } from "@/lib/weekly-coordination";
import { isTurmaWeeklyPeriodClosed } from "@/lib/closed-periods";
import { proofreadCoordinatorObservation } from "@/lib/proofread-observation";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isStudentAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

function parseDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function getAuthorizedStudent(studentId: string, userId: string, schoolId: string, academicYear: string | undefined, closedAcademicYears: string[], role: string) {
  const isAdmin = role === "ADMIN";
  const assignmentFilter = role === "DIRECCAO"
    ? { OR: [{ teacherAssignments: { some: { teacher: { userId } } } }, { direccaoAssignments: { some: { teacher: { userId } } } }] }
    : role === "COORDENADOR" || role === "PROFESSOR" ? { teacherAssignments: { some: { teacher: { userId } } } } : {};
  return prisma.student.findFirst({
    where: isAdmin
      ? { id: studentId, turma: { schoolId, ...academicYearAccessFilter(role, academicYear, closedAcademicYears) } }
      : { id: studentId, turma: { schoolId, ...academicYearAccessFilter(role, academicYear, closedAcademicYears), ...assignmentFilter } },
    select: { id: true, turmaId: true },
  });
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) return NextResponse.json({ error: "Selecione uma escola autorizada." }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const studentId = searchParams.get("studentId");
  const weekStart = parseDate(searchParams.get("weekStart"));
  if (!studentId || !weekStart) return NextResponse.json({ error: "studentId e weekStart são obrigatórios" }, { status: 400 });

  try {
    const student = await getAuthorizedStudent(studentId, session.user.id, schoolContext.schoolId, schoolContext.academicYear, schoolContext.closedAcademicYears, schoolContext.role);
    if (!student) return NextResponse.json({ error: "Student not found" }, { status: 404 });
    const observation = await prisma.studentWeeklyObservation.findUnique({ where: { studentId_weekStart: { studentId, weekStart } } });
    return NextResponse.json({
      observation: observation ? { teacherObservation: observation.teacherObservation, behavior: observation.behavior ?? "", weekEnd: observation.weekEnd.toISOString().slice(0, 10) } : null,
    });
  } catch (error) {
    console.error("Student observation fetch error:", error);
    return NextResponse.json({ error: "Não foi possível carregar a observação." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || (schoolContext.role !== "ADMIN" && schoolContext.role !== "COORDENADOR")) {
    return NextResponse.json({ error: "Sem permissão para melhorar observações." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const studentId = typeof body.studentId === "string" ? body.studentId : "";
    const weekStart = parseDate(body.weekStart);
    const weekEnd = parseDate(body.weekEnd);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!studentId || !weekStart || !weekEnd) return NextResponse.json({ error: "Aluno e período semanal são obrigatórios." }, { status: 400 });
    if (!text) return NextResponse.json({ error: "Escreva uma observação antes de a melhorar." }, { status: 400 });
    if (text.length > 300) return NextResponse.json({ error: "A observação não pode exceder 300 caracteres." }, { status: 400 });

    const officialPeriod = getWeeklyCoordinationPeriods(weekStart.getUTCFullYear()).find((period) => formatPeriodDate(period.start) === weekStart.toISOString().slice(0, 10));
    if (!officialPeriod || formatPeriodDate(officialPeriod.end) !== weekEnd.toISOString().slice(0, 10)) {
      return NextResponse.json({ error: "Selecione um período semanal válido." }, { status: 400 });
    }
    if (officialPeriod.start > new Date()) return NextResponse.json({ error: "Não é possível melhorar uma observação de um período futuro." }, { status: 400 });

    const student = await getAuthorizedStudent(studentId, session.user.id, schoolContext.schoolId, schoolContext.academicYear, schoolContext.closedAcademicYears, schoolContext.role);
    if (!student) return NextResponse.json({ error: "Aluno não encontrado." }, { status: 404 });
    if (await isTurmaWeeklyPeriodClosed(student.turmaId, officialPeriod.start, officialPeriod.end, prisma)) {
      return NextResponse.json({ error: "Este período está fechado para esta turma." }, { status: 403 });
    }

    const improvedText = await proofreadCoordinatorObservation(text);
    if (!improvedText || improvedText.length > 300) {
      return NextResponse.json({ error: "O texto melhorado excede o limite de 300 caracteres. Reduza o texto e tente novamente." }, { status: 422 });
    }
    return NextResponse.json({ text: improvedText });
  } catch (error) {
    console.error("Student observation proofreading error:", error);
    return NextResponse.json({ error: "Não foi possível melhorar o texto." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || (schoolContext.role !== "ADMIN" && schoolContext.role !== "COORDENADOR")) return NextResponse.json({ error: "Sem permissão para guardar observações." }, { status: 403 });

  try {
    const body = await request.json();
    const studentId = typeof body.studentId === "string" ? body.studentId : "";
    const weekStart = parseDate(body.weekStart);
    const weekEnd = parseDate(body.weekEnd);
    const teacherObservation = typeof body.teacherObservation === "string" ? body.teacherObservation.trim().slice(0, 300) : "";
    const behavior = typeof body.behavior === "string" ? body.behavior.trim() : "";
    if (!studentId || !weekStart || !weekEnd) return NextResponse.json({ error: "Aluno e período semanal são obrigatórios" }, { status: 400 });

    const officialPeriod = getWeeklyCoordinationPeriods(weekStart.getUTCFullYear()).find((period) => formatPeriodDate(period.start) === weekStart.toISOString().slice(0, 10));
    if (!officialPeriod || formatPeriodDate(officialPeriod.end) !== weekEnd.toISOString().slice(0, 10)) {
      return NextResponse.json({ error: "Selecione um período semanal válido." }, { status: 400 });
    }
    if (officialPeriod.start > new Date()) return NextResponse.json({ error: "Não é possível registar observações num período futuro." }, { status: 400 });

    const student = await getAuthorizedStudent(studentId, session.user.id, schoolContext.schoolId, schoolContext.academicYear, schoolContext.closedAcademicYears, schoolContext.role);
    if (!student) return NextResponse.json({ error: "Student not found" }, { status: 404 });
    if (await isStudentAcademicYearClosed(prisma, schoolContext.schoolId, studentId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    const periodClosed = await isTurmaWeeklyPeriodClosed(student.turmaId, officialPeriod.start, officialPeriod.end, prisma);
    if (periodClosed) return NextResponse.json({ error: "Este período está fechado para esta turma. Não é possível registar observações." }, { status: 403 });

    if (!teacherObservation && !behavior) {
      await prisma.studentWeeklyObservation.deleteMany({ where: { studentId, weekStart } });
      return NextResponse.json({ success: true, saved: false });
    }

    const observation = await prisma.studentWeeklyObservation.upsert({
      where: { studentId_weekStart: { studentId, weekStart } },
      update: { weekEnd, teacherObservation, behavior: behavior || null },
      create: { studentId, weekStart, weekEnd, teacherObservation, behavior: behavior || null },
    });
    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Registou observação semanal do aluno",
      entity: "StudentWeeklyObservation",
      entityId: observation.id,
      details: { studentId, weekStart: body.weekStart, weekEnd: body.weekEnd, behavior },
    });
    return NextResponse.json({ success: true, saved: true });
  } catch (error) {
    console.error("Student observation save error:", error);
    return NextResponse.json({ error: "Não foi possível guardar a observação." }, { status: 500 });
  }
}
