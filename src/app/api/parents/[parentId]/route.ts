import { auth } from "@/auth";
import { PrismaClient } from "@prisma/client";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isStudentAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ parentId: string }> }
) {
  try {
    const { parentId } = await params;
    const session = await auth();

    if (!session?.user?.id) {
      return Response.json({ message: "Não autorizado" }, { status: 401 });
    }
    const schoolContext = await getSchoolContext(session.user.id);
    if (!schoolContext) return Response.json({ message: "Selecione uma escola autorizada." }, { status: 403 });

    // Get the parent to find the student and turma
    const parent = await prisma.parent.findFirst({
      where: { id: parentId, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } },
      select: { studentId: true, name: true, phone: true, email: true },
    });

    if (!parent) {
      return Response.json({ message: "Encarregado não encontrado" }, { status: 404 });
    }
    if (await isStudentAcademicYearClosed(prisma, schoolContext.schoolId, parent.studentId)) return Response.json({ message: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    // Verify the student belongs to a turma of this coordinator
    const student = await prisma.student.findUnique({
      where: { id: parent.studentId },
      select: { turmaId: true },
    });

    if (!student) {
      return Response.json({ message: "Aluno não encontrado" }, { status: 404 });
    }

    const isAdmin = schoolContext.role === "ADMIN";
    const isDireccao = schoolContext.role === "DIRECCAO";

    const turma = await prisma.turma.findFirst({
      where: isAdmin
        ? { id: student.turmaId, schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) }
        : isDireccao
          ? {
              id: student.turmaId,
              schoolId: schoolContext.schoolId,
              ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears),
              OR: [
                { teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
                { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } },
              ],
            }
          : { id: student.turmaId, schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
      select: { id: true },
    });

    if (!turma) {
      return Response.json(
        { message: "Sem permissão para editar este encarregado" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";

    if (!name || !phone) {
      return Response.json(
        { message: "Nome e telefone são obrigatórios" },
        { status: 400 }
      );
    }

    const updatedParent = await prisma.parent.update({
      where: { id: parentId },
      data: { name, phone, email },
      select: { id: true, name: true, phone: true, email: true },
    });

    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Atualizou os dados do encarregado",
      entity: "Parent",
      entityId: updatedParent.id,
      details: {
        studentId: parent.studentId,
        before: {
          name: parent.name,
          phone: parent.phone,
          email: parent.email,
        },
        after: {
          name: updatedParent.name,
          phone: updatedParent.phone,
          email: updatedParent.email,
        },
      },
    });

    return Response.json(updatedParent);
  } catch (error) {
    console.error("Error updating parent:", error);
    return Response.json(
      { message: "Erro ao guardar os dados do encarregado" },
      { status: 500 }
    );
  }
}
