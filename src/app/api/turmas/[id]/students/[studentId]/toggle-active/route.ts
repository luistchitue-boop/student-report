import { auth } from "@/auth";
import { PrismaClient } from "@prisma/client";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; studentId: string }> }
) {
  try {
    const { id: turmaId, studentId } = await params;

    const session = await auth();
    if (!session?.user?.id) {
      return Response.json({ message: "Não autorizado" }, { status: 401 });
    }
    const schoolContext = await getSchoolContext(session.user.id);
    if (!schoolContext) return Response.json({ message: "Selecione uma escola autorizada." }, { status: 403 });

    const isAdmin = schoolContext.role === "ADMIN";

    // Verify the coordinator owns this turma
    const turma = await prisma.turma.findFirst({
      where: isAdmin
        ? { id: turmaId, schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) }
        : { id: turmaId, schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
      select: { id: true },
    });

    if (!turma) {
      return Response.json({ message: "Turma não encontrada ou sem permissão" }, { status: 403 });
    }
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, turmaId)) return Response.json({ message: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    // Verify the student belongs to this turma
    const student = await prisma.student.findFirst({
      where: { id: studentId, turmaId, turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } },
      select: { turmaId: true, active: true },
    });

    if (!student) {
      return Response.json({ message: "Aluno não encontrado" }, { status: 404 });
    }

    // Toggle the active status
    const updatedStudent = await prisma.student.update({
      where: { id: studentId },
      data: { active: !student.active },
      select: { id: true, active: true },
    });

    return Response.json(updatedStudent);
  } catch (error) {
    console.error("Error toggling student active status:", error);
    return Response.json(
      { message: "Erro ao guardar o estado do aluno" },
      { status: 500 }
    );
  }
}
