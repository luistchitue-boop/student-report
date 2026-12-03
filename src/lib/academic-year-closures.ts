import type { PrismaClient } from "@prisma/client";

export const ACADEMIC_YEAR_CLOSED_MESSAGE = "Este ano lectivo está fechado. Não é possível registar ou alterar dados das turmas.";

type PrismaReader = Pick<PrismaClient, "academicYearClosure" | "turma" | "student">;

export async function isAcademicYearClosed(prisma: PrismaReader, schoolId: string, academicYear: string) {
  const closure = await prisma.academicYearClosure.findUnique({
    where: { schoolId_academicYear: { schoolId, academicYear } },
    select: { id: true },
  });
  return Boolean(closure);
}

export async function isTurmaAcademicYearClosed(prisma: PrismaReader, schoolId: string, turmaId: string) {
  const turma = await prisma.turma.findFirst({
    where: { id: turmaId, schoolId },
    select: { academicYear: true },
  });
  if (!turma) return false;
  return isAcademicYearClosed(prisma, schoolId, turma.academicYear);
}

export async function isStudentAcademicYearClosed(prisma: PrismaReader, schoolId: string, studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, turma: { schoolId } },
    select: { turma: { select: { academicYear: true } } },
  });
  if (!student) return false;
  return isAcademicYearClosed(prisma, schoolId, student.turma.academicYear);
}
