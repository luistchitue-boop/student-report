import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { isTurmaDateClosed, isTurmaWeeklyPeriodClosed } from "@/lib/closed-periods";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isStudentAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";
import { getGradeAssessmentClosureError } from "@/lib/grade-period-closures";
import { getTeacherAssignedSubjectNames, hasTeacherSubjectAssignment } from "@/lib/teacher-subject-access";

const prisma = new PrismaClient();

async function isGradeTermClosed(turmaId: string, term: string, prismaClient: PrismaClient) {
  const match = /^Semanal:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(term);
  if (!match) return false;
  const weekStart = new Date(`${match[1]}T00:00:00.000Z`);
  const weekEnd = new Date(`${match[2]}T23:59:59.999Z`);
  if (Number.isNaN(weekStart.getTime()) || Number.isNaN(weekEnd.getTime())) return false;
  return isTurmaWeeklyPeriodClosed(turmaId, weekStart, weekEnd, prismaClient);
}

function normalizeDay(dateInput: string) {
  return new Date(`${dateInput}T12:00:00Z`);
}

export async function GET(request: NextRequest) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) return NextResponse.json({ error: "Selecione uma escola autorizada." }, { status: 403 });
  if (!["ADMIN", "COORDENADOR", "DIRECCAO", "PROFESSOR"].includes(schoolContext.role)) return NextResponse.json({ error: "Sem permissão para consultar registos." }, { status: 403 });
  try {
    const { searchParams } = new URL(request.url);
    const studentId = searchParams.get("studentId");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const term = searchParams.get("term");

    if (!studentId) {
      return NextResponse.json({ error: "studentId is required" }, { status: 400 });
    }

    if (!from || !to) {
      return NextResponse.json({ error: "Date range is required" }, { status: 400 });
    }

    const fromDate = new Date(`${from}T00:00:00Z`);
    const toDate = new Date(`${to}T23:59:59.999Z`);

    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime()) || fromDate > toDate) {
      return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
    }

    const isAdmin = schoolContext.role === "ADMIN";
    const isDireccao = schoolContext.role === "DIRECCAO";
    const student = await prisma.student.findFirst({
      where: isAdmin
        ? { id: studentId, turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } }
        : isDireccao
          ? { id: studentId, turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), OR: [{ teacherAssignments: { some: { teacher: { userId: session.user.id } } } }, { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } }] } }
        : {
            id: studentId,
            turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
          },
      select: { id: true, turma: { select: { id: true, gradeScale: true } } },
    });

    if (!student) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    const assignedSubjects = schoolContext.role === "COORDENADOR" || schoolContext.role === "PROFESSOR" ? await getTeacherAssignedSubjectNames(prisma, session.user.id, student.turma.id) : null;
    const subjectFilter = assignedSubjects === null ? {} : { subject: { in: assignedSubjects } };
    const [grades, absences] = await Promise.all([
      prisma.grade.findMany({
        where: {
          studentId: student.id,
          ...subjectFilter,
          ...(term ? { term } : { createdAt: { gte: fromDate, lte: toDate } }),
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.absence.findMany({
        where: {
          studentId: student.id,
          ...subjectFilter,
          dia: {
            gte: fromDate,
            lte: toDate,
          },
        },
        orderBy: { dia: "asc" },
      }),
    ]);

    return NextResponse.json({
      success: true,
      gradeScale: student.turma.gradeScale,
      grades: grades.map((grade) => ({
        id: grade.id,
        studentId: grade.studentId,
        subject: grade.subject,
        value: grade.value,
        term: grade.term,
        assessmentType: grade.assessmentType,
        trimester: grade.trimester,
        createdAt: grade.createdAt.toISOString(),
      })),
      absences: absences.map((absence) => ({
        id: absence.id,
        studentId: absence.studentId,
        subject: absence.subject,
        dia: absence.dia.toISOString(),
        tempo: absence.tempo,
        faultType: absence.faultType,
        notes: absence.notes ?? "",
        justified: absence.justified,
        justificationTitle: absence.justificationTitle ?? "",
        justificationNotes: absence.justificationNotes ?? "",
        hasAttachment: Boolean(absence.attachmentUrl),
        attachmentName: absence.attachmentName,
        createdAt: absence.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error("Student record fetch error:", error);
    return NextResponse.json({ error: "Não foi possível carregar o registo do aluno" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["ADMIN", "COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) {
    return NextResponse.json({ error: "Sem permissão para alterar registos." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const studentId = body.studentId ?? body.absences?.[0]?.studentId;

    if (!studentId) {
      return NextResponse.json({ error: "studentId is required" }, { status: 400 });
    }

    const isAdmin = schoolContext.role === "ADMIN";
    const student = await prisma.student.findFirst({
      where: isAdmin
        ? { id: studentId, turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } }
        : {
            id: studentId,
            turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
          },
      select: { turma: { select: { id: true, gradeScale: true, educationType: true, subjects: { select: { name: true } } } } },
    });

    if (!student) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    const subjectNames = new Set(student.turma.subjects.map((subject) => subject.name));

    if (body.grades) {
      if (schoolContext.role === "COORDENADOR") return NextResponse.json({ error: "Os coordenadores podem consultar as pautas, mas não registar notas em nome dos professores." }, { status: 403 });
      const grades = (Array.isArray(body.grades) ? body.grades : []) as Array<{ subject: string; value: unknown; term?: string; assessmentType?: string | null; trimester?: string | null }>;
      const validEntries = grades.filter((entry) => {
        const numericValue = Number(entry.value);
        return subjectNames.has(entry.subject) && entry.value !== undefined && entry.value !== null && entry.value !== "" && Number.isFinite(numericValue) && numericValue >= 0 && numericValue <= student.turma.gradeScale;
      });
      if (schoolContext.role === "PROFESSOR") {
        for (const subject of new Set(validEntries.map((entry) => entry.subject))) {
          if (!await hasTeacherSubjectAssignment(prisma, session.user.id, student.turma.id, subject)) return NextResponse.json({ error: "Não está atribuído a uma ou mais disciplinas deste aluno." }, { status: 403 });
        }
      }

      for (const entry of validEntries) {
        const assessmentType = typeof entry.assessmentType === "string" && ["AC2", "NPP", "NPT"].includes(entry.assessmentType) ? entry.assessmentType : null;
        const trimester = typeof entry.trimester === "string" && ["I", "II", "III"].includes(entry.trimester) ? entry.trimester : null;
        const term = typeof entry.term === "string" ? entry.term : "Semanal";
        const gradeClosureError = await getGradeAssessmentClosureError(prisma, student.turma.id, assessmentType, trimester, term);
        if (gradeClosureError) return NextResponse.json({ error: gradeClosureError }, { status: 403 });
        if (term.startsWith("Semanal:")) {
          const termParts = term.split(":");
          if (termParts.length === 3) {
            const weekStart = new Date(`${termParts[1]}T00:00:00Z`);
            const weekEnd = new Date(`${termParts[2]}T23:59:59.999Z`);
            const periodClosed = await isTurmaWeeklyPeriodClosed(student.turma.id, weekStart, weekEnd, prisma);
            if (periodClosed) return NextResponse.json({ error: `O período semanal de ${termParts[1]} está fechado. Não é possível registar notas.` }, { status: 403 });
          }
        }
      }

      for (const entry of validEntries) {
        const numericValue = Number(entry.value);
        const createdGrade = await prisma.grade.create({
          data: {
            studentId,
            subject: entry.subject,
            value: numericValue,
            term: entry.term ?? "Semanal",
            ...(entry.assessmentType && ["AC2", "NPP", "NPT"].includes(entry.assessmentType) ? { assessmentType: entry.assessmentType as "AC2" | "NPP" | "NPT" } : {}),
            ...(entry.trimester && ["I", "II", "III"].includes(entry.trimester) ? { trimester: entry.trimester as "I" | "II" | "III" } : {}),
          },
        });

        await createActivityLog({
          actorId: session.user.id,
          actorName: describeActorName(session.user),
          action: "Registou nota",
          entity: "Grade",
          entityId: createdGrade.id,
          details: {
            studentId,
            subject: entry.subject,
            term: entry.term ?? "Semanal",
            value: numericValue,
          },
        });
      }

      return NextResponse.json({ success: true, saved: grades.length });
    }

    if (body.absences) {
      const absences = Array.isArray(body.absences) ? body.absences : [];

      if (schoolContext.role !== "ADMIN") {
        const requestedSubjects = new Set<string>();
        for (const entry of absences) {
          if (entry && entry.studentId === studentId && typeof entry.subject === "string" && subjectNames.has(entry.subject)) requestedSubjects.add(entry.subject);
        }
        for (const subject of requestedSubjects) {
          if (!await hasTeacherSubjectAssignment(prisma, session.user.id, student.turma.id, subject)) return NextResponse.json({ error: "Não está atribuído a uma ou mais disciplinas deste aluno." }, { status: 403 });
        }
      }

      for (const entry of absences) {
        if (!entry.studentId || entry.studentId !== studentId || !subjectNames.has(entry.subject) || !entry.dia) {
          continue;
        }

        const dia = normalizeDay(entry.dia);
        if (await isTurmaDateClosed(student.turma.id, dia, prisma)) return NextResponse.json({ error: "O período desta data está fechado para esta turma. Não é possível registar faltas." }, { status: 403 });

        const faultType = entry.faultType === "AUSENCIA_NA_SALA" ? "AUSENCIA_NA_SALA" : "FALTA_DE_MATERIAL";

        const existingSlot = await prisma.absence.findUnique({
          where: { studentId_dia_tempo: { studentId: entry.studentId, dia, tempo: entry.tempo } },
          select: { id: true, subject: true },
        });
        if (existingSlot) {
          const error = existingSlot.subject === entry.subject
            ? "Esta falta já está registada para o aluno nesta disciplina, data e tempo lectivo."
            : "Este aluno já tem uma falta registada neste tempo lectivo noutra disciplina.";
          return NextResponse.json({ error }, { status: 409 });
        }

        const savedAbsence = await prisma.absence.upsert({
          where: {
            studentId_dia_tempo: {
              studentId: entry.studentId,
              dia,
              tempo: entry.tempo,
            },
          },
          update: {
            tempo: entry.tempo,
            faultType,
            notes: entry.notes ?? "",
            createdAt: new Date(),
          },
          create: {
            studentId: entry.studentId,
            subject: entry.subject,
            dia,
            tempo: entry.tempo,
            faultType,
            notes: entry.notes ?? "",
          },
        });

        await createActivityLog({
          actorId: session.user.id,
          actorName: describeActorName(session.user),
          action: "Registou falta",
          entity: "Absence",
          entityId: savedAbsence.id,
          details: {
            studentId: entry.studentId,
            subject: entry.subject,
            dia: entry.dia,
            tempo: entry.tempo,
            faultType,
            notes: entry.notes ?? "",
          },
        });
      }

      return NextResponse.json({ success: true, saved: absences.length });
    }

    return NextResponse.json({ error: "No valid payload provided" }, { status: 400 });
  } catch (error) {
    console.error("Student record save error:", error);
    return NextResponse.json({ error: "Não foi possível guardar o registo do aluno" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["ADMIN", "COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) return NextResponse.json({ error: "Sem permissão para alterar registos." }, { status: 403 });

  try {
    const body = await request.json();
    const type = body.type === "absence" ? "absence" : body.type === "grade" ? "grade" : "";
    const id = typeof body.id === "string" ? body.id : "";
    if (!type || !id) return NextResponse.json({ error: "Record type and id are required" }, { status: 400 });

    const isAdmin = schoolContext.role === "ADMIN";

    if (type === "grade") {
      if (schoolContext.role === "COORDENADOR") return NextResponse.json({ error: "Os coordenadores podem consultar as pautas, mas não alterar notas em nome dos professores." }, { status: 403 });
      const value = Number(body.value);
      if (!Number.isFinite(value) || value < 0) return NextResponse.json({ error: "Grade must be valid" }, { status: 400 });
      const grade = await prisma.grade.findFirst({
        where: isAdmin
          ? { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } }
          : { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } } } },
        include: { student: { include: { turma: { select: { id: true, gradeScale: true, academicYear: true, educationType: true, subjects: { select: { name: true } } } } } } },
      });
      if (!grade) return NextResponse.json({ error: "Grade not found" }, { status: 404 });
      if (!isAdmin && (!await hasTeacherSubjectAssignment(prisma, session.user.id, grade.student.turma.id, grade.subject))) return NextResponse.json({ error: "Não está atribuído a esta disciplina." }, { status: 403 });
      if (await isStudentAcademicYearClosed(prisma, schoolContext.schoolId, grade.studentId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
      if (value > grade.student.turma.gradeScale) return NextResponse.json({ error: `Grade must be between 0 and ${grade.student.turma.gradeScale}` }, { status: 400 });
      const subject = typeof body.subject === "string" ? body.subject : grade.subject;
      if (!grade.student.turma.subjects.some((entry) => entry.name === subject)) return NextResponse.json({ error: "Subject does not belong to this turma" }, { status: 400 });
      if (!isAdmin && !await hasTeacherSubjectAssignment(prisma, session.user.id, grade.student.turma.id, subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina." }, { status: 403 });
      const targetTerm = typeof body.term === "string" ? body.term : grade.term;
      if (await isGradeTermClosed(grade.student.turma.id, grade.term, prisma) || await isGradeTermClosed(grade.student.turma.id, targetTerm, prisma)) {
        return NextResponse.json({ error: "O período semanal desta nota está fechado para esta turma." }, { status: 403 });
      }
      const nextAssessmentType = body.assessmentType === undefined ? grade.assessmentType : body.assessmentType;
      const nextTrimester = body.trimester === undefined ? grade.trimester : body.trimester;
      const oldGradeClosureError = await getGradeAssessmentClosureError(prisma, grade.student.turma.id, grade.assessmentType, grade.trimester, grade.term);
      const newGradeClosureError = await getGradeAssessmentClosureError(prisma, grade.student.turma.id, nextAssessmentType, nextTrimester, targetTerm);
      if (oldGradeClosureError || newGradeClosureError) return NextResponse.json({ error: oldGradeClosureError ?? newGradeClosureError }, { status: 403 });
      const updated = await prisma.grade.update({ where: { id }, data: { value, subject, term: targetTerm, assessmentType: nextAssessmentType, trimester: nextTrimester } });
      await createActivityLog({
        actorId: session.user.id,
        actorName: describeActorName(session.user),
        action: "Atualizou a nota",
        entity: "Grade",
        entityId: updated.id,
        details: {
          studentId: grade.studentId,
          subject,
          value,
          term: typeof body.term === "string" ? body.term : grade.term,
        },
      });
      return NextResponse.json({ success: true, record: updated });
    }

      const absence = await prisma.absence.findFirst({
        where: isAdmin
          ? { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } }
          : { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } } } },
        include: { student: { select: { id: true, turmaId: true, turma: { select: { subjects: { select: { name: true } } } } } } },
      });
    if (!absence) return NextResponse.json({ error: "Absence not found" }, { status: 404 });
    if (!isAdmin && !await hasTeacherSubjectAssignment(prisma, session.user.id, absence.student.turmaId, absence.subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina." }, { status: 403 });
    if (await isStudentAcademicYearClosed(prisma, schoolContext.schoolId, absence.studentId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const subject = typeof body.subject === "string" ? body.subject : absence.subject;
    if (!absence.student.turma.subjects.some((entry) => entry.name === subject)) return NextResponse.json({ error: "Subject does not belong to this turma" }, { status: 400 });
    if (!isAdmin && !await hasTeacherSubjectAssignment(prisma, session.user.id, absence.student.turmaId, subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina." }, { status: 403 });
    const dia = typeof body.dia === "string" ? normalizeDay(body.dia) : absence.dia;
    const tempo = typeof body.tempo === "string" ? body.tempo : absence.tempo;
    if (await isTurmaDateClosed(absence.student.turmaId, absence.dia, prisma) || await isTurmaDateClosed(absence.student.turmaId, dia, prisma)) {
      return NextResponse.json({ error: "O período desta falta está fechado para esta turma." }, { status: 403 });
    }
    const conflictingAbsence = await prisma.absence.findFirst({
      where: { studentId: absence.studentId, dia, tempo, NOT: { id: absence.id } },
      select: { id: true },
    });
    if (conflictingAbsence) return NextResponse.json({ error: "Cada aluno só pode ter uma falta por data e tempo lectivo, independentemente da disciplina." }, { status: 409 });
    const faultType = body.faultType === "AUSENCIA_NA_SALA" ? "AUSENCIA_NA_SALA" : body.faultType === "FALTA_DE_MATERIAL" ? "FALTA_DE_MATERIAL" : absence.faultType;
    const updated = await prisma.absence.update({ where: { id }, data: { subject, dia, tempo, faultType, notes: typeof body.notes === "string" ? body.notes : absence.notes } });
    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Atualizou a falta",
      entity: "Absence",
      entityId: updated.id,
      details: {
        studentId: absence.studentId,
        subject,
        dia: dia.toISOString(),
        tempo,
        faultType,
        notes: typeof body.notes === "string" ? body.notes : absence.notes,
      },
    });
    return NextResponse.json({ success: true, record: updated });
  } catch (error) {
    console.error("Student record update error:", error);
    return NextResponse.json({ error: "Não foi possível atualizar o registo do aluno" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["ADMIN", "COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) return NextResponse.json({ error: "Sem permissão para alterar registos." }, { status: 403 });

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const id = searchParams.get("id");
    if (!id || (type !== "grade" && type !== "absence")) return NextResponse.json({ error: "Record type and id are required" }, { status: 400 });

    const isAdmin = schoolContext.role === "ADMIN";

    if (type === "grade") {
      if (schoolContext.role === "COORDENADOR") return NextResponse.json({ error: "Os coordenadores podem consultar as pautas, mas não eliminar notas em nome dos professores." }, { status: 403 });
      const grade = await prisma.grade.findFirst({
        where: isAdmin
          ? { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } }
          : { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } } } },
        include: { student: { select: { id: true, turmaId: true } } },
      });
      if (!grade) return NextResponse.json({ error: "Grade not found" }, { status: 404 });
      if (!isAdmin && !await hasTeacherSubjectAssignment(prisma, session.user.id, grade.student.turmaId, grade.subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina." }, { status: 403 });
      if (await isStudentAcademicYearClosed(prisma, schoolContext.schoolId, grade.studentId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
      const gradeClosureError = await getGradeAssessmentClosureError(prisma, grade.student.turmaId, grade.assessmentType, grade.trimester, grade.term);
      if (gradeClosureError) return NextResponse.json({ error: gradeClosureError }, { status: 403 });
      if (await isGradeTermClosed(grade.student.turmaId, grade.term, prisma)) return NextResponse.json({ error: "O período semanal desta nota está fechado para esta turma." }, { status: 403 });
      await prisma.grade.delete({ where: { id } });
      await createActivityLog({
        actorId: session.user.id,
        actorName: describeActorName(session.user),
        action: "Eliminou nota",
        entity: "Grade",
        entityId: id,
        details: {
          studentId: grade.studentId,
          subject: grade.subject,
          value: grade.value,
          term: grade.term,
        },
      });
    } else {
      const absence = await prisma.absence.findFirst({
        where: isAdmin
          ? { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } }
          : { id, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } } } },
        include: { student: { select: { id: true, turmaId: true } } },
      });
      if (!absence) return NextResponse.json({ error: "Absence not found" }, { status: 404 });
      if (!isAdmin && !await hasTeacherSubjectAssignment(prisma, session.user.id, absence.student.turmaId, absence.subject)) return NextResponse.json({ error: "Não está atribuído a esta disciplina." }, { status: 403 });
      if (await isStudentAcademicYearClosed(prisma, schoolContext.schoolId, absence.studentId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
      if (await isTurmaDateClosed(absence.student.turmaId, absence.dia, prisma)) return NextResponse.json({ error: "O período desta falta está fechado para esta turma." }, { status: 403 });
      await prisma.absence.delete({ where: { id } });
      await createActivityLog({
        actorId: session.user.id,
        actorName: describeActorName(session.user),
        action: "Eliminou falta",
        entity: "Absence",
        entityId: id,
        details: {
          studentId: absence.studentId,
          subject: absence.subject,
          dia: absence.dia.toISOString(),
          tempo: absence.tempo,
          faultType: absence.faultType,
        },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Student record delete error:", error);
    return NextResponse.json({ error: "Não foi possível eliminar o registo do aluno" }, { status: 500 });
  }
}
