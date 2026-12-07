import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { generateStudentIdCardsPdf } from "@/lib/student-id-cards-pdf";

const prisma = new PrismaClient();

async function getAdminSchool() {
  const session = await auth();
  if (!session?.user?.id) return { error: Response.json({ error: "Não autenticado." }, { status: 401 }) };
  const context = await getSchoolContext(session.user.id);
  if (!context || context.role !== "ADMIN") return { error: Response.json({ error: "Apenas administradores podem aceder aos cartões da escola ativa." }, { status: 403 }) };
  return { context };
}

export async function GET() {
  const admin = await getAdminSchool();
  if ("error" in admin) return admin.error;
  try {
    const turmas = await prisma.turma.findMany({
      where: { schoolId: admin.context.schoolId, academicYear: admin.context.academicYear },
      orderBy: { name: "asc" },
      select: { id: true, name: true, students: { where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, avatarUrl: true } } },
    });
    const result = turmas.map((turma) => ({ ...turma, students: turma.students.map(({ avatarUrl, ...student }) => ({ ...student, hasAvatar: !!avatarUrl?.trim() })) }));
    return Response.json({ turmas: result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Student ID card roster error:", error);
    return Response.json({ error: "Não foi possível carregar as turmas." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await getAdminSchool();
  if ("error" in admin) return admin.error;
  try {
    const body = await request.json();
    const byIds = Array.isArray(body.studentIds);
    if (byIds ? !body.studentIds.length || body.studentIds.length > 500 || body.studentIds.some((id: unknown) => typeof id !== "string" || !id) : (typeof body.turmaId !== "string" || !body.turmaId || (body.studentId != null && (typeof body.studentId !== "string" || !body.studentId)))) {
      return Response.json({ error: "Selecione uma turma e um aluno válidos." }, { status: 400 });
    }
    const found = await prisma.student.findMany({
      where: {
        turma: { schoolId: admin.context.schoolId, academicYear: admin.context.academicYear },
        active: true,
        ...(byIds ? { id: { in: body.studentIds } } : { turmaId: body.turmaId, ...(body.studentId ? { id: body.studentId } : {}) }),
      },
      orderBy: [{ turma: { name: "asc" } }, { name: "asc" }],
      select: { id: true, name: true, avatarUrl: true, turma: { select: { name: true } } },
    });
    if (!found.length) return Response.json({ error: "Não existem alunos ativos para a seleção indicada." }, { status: 404 });
    const students = found.filter((student) => !!student.avatarUrl?.trim());
    if (!students.length) return Response.json({ error: "Nenhum dos alunos selecionados tem fotografia. Adicione as fotografias antes de gerar os cartões." }, { status: 422 });
    const pdf = await generateStudentIdCardsPdf(admin.context.school, students, admin.context.academicYear);
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="cartoes-de-aluno.pdf"', "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    console.error("Student ID card PDF error:", error);
    return Response.json({ error: "Não foi possível gerar os cartões de aluno." }, { status: 500 });
  }
}