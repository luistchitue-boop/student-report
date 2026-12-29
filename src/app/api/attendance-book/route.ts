import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { createActivityLog } from "@/lib/activity-log";
import { isTurmaDateClosed } from "@/lib/closed-periods";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";
import { hasTeacherSubjectAssignment } from "@/lib/teacher-subject-access";

const prisma = new PrismaClient();

function normalizeDay(dateInput: string) {
  return new Date(`${dateInput}T12:00:00Z`);
}

function isWeekend(dateInput: string) {
  const day = new Date(`${dateInput}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

async function getAuthorizedTurma(userId: string, turmaId: string, schoolId: string, academicYear?: string, userRole?: string, closedAcademicYears: string[] = []) {
  const isAdmin = userRole === "ADMIN";
  const assignmentFilter = userRole === "DIRECCAO"
    ? { OR: [{ teacherAssignments: { some: { teacher: { userId } } } }, { direccaoAssignments: { some: { teacher: { userId } } } }] }
    : isAdmin ? {} : { teacherAssignments: { some: { teacher: { userId } } } };

  return prisma.turma.findFirst({
    where: {
      id: turmaId,
      schoolId,
      ...academicYearAccessFilter(userRole ?? "", academicYear, closedAcademicYears),
      ...assignmentFilter,
    },
    include: {
      subjects: { orderBy: { name: "asc" }, select: { name: true } },
      students: { where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, age: true } },
    },
  });
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["ADMIN", "COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) return NextResponse.json({ error: "Sem permissão para consultar o livro de ponto." }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const turmaId = searchParams.get("turmaId");
  const date = searchParams.get("date");
  const subject = searchParams.get("subject");
  const tempo = searchParams.get("tempo");

  if (!turmaId || !date || !subject) return NextResponse.json({ error: "Turma, date, and subject are required" }, { status: 400 });
  if (isWeekend(date)) return NextResponse.json({ error: "Não é possível registar faltas aos fins de semana." }, { status: 400 });

  const turma = await getAuthorizedTurma(session.user.id, turmaId, schoolContext.schoolId, schoolContext.academicYear, schoolContext.role, schoolContext.closedAcademicYears);
  if (!turma) return NextResponse.json({ error: "Turma not found" }, { status: 404 });
  if (schoolContext.role !== "ADMIN" && !await hasTeacherSubjectAssignment(prisma, session.user.id, turma.id, subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina nesta turma." }, { status: 403 });

  const dia = normalizeDay(date);
  const absences = await prisma.absence.findMany({
    where: {
      studentId: { in: turma.students.map((student) => student.id) },
      dia,
      ...(tempo ? { tempo } : {}),
      subject,
    },
    select: { studentId: true, subject: true, tempo: true, faultType: true, notes: true },
  });
  const otherSubjectAbsences = await prisma.absence.findMany({
    where: {
      studentId: { in: turma.students.map((student) => student.id) },
      dia,
      ...(tempo ? { tempo } : {}),
      subject: { not: subject },
    },
    select: { studentId: true, subject: true },
  });

  return NextResponse.json({
    students: turma.students,
    subjects: schoolContext.role === "ADMIN" ? turma.subjects.map((entry) => entry.name) : [subject],
    absences,
    otherSubjectAbsences: schoolContext.role === "ADMIN" ? otherSubjectAbsences : otherSubjectAbsences.map(({ studentId }) => ({ studentId, subject: "Outra disciplina" })),
  });
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["ADMIN", "COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) return NextResponse.json({ error: "Sem permissão para usar o livro de ponto." }, { status: 403 });

  try {
    const body = await request.json();
    const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
    const date = typeof body.date === "string" ? body.date : "";
    const subject = typeof body.subject === "string" ? body.subject : "";
    const tempo = typeof body.tempo === "string" ? body.tempo : "1º tempo";
    const faultType = body.faultType === "AUSENCIA_NA_SALA" ? "AUSENCIA_NA_SALA" : "FALTA_DE_MATERIAL";
    const studentIds: string[] = Array.isArray(body.studentIds)
      ? body.studentIds.filter((id: unknown): id is string => typeof id === "string")
      : [];

    if (!turmaId || !date || !subject) return NextResponse.json({ error: "Turma, date, and subject are required" }, { status: 400 });
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    if (date > todayKey) return NextResponse.json({ error: "Não é possível registar faltas numa data futura." }, { status: 400 });
    if (isWeekend(date)) return NextResponse.json({ error: "Não é possível registar faltas aos fins de semana." }, { status: 400 });

    const turma = await getAuthorizedTurma(session.user.id, turmaId, schoolContext.schoolId, schoolContext.academicYear, schoolContext.role, schoolContext.closedAcademicYears);
    if (!turma) return NextResponse.json({ error: "Turma not found" }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, turmaId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    if (!turma.subjects.some((entry) => entry.name === subject)) return NextResponse.json({ error: "Subject does not belong to this turma" }, { status: 400 });
    if (schoolContext.role !== "ADMIN" && !await hasTeacherSubjectAssignment(prisma, session.user.id, turma.id, subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina nesta turma." }, { status: 403 });

    const dia = normalizeDay(date);
    if (await isTurmaDateClosed(turmaId, dia, prisma)) {
      return NextResponse.json({ error: "O período desta data está fechado para esta turma. Não é possível registar faltas." }, { status: 403 });
    }

    const turmaStudentIds = new Set(turma.students.map((student) => student.id));
    const validStudentIds: string[] = [...new Set(studentIds)].filter((studentId) => turmaStudentIds.has(studentId));

    const existingAbsences = await prisma.absence.findMany({
      where: {
        studentId: { in: validStudentIds },
        dia,
        tempo,
      },
      select: { studentId: true, subject: true },
    });

    const conflictingAbsences = existingAbsences.filter((absence) => absence.subject !== subject);
    if (conflictingAbsences.length) {
      return NextResponse.json({
        error: `Já existem faltas registadas para ${conflictingAbsences.length} aluno(s) neste tempo lectivo, noutra disciplina. Cada aluno só pode ter uma falta por data e tempo.`,
        conflicts: conflictingAbsences.length,
      }, { status: 409 });
    }

    const alreadyRecordedIds = new Set(existingAbsences.map((absence) => absence.studentId));
    const newStudentIds = validStudentIds.filter((studentId) => !alreadyRecordedIds.has(studentId));
    const savedStudentIds = newStudentIds;
    if (savedStudentIds.length) {
      await prisma.absence.createMany({
        data: savedStudentIds.map((studentId) => ({ studentId, subject, dia, tempo, faultType, notes: "" })),
        skipDuplicates: true,
      });

      await createActivityLog({
        actorId: session.user.id,
        actorName: session.user.name ?? session.user.email ?? "Utilizador",
        action: "Registou faltas",
        entity: "Absence",
        entityId: null,
        details: {
          turmaId,
          subject,
          dia: date,
          tempo,
          studentIds: savedStudentIds,
          faultType,
          overwrittenStudentIds: existingAbsences.filter((absence) => savedStudentIds.includes(absence.studentId)).map((absence) => absence.studentId),
        },
      });
    }

    return NextResponse.json({ success: true, saved: savedStudentIds.length, alreadyRecorded: alreadyRecordedIds.size });
  } catch (error) {
    console.error("Attendance book save error:", error);
    return NextResponse.json({ error: "Não foi possível guardar o livro de ponto" }, { status: 500 });
  }
}
