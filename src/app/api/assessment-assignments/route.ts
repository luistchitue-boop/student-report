import { Prisma, PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { getSchoolContext } from "@/lib/school-context";
import { getCoordinatorPresentationTurmas, hasCoordinatorPresentationAccess } from "@/lib/teacher-data";

export const runtime = "nodejs";

declare global { var assessmentAssignmentsPrisma: PrismaClient | undefined; }
const prisma = globalThis.assessmentAssignmentsPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.assessmentAssignmentsPrisma = prisma;

async function getAccess() {
  const session = await auth();
  if (!session?.user?.id) return { error: Response.json({ error: "Inicie sessão para gerir trabalhos e notas." }, { status: 401 }) };
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "COORDENADOR" || !await hasCoordinatorPresentationAccess(session.user.id, schoolContext.schoolId)) {
    return { error: Response.json({ error: "Não tem acesso à gestão de avaliações desta escola." }, { status: 403 }) };
  }
  return {
    userId: session.user.id,
    schoolId: schoolContext.schoolId,
    closedAcademicYears: schoolContext.closedAcademicYears,
  };
}

async function getAuthorizedTurmaIds(userId: string) {
  const turmas = await getCoordinatorPresentationTurmas(userId);
  return new Set(turmas.map(({ id }) => id));
}

export async function GET() {
  const access = await getAccess();
  if ("error" in access) return access.error;
  const assignments = await prisma.assessmentAssignment.findMany({
    where: {
      schoolId: access.schoolId,
      userId: access.userId,
      turma: { academicYear: { notIn: access.closedAcademicYears } },
    },
    orderBy: { updatedAt: "desc" },
    include: {
      assessment: { select: { id: true, title: true, subject: true, level: true, questions: true } },
      turma: { select: { id: true, name: true } },
      grades: {
        orderBy: { student: { rosterOrder: "asc" } },
        include: { student: { select: { id: true, name: true, active: true, rosterOrder: true } } },
      },
    },
  });
  const assignedTurmaIds = await getAuthorizedTurmaIds(access.userId);
  const visibleAssignments = assignments.filter((assignment) => assignedTurmaIds.has(assignment.turmaId));
  return Response.json({ assignments: visibleAssignments }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  if (Number(request.headers.get("content-length") ?? 0) > 40_000) return Response.json({ error: "O pedido excede o tamanho permitido." }, { status: 413 });
  try {
    const body = await request.json();
    const assessmentId = typeof body.assessmentId === "string" ? body.assessmentId : "";
    const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
    const dueAt = typeof body.dueAt === "string" && body.dueAt ? new Date(`${body.dueAt}T23:59:59.999Z`) : null;
    if (!assessmentId || !turmaId) return Response.json({ error: "Selecione uma avaliação e uma turma." }, { status: 400 });
    if (dueAt && Number.isNaN(dueAt.getTime())) return Response.json({ error: "A data de entrega é inválida." }, { status: 400 });
    const authorizedTurmaIds = await getAuthorizedTurmaIds(access.userId);
    if (!authorizedTurmaIds.has(turmaId)) return Response.json({ error: "Não tem acesso à turma escolhida." }, { status: 403 });
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const [assessment, turma] = await Promise.all([
      prisma.assessment.findFirst({ where: { id: assessmentId, schoolId: access.schoolId, userId: access.userId } }),
      prisma.turma.findFirst({ where: { id: turmaId, schoolId: access.schoolId }, select: { id: true, students: { where: { active: true }, select: { id: true } } } }),
    ]);
    if (!assessment) return Response.json({ error: "Avaliação não encontrada." }, { status: 404 });
    if (!turma) return Response.json({ error: "Turma não encontrada." }, { status: 404 });
    if (assessment.turmaId && assessment.turmaId !== turmaId) return Response.json({ error: "Esta avaliação está associada a outra turma." }, { status: 400 });
    const questions = Array.isArray(assessment.questions) ? assessment.questions : [];
    const maxScore = questions.reduce<number>((total, question) => {
      if (!question || typeof question !== "object" || Array.isArray(question)) return total;
      const points = (question as Record<string, unknown>).points;
      return total + (typeof points === "number" && Number.isFinite(points) && points > 0 ? points : 0);
    }, 0);
    if (maxScore <= 0) return Response.json({ error: "A avaliação precisa de uma cotação total superior a zero para ser atribuída." }, { status: 400 });

    const assignment = await prisma.$transaction(async (transaction) => {
      const created = await transaction.assessmentAssignment.create({
        data: {
          schoolId: access.schoolId,
          userId: access.userId,
          assessmentId,
          turmaId,
          maxScore,
          dueAt,
          grades: { create: turma.students.map(({ id: studentId }) => ({ studentId })) },
        },
        include: {
          assessment: { select: { id: true, title: true, subject: true, level: true, questions: true } },
          turma: { select: { id: true, name: true } },
          grades: { orderBy: { student: { rosterOrder: "asc" } }, include: { student: { select: { id: true, name: true, active: true, rosterOrder: true } } } },
        },
      });
      return created;
    });
    return Response.json({ assignment }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ error: "Esta avaliação já foi atribuída a essa turma." }, { status: 409 });
    }
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível atribuir a avaliação." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  if (Number(request.headers.get("content-length") ?? 0) > 150_000) return Response.json({ error: "O pedido excede o tamanho permitido." }, { status: 413 });
  try {
    const body = await request.json();
    const assignmentId = typeof body.assignmentId === "string" ? body.assignmentId : "";
    if (!assignmentId || !Array.isArray(body.grades) || body.grades.length > 500) return Response.json({ error: "Os dados das notas são inválidos." }, { status: 400 });
    const assignment = await prisma.assessmentAssignment.findFirst({
      where: { id: assignmentId, schoolId: access.schoolId, userId: access.userId },
      select: { id: true, turmaId: true, maxScore: true },
    });
    if (!assignment) return Response.json({ error: "Trabalho não encontrado." }, { status: 404 });
    const authorizedTurmaIds = await getAuthorizedTurmaIds(access.userId);
    if (!authorizedTurmaIds.has(assignment.turmaId)) return Response.json({ error: "Não tem acesso à turma deste trabalho." }, { status: 403 });
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, assignment.turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    const currentStudents = await prisma.studentAssessmentGrade.findMany({ where: { assignmentId }, select: { studentId: true } });
    const validStudentIds = new Set(currentStudents.map(({ studentId }) => studentId));
    const seenStudentIds = new Set<string>();
    const grades: Array<{ studentId: string; score: number | null; feedback: string }> = (body.grades as unknown[]).map((entry) => {
      if (!entry || typeof entry !== "object") throw new Error("Uma das notas é inválida.");
      const value = entry as Record<string, unknown>;
      if (typeof value.studentId !== "string" || !validStudentIds.has(value.studentId) || seenStudentIds.has(value.studentId)) throw new Error("Um aluno selecionado não pertence a este trabalho.");
      seenStudentIds.add(value.studentId);
      const score = value.score === null || value.score === "" || value.score === undefined ? null : Number(value.score);
      if (score !== null && (!Number.isFinite(score) || score < 0 || score > assignment.maxScore)) throw new Error(`A nota deve estar entre 0 e ${assignment.maxScore}.`);
      const feedback = typeof value.feedback === "string" ? value.feedback.trim().slice(0, 5000) : "";
      return { studentId: value.studentId, score, feedback };
    });

    await prisma.$transaction(grades.map(({ studentId, score, feedback }) => prisma.studentAssessmentGrade.update({
      where: { assignmentId_studentId: { assignmentId, studentId } },
      data: { score, feedback },
    })));
    const gradedCount = grades.filter(({ score }) => score !== null).length;
    return Response.json({ success: true, saved: grades.length, gradedCount });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível guardar as notas." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  try {
    const body = await request.json();
    const assignmentId = typeof body.assignmentId === "string" ? body.assignmentId : "";
    const assignment = await prisma.assessmentAssignment.findFirst({ where: { id: assignmentId, schoolId: access.schoolId, userId: access.userId }, select: { id: true, turmaId: true } });
    if (!assignment) return Response.json({ error: "Trabalho não encontrado." }, { status: 404 });
    const authorizedTurmaIds = await getAuthorizedTurmaIds(access.userId);
    if (!authorizedTurmaIds.has(assignment.turmaId)) return Response.json({ error: "Não tem acesso à turma deste trabalho." }, { status: 403 });
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, assignment.turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    await prisma.assessmentAssignment.delete({ where: { id: assignmentId } });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Não foi possível eliminar o trabalho." }, { status: 400 });
  }
}
