import type { PrismaClient } from "@prisma/client";

type TeacherSubjectPrisma = Pick<PrismaClient, "teacherSubjectAssignment">;

/** A school staff member may edit a subject only when explicitly assigned to that subject in this turma. */
export async function hasTeacherSubjectAssignment(prisma: TeacherSubjectPrisma, userId: string, turmaId: string, subjectName: string) {
  const assignment = await prisma.teacherSubjectAssignment.findFirst({
    where: { teacher: { userId }, subject: { turmaId, name: subjectName } },
    select: { teacherId: true },
  });
  return Boolean(assignment);
}

export async function getTeacherAssignedSubjectNames(prisma: TeacherSubjectPrisma, userId: string, turmaId: string) {
  const assignments = await prisma.teacherSubjectAssignment.findMany({
    where: { teacher: { userId }, subject: { turmaId } },
    select: { subject: { select: { name: true } } },
  });
  return assignments.map(({ subject }) => subject.name);
}
