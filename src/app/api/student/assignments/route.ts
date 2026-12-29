import { Prisma, PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";

export const runtime = "nodejs";

declare global { var studentAssignmentsPrisma: PrismaClient | undefined; }
const prisma = globalThis.studentAssignmentsPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.studentAssignmentsPrisma = prisma;

async function getStudentContext() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "STUDENT" || !session.user.studentIdentityId) {
    return { error: Response.json({ error: "Inicie sessão com uma conta de aluno." }, { status: 401 }) };
  }
  const identity = await prisma.studentIdentity.findFirst({
    where: { id: session.user.studentIdentityId, active: true, activatedAt: { not: null }, school: { isActive: true } },
    select: {
      id: true,
      schoolId: true,
      students: {
        where: { active: true, turma: { academicYear: DEFAULT_ACADEMIC_YEAR } },
        select: { id: true, turmaId: true, turma: { select: { name: true } } },
      },
    },
  });
  if (!identity) return { error: Response.json({ error: "A conta de aluno não está ativa." }, { status: 403 }) };
  const closedYears = await prisma.academicYearClosure.findMany({ where: { schoolId: identity.schoolId }, select: { academicYear: true } });
  const students = closedYears.some(({ academicYear }) => academicYear === DEFAULT_ACADEMIC_YEAR) ? [] : identity.students;
  return { identity, students };
}

function shapeQuestions(value: Prisma.JsonValue) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const item = entry as Record<string, Prisma.JsonValue>;
    return [{
      prompt: typeof item.prompt === "string" ? item.prompt : "",
      type: item.type === "CHOICE" ? "CHOICE" as const : "OPEN" as const,
      points: typeof item.points === "number" ? item.points : 0,
      options: Array.isArray(item.options) ? item.options.filter((option): option is string => typeof option === "string") : [],
    }];
  });
}

export async function GET() {
  const context = await getStudentContext();
  if ("error" in context) return context.error;
  const { identity, students } = context;
  if (!students.length) return Response.json({ assignments: [] }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  const assignments = await prisma.assessmentAssignment.findMany({
    where: {
      schoolId: identity.schoolId,
      turmaId: { in: students.map(({ turmaId }) => turmaId) },
      turma: { academicYear: DEFAULT_ACADEMIC_YEAR },
    },
    orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
    include: {
      assessment: { select: { id: true, title: true, subject: true, level: true, duration: true, instructions: true, questions: true, turmaId: true, lessonPlan: { select: { id: true, title: true, subject: true, objectives: true, lessonDetails: true, resourceUrls: true, turmaId: true, files: { select: { resource: { select: { name: true, url: true, contentType: true, size: true } } } } } } } },
      turma: { select: { id: true, name: true } },
      grades: { where: { studentId: { in: students.map(({ id }) => id) } }, select: { id: true, studentId: true, answers: true, submittedAt: true, score: true, feedback: true } },
    },
  });
  const results = await Promise.all(assignments.map(async (assignment) => {
    const rosterStudent = students.find((student) => student.turmaId === assignment.turmaId);
    if (!rosterStudent) return null;
    let grade = assignment.grades.find((entry) => entry.studentId === rosterStudent.id);
    if (!grade) {
      grade = await prisma.studentAssessmentGrade.upsert({
        where: { assignmentId_studentId: { assignmentId: assignment.id, studentId: rosterStudent.id } },
        create: { assignmentId: assignment.id, studentId: rosterStudent.id },
        update: {},
        select: { id: true, studentId: true, answers: true, submittedAt: true, score: true, feedback: true },
      });
    }
    const linkedPlan = assignment.assessment.lessonPlan;
    const lessonPlan = linkedPlan
      && linkedPlan.turmaId === assignment.turmaId
      && assignment.assessment.turmaId === assignment.turmaId
      && linkedPlan.subject.trim().toLocaleLowerCase() === assignment.assessment.subject.trim().toLocaleLowerCase()
      ? {
          id: linkedPlan.id,
          title: linkedPlan.title,
          objectives: linkedPlan.objectives,
          lessonDetails: linkedPlan.lessonDetails,
          resourceUrls: linkedPlan.resourceUrls.filter((url) => /^https?:\/\//i.test(url)),
          files: linkedPlan.files.map(({ resource }) => ({ name: resource.name, url: resource.url, contentType: resource.contentType, size: resource.size })),
        }
      : null;
    return {
      id: assignment.id,
      title: assignment.assessment.title,
      subject: assignment.assessment.subject,
      level: assignment.assessment.level,
      duration: assignment.assessment.duration,
      instructions: assignment.assessment.instructions,
      lessonPlan,
      questions: shapeQuestions(assignment.assessment.questions),
      turmaName: assignment.turma.name,
      dueAt: assignment.dueAt,
      maxScore: assignment.maxScore,
      answers: Array.isArray(grade.answers) ? grade.answers.filter((answer): answer is string => typeof answer === "string") : [],
      submittedAt: grade.submittedAt,
      score: grade.submittedAt && grade.score !== null ? grade.score : null,
      feedback: grade.submittedAt && grade.score !== null ? grade.feedback : null,
    };
  }));
  return Response.json({ assignments: results.filter((item) => item !== null) }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function PATCH(request: Request) {
  const context = await getStudentContext();
  if ("error" in context) return context.error;
  if (Number(request.headers.get("content-length") ?? 0) > 500_000) return Response.json({ error: "As respostas excedem o tamanho permitido." }, { status: 413 });
  try {
    const body = await request.json();
    const assignmentId = typeof body.assignmentId === "string" ? body.assignmentId : "";
    const submit = body.submit === true;
    if (!assignmentId || !Array.isArray(body.answers) || body.answers.length > 40 || body.answers.some((answer: unknown) => typeof answer !== "string")) {
      return Response.json({ error: "As respostas enviadas são inválidas." }, { status: 400 });
    }
    const students = context.students;
    if (!students.length) return Response.json({ error: "Não existe uma turma ativa associada à sua conta." }, { status: 403 });
    const assignment = await prisma.assessmentAssignment.findFirst({
      where: {
        id: assignmentId,
        schoolId: context.identity.schoolId,
        turmaId: { in: students.map(({ turmaId }) => turmaId) },
        turma: { academicYear: DEFAULT_ACADEMIC_YEAR },
      },
      include: { assessment: { select: { questions: true } } },
    });
    if (!assignment) return Response.json({ error: "Trabalho não encontrado na sua turma." }, { status: 404 });
    if (assignment.dueAt && assignment.dueAt.getTime() < Date.now()) return Response.json({ error: "O prazo deste trabalho terminou." }, { status: 423 });
    const rosterStudent = students.find((student) => student.turmaId === assignment.turmaId);
    if (!rosterStudent) return Response.json({ error: "Não foi encontrada a sua matrícula nesta turma." }, { status: 403 });
    const grade = await prisma.studentAssessmentGrade.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: rosterStudent.id } },
      select: { id: true, submittedAt: true },
    });
    if (!grade) return Response.json({ error: "Este trabalho ainda não foi atribuído à sua conta." }, { status: 404 });
    if (grade.submittedAt) return Response.json({ error: "O trabalho já foi entregue e não pode ser alterado." }, { status: 409 });

    const questions = shapeQuestions(assignment.assessment.questions);
    if (body.answers.length !== questions.length) return Response.json({ error: "O número de respostas não corresponde à avaliação." }, { status: 400 });
    const answers: string[] = body.answers.map((answer: string) => answer.trim().slice(0, 10000));
    for (const [index, question] of questions.entries()) {
      if (question.type === "CHOICE" && answers[index] && !question.options.includes(answers[index])) {
        return Response.json({ error: `A resposta à pergunta ${index + 1} não é uma opção válida.` }, { status: 400 });
      }
      if (submit && !answers[index]) return Response.json({ error: `Responda à pergunta ${index + 1} antes de entregar.` }, { status: 400 });
    }
    const saved = await prisma.studentAssessmentGrade.updateMany({
      where: { id: grade.id, submittedAt: null },
      data: { answers: answers as Prisma.InputJsonValue, ...(submit ? { submittedAt: new Date() } : {}) },
    });
    if (!saved.count) return Response.json({ error: "O trabalho já foi entregue e não pode ser alterado." }, { status: 409 });
    return Response.json({ success: true, submitted: submit });
  } catch (error) {
    console.error("Student assessment submission error:", error);
    return Response.json({ error: "Não foi possível guardar as respostas." }, { status: 500 });
  }
}
