import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { saveStudentRosterOrder } from "@/lib/student-roster-order";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";

const prisma = new PrismaClient();

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado." }, { status: 401 });
  const context = await getSchoolContext(session.user.id);
  if (!context || context.role !== "ADMIN") return Response.json({ error: "Apenas administradores podem ordenar alunos." }, { status: 403 });
  try {
    const { id } = await params;
    const body = await request.json();
    const ids = body?.studentIds;
    if (!Array.isArray(ids) || ids.length > 5000 || ids.some((value) => typeof value !== "string" || !value) || new Set(ids).size !== ids.length) {
      return Response.json({ error: "A lista de alunos é inválida." }, { status: 400 });
    }
    const turma = await prisma.turma.findFirst({
      where: { id, schoolId: context.schoolId, academicYear: context.academicYear },
      select: { id: true },
    });
    if (!turma) return Response.json({ error: "Turma não encontrada ou sem permissão." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, context.schoolId, id)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const ordered = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM "Turma" WHERE id = ${id} FOR UPDATE`;
      const active = await transaction.student.findMany({ where: { turmaId: id, active: true }, select: { id: true } });
      if (ids.some((studentId: string) => !active.some((student) => student.id === studentId))) return null;
      return saveStudentRosterOrder(transaction, id, ids);
    }, { maxWait: 10000, timeout: 60000 });
    if (ordered === null) return Response.json({ error: "A lista contém alunos que não estão ativos nesta turma. Carregue o PDF novamente." }, { status: 400 });
    return Response.json({ ordered });
  } catch (error) {
    console.error("Student roster order error:", error);
    return Response.json({ error: "Não foi possível guardar a ordem dos alunos." }, { status: 500 });
  }
}