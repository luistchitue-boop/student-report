import { PrismaClient, type Trimester } from "@prisma/client";
import { auth } from "@/auth";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { getSchoolContext } from "@/lib/school-context";
import { getGradePeriodClosureError } from "@/lib/grade-period-closures";

const prisma = new PrismaClient();

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const school = await getSchoolContext(session.user.id);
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
    return Response.json({ error: "Dados da nota inválidos." }, { status: 400 });
  }
  const { turmaId, studentId, subject, trimester, assessmentType, value } = body as Record<string, unknown>;
  if (typeof turmaId !== "string" || !turmaId.trim() || typeof studentId !== "string" || !studentId.trim()
    || typeof subject !== "string" || !subject.trim() || !["I", "II", "III"].includes(trimester as string)
    || assessmentType !== "NPT"
    || (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 20))) {
    return Response.json({ error: "Aluno, disciplina, trimestre, tipo ou valor da nota inválidos." }, { status: 400 });
  }

  const gradeType = "NPT" as const;
  const gradeTrimester = trimester as Trimester;
  const term = `Trimestral:${gradeTrimester}`;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const turma = await tx.turma.findFirst({
        where: {
          id: turmaId, schoolId: school.schoolId, academicYear: school.academicYear ?? DEFAULT_ACADEMIC_YEAR,
          ...(school.role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId: session.user!.id! } } } } : {}),
        },
        select: {
          id: true, gradeScale: true, educationType: true,
          subjects: { where: { name: subject }, select: { name: true } },
          matrizCurricular: { select: { classe: true, disciplinas: { where: { disciplina: subject }, select: { id: true, temExameFinal: true } } } },
        },
      });
      if (!turma) return { status: 404, error: "Turma não encontrada ou sem permissão." } as const;
      if (await isTurmaAcademicYearClosed(tx, school.schoolId, turmaId)) return { status: 423, error: ACADEMIC_YEAR_CLOSED_MESSAGE } as const;
      const closureError = await getGradePeriodClosureError(tx, turmaId, { periodType: "TRIMESTER", periodKey: gradeTrimester, assessmentType: "NPT" });
      if (closureError) return { status: 403, error: closureError } as const;
      const matrix = turma.matrizCurricular;
      const config = matrix?.disciplinas[0];
      if (!matrix || ![10, 11, 12].includes(matrix.classe) || !config || !turma.subjects.length) {
        return { status: 400, error: "Configure uma disciplina e classe válidas para avaliações trimestrais." } as const;
      }
      if (value !== null && value > turma.gradeScale) return { status: 400, error: "A nota excede a escala da turma." } as const;
      if (turma.educationType === "ENSINO_TECNICO" && gradeTrimester === "III" && matrix.classe === 12 && config.temExameFinal) {
        return { status: 400, error: "As disciplinas com exame na 12.ª classe não têm NPT3." } as const;
      }

      // Serializa as gravações desta rota por aluno, incluindo quando ainda não existe Grade.
      const students = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Student" WHERE id = ${studentId} AND "turmaId" = ${turmaId} AND active = true FOR UPDATE`;
      if (!students.length) return { status: 400, error: "O aluno deve estar ativo nesta turma." } as const;

      const where = { studentId, subject, assessmentType: gradeType, trimester: gradeTrimester };
      await tx.grade.deleteMany({ where });
      if (value !== null) await tx.grade.create({ data: { ...where, term, value } });
      const field = gradeTrimester === "I" ? "npt1" : gradeTrimester === "II" ? "npt2" : "npt3";
      await tx.pautaAvaliacaoTrimestral.updateMany({
        where: { matrizDisciplinaId: config.id, studentId },
        data: { [field]: null },
      });
      return { status: 200 } as const;
    });

    if (result.status !== 200) return Response.json({ error: result.error }, { status: result.status });
    try {
      await createActivityLog({
        actorId: session.user.id, actorName: describeActorName(session.user),
        action: value === null ? "Removeu nota" : "Registou notas", entity: "Grade",
        details: { turmaId, subject, term, assessmentType: gradeType, trimester: gradeTrimester, studentIds: [studentId], values: [{ studentId, value }] },
      });
    } catch (error) {
      // A nota já foi confirmada; uma falha de auditoria não deve comunicar uma gravação falhada.
      console.error("Council grade activity log error:", error);
    }
    return Response.json({ success: true });
  } catch (error) {
    console.error("Council grade save error:", error);
    return Response.json({ error: "Não foi possível guardar a nota." }, { status: 500 });
  }
}