import { PrismaClient } from "@prisma/client";
import { getSchoolContext } from "@/lib/school-context";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

declare global {
  var prisma: PrismaClient | undefined;
}

const prisma = globalThis.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prisma = prisma;
}

export function buildStudentSlug(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type TurmaStudent = {
  id: string;
  name: string;
  age: number | null;
  attendance: string | null;
  active: boolean;
  avatarUrl: string | null;
  parents: Array<{ id: string; name: string; phone: string; email: string }>;
};

type CoordinatorTurmaRecord = {
  id: string;
  name: string;
  schedule: string | null;
  gradeScale: number;
  educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  isExamClass: boolean;
  academicYear: string;
  _count: { students: number };
  subjects: Array<{ name: string }>;
  students: TurmaStudent[];
};

function mapTurmaForCoordinator(turma: CoordinatorTurmaRecord) {
  const studentsWithAvatars = turma.students.filter((student) => typeof student.avatarUrl === "string" && student.avatarUrl.trim()).length;
  return {
    id: turma.id,
    name: turma.name,
    schedule: turma.schedule ?? "Sem horário definido",
    gradeScale: turma.gradeScale === 10 ? 10 : 20,
    educationType: turma.educationType,
    isExamClass: turma.isExamClass,
    academicYear: turma.academicYear,
    students: turma._count.students,
    avatarCoverage: turma._count.students ? Math.round((studentsWithAvatars / turma._count.students) * 100) : 0,
    subjects: turma.subjects.map((subject: { name: string }) => subject.name),
    roster: turma.students.map((student) => ({
      id: student.id,
      name: student.name,
      age: student.age ?? 0,
      attendance: student.attendance ?? "P",
      active: student.active,
      avatarUrl: student.avatarUrl,
      parents: student.parents,
    })),
  };
}

const turmaSelect = {
  id: true,
  name: true,
  schedule: true,
  _count: { select: { students: true } },
  gradeScale: true,
  educationType: true,
  isExamClass: true,
  academicYear: true,
  subjects: { orderBy: { name: "asc" as const }, select: { name: true } },
  students: {
    orderBy: { name: "asc" as const },
    select: {
      id: true, name: true, age: true, attendance: true, active: true, avatarUrl: true,
      parents: { orderBy: { name: "asc" as const }, select: { id: true, name: true, phone: true, email: true } },
    },
  },
};

export async function getCoordinatorTurmas(userId: string) {
  const schoolContext = await getSchoolContext(userId);
  if (!schoolContext) return [];

  if (schoolContext.role === "ADMIN") {
    return (await prisma.turma.findMany({
      where: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
      orderBy: { name: "asc" },
      select: turmaSelect,
    })).map(mapTurmaForCoordinator);
  }

  if (schoolContext.role === "DIRECCAO") {
    const turmas = await prisma.turma.findMany({
      where: {
        schoolId: schoolContext.schoolId,
        academicYear: schoolContext.academicYear,
        OR: [
          { teacherAssignments: { some: { teacher: { userId } } } },
          { direccaoAssignments: { some: { teacher: { userId } } } },
        ],
      },
      orderBy: { name: "asc" },
      select: turmaSelect,
    });
    return turmas.map(mapTurmaForCoordinator);
  }

  const coordinator = await prisma.teacher.findUnique({
    where: { userId },
    include: {
      turmaAssignments: {
        where: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } },
        include: { turma: { select: turmaSelect } },
      },
      subjectAssignments: {
        where: { subject: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } },
        select: { subject: { select: { id: true, name: true, turmaId: true } } },
      },
    },
  });
  if (!coordinator) return [];
  const assignedSubjectsByTurma = new Map<string, Set<string>>();
  for (const assignment of coordinator.subjectAssignments) {
    const subjects = assignedSubjectsByTurma.get(assignment.subject.turmaId) ?? new Set<string>();
    subjects.add(assignment.subject.name);
    assignedSubjectsByTurma.set(assignment.subject.turmaId, subjects);
  }
  const assignedTurmas = coordinator.turmaAssignments.map(({ turma }) => ({
    ...turma,
    subjects: turma.subjects.filter((subject) => assignedSubjectsByTurma.get(turma.id)?.has(subject.name)),
  }));
  return assignedTurmas.map(mapTurmaForCoordinator);
}

export async function getCoordinatorPresentationTurmas(userId: string) {
  const schoolContext = await getSchoolContext(userId);
  if (!schoolContext || !["COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) return [];

  const coordinator = await prisma.teacher.findUnique({
    where: { userId },
    select: {
      turmaAssignments: {
        where: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } },
        select: {
          turma: {
            select: {
              id: true,
              name: true,
              academicYear: true,
              subjects: { orderBy: { name: "asc" }, select: { name: true } },
              matrizCurricular: { select: { classe: true } },
            },
          },
        },
      },
      subjectAssignments: {
        where: { subject: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } },
        select: { subjectId: true, subject: { select: { turmaId: true, name: true } } },
      },
    },
  });

  const assignedSubjectsByTurma = new Map<string, Set<string>>();
  for (const assignment of coordinator?.subjectAssignments ?? []) {
    const subjects = assignedSubjectsByTurma.get(assignment.subject.turmaId) ?? new Set<string>();
    subjects.add(assignment.subject.name);
    assignedSubjectsByTurma.set(assignment.subject.turmaId, subjects);
  }
  return (coordinator?.turmaAssignments ?? [])
    .map(({ turma }) => ({ id: turma.id, name: turma.name, classe: turma.matrizCurricular?.classe ?? null, subjects: turma.subjects.filter(({ name }) => assignedSubjectsByTurma.get(turma.id)?.has(name)).map(({ name }) => name) }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function hasCoordinatorPresentationAccess(userId: string, schoolId: string) {
  const membership = await prisma.schoolMembership.findUnique({
    where: { schoolId_userId: { schoolId, userId } },
    select: { role: true, presentationAccess: { select: { schoolId: true } } },
  });
  return membership?.role === "PROFESSOR" || (membership?.role === "COORDENADOR" && Boolean(membership.presentationAccess));
}

export async function getCoordinatorTurmaById(userId: string, turmaId: string) {
  const turmas = await getCoordinatorTurmas(userId);
  return turmas.find((turma) => turma.id === turmaId) ?? null;
}

export async function getCoordinatorStudentBySlug(userId: string, turmaId: string, studentSlug: string) {
  const turma = await getCoordinatorTurmaById(userId, turmaId);
  if (!turma) return null;
  return turma.roster.find((student: { id: string; name: string }) => student.id === studentSlug) ?? turma.roster.find((student: { id: string; name: string }) => buildStudentSlug(student.name) === studentSlug) ?? null;
}
