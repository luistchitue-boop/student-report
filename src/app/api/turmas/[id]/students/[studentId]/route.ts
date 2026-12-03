import { auth } from "@/auth";
import { PrismaClient } from "@prisma/client";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";

const prisma = new PrismaClient();
const maxStudentNameLength = 160;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; studentId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado." }, { status: 401 });

  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") {
    return Response.json({ error: "Apenas administradores podem alterar o nome do aluno." }, { status: 403 });
  }

  try {
    const { id: turmaId, studentId } = await params;
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return Response.json({ error: "O nome do aluno é obrigatório." }, { status: 400 });
    if (name.length > maxStudentNameLength) {
      return Response.json({ error: `O nome não pode exceder ${maxStudentNameLength} caracteres.` }, { status: 400 });
    }

    const student = await prisma.student.findFirst({
      where: { id: studentId, turmaId, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
      select: { id: true, name: true },
    });
    if (!student) return Response.json({ error: "Aluno não encontrado." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    const updatedStudent = await prisma.student.update({
      where: { id: student.id },
      data: { name },
      select: { id: true, name: true },
    });

    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Alterou o nome do aluno",
      entity: "Student",
      entityId: student.id,
      details: { turmaId, previousName: student.name, newName: updatedStudent.name },
    });

    return Response.json({ success: true, student: updatedStudent });
  } catch (error) {
    console.error("Student name update error:", error);
    return Response.json({ error: "Não foi possível atualizar o nome do aluno." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; studentId: string }> }
) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return Response.json({ error: "Apenas administradores podem eliminar alunos." }, { status: 403 });

  try {
    const { id: turmaId, studentId } = await params;
    const student = await prisma.student.findFirst({
      where: { id: studentId, turmaId, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
      select: { id: true },
    });

    if (!student) return Response.json({ error: "Aluno não encontrado." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    await prisma.student.delete({ where: { id: student.id } });
    return Response.json({ success: true });
  } catch (error) {
    console.error("Student deletion error:", error);
    return Response.json({ error: "Não foi possível eliminar o aluno." }, { status: 500 });
  }
}