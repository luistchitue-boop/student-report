import { ConselhoTipo, PrismaClient, type Trimester } from "@prisma/client";
import { auth } from "@/auth";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { getSchoolContext } from "@/lib/school-context";

const prisma = new PrismaClient();

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const userId = session.user.id;
  const school = await getSchoolContext(userId);
  if (!school || !["ADMIN", "DIRECCAO"].includes(school.role)) {
    return Response.json({ error: "Acesso reservado à Administração e à Direção." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "O pedido deve conter JSON válido." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Dados da observação inválidos." }, { status: 400 });
  }
  const { turmaId, periodKey, studentId, note } = body as Record<string, unknown>;
  if (typeof turmaId !== "string" || !turmaId.trim() || typeof studentId !== "string" || !studentId.trim()
    || typeof periodKey !== "string" || !["TRIMESTRAL-I", "TRIMESTRAL-II", "TRIMESTRAL-III"].includes(periodKey)
    || typeof note !== "string" || note.length > 2000) {
    return Response.json({ error: "Turma, aluno, período ou observação inválidos (máximo de 2000 caracteres)." }, { status: 400 });
  }

  const trimester = periodKey.slice("TRIMESTRAL-".length) as Trimester;
  const observacao = note.trim();
  try {
    const result = await prisma.$transaction(async (tx) => {
      const turma = await tx.turma.findFirst({
        where: {
          id: turmaId, schoolId: school.schoolId, academicYear: school.academicYear ?? DEFAULT_ACADEMIC_YEAR,
          ...(school.role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId } } } } : {}),
        },
        select: { id: true },
      });
      if (!turma) return { status: 404, error: "Turma não encontrada ou sem permissão." } as const;
      if (await isTurmaAcademicYearClosed(tx, school.schoolId, turmaId)) return { status: 423, error: ACADEMIC_YEAR_CLOSED_MESSAGE } as const;
      const student = await tx.student.findFirst({ where: { id: studentId, turmaId, active: true }, select: { id: true } });
      if (!student) return { status: 400, error: "O aluno deve estar ativo nesta turma." } as const;

      const conselho = await tx.conselhoNotas.upsert({
        where: { turmaId_periodKey: { turmaId, periodKey } },
        create: { turmaId, periodKey, tipo: ConselhoTipo.TRIMESTRAL, trimester, meetingDate: new Date() },
        update: {},
        select: { id: true },
      });
      const saved = await tx.conselhoNotaAluno.upsert({
        where: { conselhoId_studentId: { conselhoId: conselho.id, studentId } },
        // A situação ainda não foi calculada; os restantes campos usam os defaults do modelo.
        create: { conselhoId: conselho.id, studentId, situacaoCalculada: "", observacao },
        update: { observacao },
        select: { id: true, observacao: true },
      });
      return { status: 200, saved } as const;
    });

    if (result.status !== 200) return Response.json({ error: result.error }, { status: result.status });
    try {
      await createActivityLog({
        actorId: userId, actorName: describeActorName(session.user),
        action: "Guardou observação do conselho", entity: "ConselhoNotaAluno", entityId: result.saved.id,
        details: { turmaId, periodKey, studentId },
      });
    } catch (error) {
      // A gravação já foi confirmada; a auditoria não deve alterar a resposta.
      console.error("Council note activity log error:", error);
    }
    return Response.json({ success: true, note: result.saved.observacao });
  } catch (error) {
    console.error("Council note save error:", error);
    return Response.json({ error: "Não foi possível guardar a observação do conselho." }, { status: 500 });
  }
}