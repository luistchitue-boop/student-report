import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { getCoordinatorPresentationTurmas } from "@/lib/teacher-data";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";

export const runtime = "nodejs";

declare global { var fortnightPlansPrisma: PrismaClient | undefined; }
const prisma = globalThis.fortnightPlansPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.fortnightPlansPrisma = prisma;

const ANALYSIS_ITEMS = ["RENDIMENTO_GERAL", "BAIXO_DESEMPENHO", "NECESSIDADES_ESPECIAIS"] as const;

async function getAccess() {
  const session = await auth();
  if (!session?.user?.id) return { error: Response.json({ error: "Inicie sessão para gerir planificações." }, { status: 401 }) };
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) {
    return { error: Response.json({ error: "Não tem acesso às planificações desta escola." }, { status: 403 }) };
  }
  return { userId: session.user.id, schoolId: schoolContext.schoolId, closedAcademicYears: schoolContext.closedAcademicYears };
}

function parseDate(value: unknown) {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("A data da próxima planificação é inválida.");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error("A data da próxima planificação é inválida.");
  return date;
}

function parseText(value: unknown, field: string, required: boolean, maxLength: number) {
  const text = typeof value === "string" ? value.trim() : "";
  if (required && !text) throw new Error(`Preencha o campo “${field}”.`);
  if (text.length > maxLength) throw new Error(`O campo “${field}” excede o limite permitido.`);
  return text;
}

async function validateTurma(userId: string, turmaId: string, subject: string) {
  const turmas = await getCoordinatorPresentationTurmas(userId);
  const turma = turmas.find((item) => item.id === turmaId);
  if (!turma) throw new Error("Não tem acesso à turma escolhida.");
  if (!turma.subjects.includes(subject)) throw new Error("Não está atribuído à disciplina escolhida nesta turma.");
  return turma;
}

const includeTurma = { turma: { select: { name: true, matrizCurricular: { select: { classe: true } } } } } as const;

export async function GET() {
  const access = await getAccess();
  if ("error" in access) return access.error;
  const plans = await prisma.fortnightPlan.findMany({
    where: {
      schoolId: access.schoolId,
      userId: access.userId,
      turma: { academicYear: { notIn: access.closedAcademicYears } },
    },
    orderBy: { updatedAt: "desc" },
    include: includeTurma,
  });
  return Response.json({ plans }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  if (Number(request.headers.get("content-length") ?? 0) > 40_000) return Response.json({ error: "O pedido excede o tamanho permitido." }, { status: 413 });

  try {
    const body = await request.json();
    const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
    const subject = parseText(body.subject, "Disciplina", true, 120);
    const analysisItems: string[] = Array.isArray(body.analysisItems)
      ? [...new Set((body.analysisItems as unknown[]).filter((item): item is string => typeof item === "string"))]
      : [];
    if (analysisItems.length > ANALYSIS_ITEMS.length || analysisItems.some((item) => !ANALYSIS_ITEMS.includes(item as typeof ANALYSIS_ITEMS[number]))) {
      throw new Error("A análise inicial contém opções inválidas.");
    }
    if (!turmaId) throw new Error("Selecione a turma.");

    await validateTurma(access.userId, turmaId, subject);
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const id = typeof body.id === "string" ? body.id : "";
    const data = {
      turmaId,
      subject,
      nextPlanningDate: parseDate(body.nextPlanningDate),
      analysisItems,
      week1Summary: parseText(body.week1Summary, "Sumário da 1.ª semana", true, 8000),
      week1Objective: parseText(body.week1Objective, "Objectivo da 1.ª semana", true, 8000),
      week1Methodology: parseText(body.week1Methodology, "Metodologia da 1.ª semana", true, 8000),
      week1Homework: parseText(body.week1Homework, "Tarefa para casa da 1.ª semana", false, 8000),
      week2Summary: parseText(body.week2Summary, "Sumário da 2.ª semana", true, 8000),
      week2Objective: parseText(body.week2Objective, "Objectivo da 2.ª semana", true, 8000),
      week2Methodology: parseText(body.week2Methodology, "Metodologia da 2.ª semana", true, 8000),
      week2Homework: parseText(body.week2Homework, "Tarefa para casa da 2.ª semana", false, 8000),
    };

    const plan = id
      ? await prisma.$transaction(async (transaction) => {
          const owned = await transaction.fortnightPlan.findFirst({
            where: { id, schoolId: access.schoolId, userId: access.userId },
            select: { id: true, turmaId: true },
          });
          if (!owned) throw new Error("Planificação não encontrada.");
          if (await isTurmaAcademicYearClosed(prisma, access.schoolId, owned.turmaId)) throw new Error(ACADEMIC_YEAR_CLOSED_MESSAGE);
          return transaction.fortnightPlan.update({ where: { id }, data, include: includeTurma });
        })
      : await prisma.fortnightPlan.create({ data: { ...data, schoolId: access.schoolId, userId: access.userId }, include: includeTurma });

    return Response.json({ plan }, { status: id ? 200 : 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Não foi possível guardar a planificação." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const access = await getAccess();
  if ("error" in access) return access.error;
  try {
    const body = await request.json();
    const id = typeof body.id === "string" ? body.id : "";
    const plan = await prisma.fortnightPlan.findFirst({
      where: { id, schoolId: access.schoolId, userId: access.userId },
      select: { turmaId: true },
    });
    if (!plan) return Response.json({ error: "Planificação não encontrada." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, access.schoolId, plan.turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    await prisma.fortnightPlan.deleteMany({ where: { id, schoolId: access.schoolId, userId: access.userId } });
    return Response.json({ success: true });
  } catch {
    return Response.json({ error: "Não foi possível eliminar a planificação." }, { status: 400 });
  }
}