import { Prisma, PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { getSchoolContext } from "@/lib/school-context";
import { hasCoordinatorPresentationAccess } from "@/lib/teacher-data";
import { hasTeacherSubjectAssignment } from "@/lib/teacher-subject-access";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

export const runtime = "nodejs";

declare global { var assessmentsPrisma: PrismaClient | undefined; }
const prisma = globalThis.assessmentsPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.assessmentsPrisma = prisma;

async function getAccess() {
  const session = await auth();
  if (!session?.user?.id) return { error: Response.json({ error: "Inicie sessão para gerir avaliações." }, { status: 401 }) };
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["COORDENADOR", "PROFESSOR"].includes(schoolContext.role) || !await hasCoordinatorPresentationAccess(session.user.id, schoolContext.schoolId)) {
    return { error: Response.json({ error: "Não tem acesso às avaliações desta escola." }, { status: 403 }) };
  }
  return { userId: session.user.id, schoolId: schoolContext.schoolId, role: schoolContext.role, closedAcademicYears: schoolContext.closedAcademicYears };
}

function parseQuestions(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) throw new Error("A avaliação deve ter entre 1 e 40 perguntas.");
  return value.map((item, index) => {
    if (!item || typeof item !== "object") throw new Error(`A pergunta ${index + 1} é inválida.`);
    const question = item as Record<string, unknown>;
    const prompt = typeof question.prompt === "string" ? question.prompt.trim().slice(0, 2000) : "";
    const type = question.type === "CHOICE" ? "CHOICE" : question.type === "OPEN" ? "OPEN" : "";
    const points = typeof question.points === "number" && Number.isFinite(question.points) ? question.points : 0;
    const options = Array.isArray(question.options)
      ? question.options.filter((option): option is string => typeof option === "string").map((option) => option.trim().slice(0, 300)).filter(Boolean).slice(0, 6)
      : [];
    if (!prompt || !type || points < 0 || points > 100) throw new Error(`Verifique o enunciado e a cotação da pergunta ${index + 1}.`);
    if (type === "CHOICE" && options.length < 2) throw new Error(`Adicione pelo menos duas opções à pergunta ${index + 1}.`);
    return { prompt, type, points, options: type === "CHOICE" ? options : [] };
  });
}

async function validateTurma(userId: string, schoolId: string, role: string, closedAcademicYears: string[], turmaId: string, subject: string) {
  const turma = await prisma.turma.findFirst({
    where: {
      id: turmaId,
      schoolId,
      ...academicYearAccessFilter(role, undefined, closedAcademicYears),
      teacherAssignments: { some: { teacher: { userId } } },
    },
    select: { id: true, subjects: { select: { name: true } }, matrizCurricular: { select: { classe: true } } },
  });
  if (!turma) throw new Error("Não tem acesso à turma escolhida.");
  if (!turma.subjects.some((entry) => entry.name === subject)) throw new Error("A disciplina não pertence à turma escolhida.");
  if (!await hasTeacherSubjectAssignment(prisma, userId, turma.id, subject)) throw new Error("Não está atribuído a esta disciplina nesta turma.");
  if (!turma.matrizCurricular) throw new Error("Configure a matriz curricular da turma antes de criar avaliações.");
  return { id: turma.id, level: `${turma.matrizCurricular.classe}.ª classe` };
}

export async function GET() {
  const access = await getAccess();
  if ("error" in access) return access.error;
  const assessments = await prisma.assessment.findMany({
    where: {
      schoolId: access.schoolId,
      userId: access.userId,
      OR: [
        { turmaId: null },
        { turma: { academicYear: { notIn: access.closedAcademicYears } } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    include: { lessonPlan: { select: { id: true, title: true, subject: true, level: true, objectives: true, lessonDetails: true, resourceUrls: true, turmaId: true, files: { select: { resource: { select: { id: true, name: true, contentType: true, size: true, url: true } } } } } } },
  });
  return Response.json({ assessments: assessments.map(({ lessonPlan, ...assessment }) => ({ ...assessment, lessonPlan: lessonPlan ? { ...lessonPlan, files: lessonPlan.files.map(({ resource }) => resource) } : null })) }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  if (Number(request.headers.get("content-length") ?? 0) > 100_000) return Response.json({ error: "O pedido excede o tamanho permitido." }, { status: 413 });
  try {
    const body = await request.json();
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
    const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 120) : "";
    const lessonPlanId = typeof body.lessonPlanId === "string" ? body.lessonPlanId.trim() : "";
    const instructions = typeof body.instructions === "string" ? body.instructions.trim().slice(0, 8000) : "";
    const turmaId = typeof body.turmaId === "string" && body.turmaId ? body.turmaId : null;
    const duration = body.duration === null || body.duration === "" ? null : Number(body.duration);
    const questions = parseQuestions(body.questions);
    const id = typeof body.id === "string" ? body.id : "";
    if (!title || !subject || !turmaId || !lessonPlanId) return Response.json({ error: "O título, o plano de aula, a turma e a disciplina são obrigatórios." }, { status: 400 });
    if (duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 300)) return Response.json({ error: "A duração deve estar entre 1 e 300 minutos." }, { status: 400 });
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const turma = await validateTurma(access.userId, access.schoolId, access.role, access.closedAcademicYears, turmaId, subject);
    const lessonPlan = await prisma.lessonPlan.findFirst({
      where: { id: lessonPlanId, schoolId: access.schoolId, userId: access.userId },
      select: { id: true, subject: true, turmaId: true, title: true },
    });
    if (!lessonPlan) return Response.json({ error: "O plano de aula não foi encontrado nesta escola ou não lhe pertence." }, { status: 400 });
    if (lessonPlan.turmaId !== turma.id) return Response.json({ error: "O plano de aula deve pertencer à mesma turma da avaliação." }, { status: 400 });
    if (lessonPlan.subject.trim().toLocaleLowerCase() !== subject.toLocaleLowerCase()) return Response.json({ error: "A disciplina do plano de aula deve corresponder à disciplina da avaliação." }, { status: 400 });
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, lessonPlan.turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    const data = { title, subject, level: turma.level, instructions, turmaId: turma.id, lessonPlanId: lessonPlan.id, duration, questions: questions as Prisma.InputJsonValue };
    const assessment = id
      ? await prisma.$transaction(async (transaction) => {
          const owned = await transaction.assessment.findFirst({ where: { id, schoolId: access.schoolId, userId: access.userId }, select: { id: true, turmaId: true } });
          if (!owned) throw new Error("Avaliação não encontrada.");
          if (owned.turmaId && await isTurmaAcademicYearClosed(prisma, access.schoolId, owned.turmaId)) throw new Error(ACADEMIC_YEAR_CLOSED_MESSAGE);
          return transaction.assessment.update({ where: { id }, data });
        })
      : await prisma.assessment.create({ data: { ...data, schoolId: access.schoolId, userId: access.userId } });
    return Response.json({ assessment }, { status: id ? 200 : 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível guardar a avaliação." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  try {
    const body = await request.json();
    const id = typeof body.id === "string" ? body.id : "";
    const assessment = await prisma.assessment.findFirst({ where: { id, schoolId: access.schoolId, userId: access.userId }, select: { turmaId: true } });
    if (!assessment) return Response.json({ error: "Avaliação não encontrada." }, { status: 404 });
    if (assessment.turmaId && await isTurmaAcademicYearClosed(prisma, access.schoolId, assessment.turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const result = await prisma.assessment.deleteMany({ where: { id, schoolId: access.schoolId, userId: access.userId } });
    if (!result.count) return Response.json({ error: "Avaliação não encontrada." }, { status: 404 });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Não foi possível eliminar a avaliação." }, { status: 400 });
  }
}
