import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { academicYearAccessFilter } from "@/lib/academic-year-access";
import { getSubjectPerformance } from "@/lib/turma-subject-performance";
import { getTeacherAssignedSubjectNames } from "@/lib/teacher-subject-access";

const prisma = new PrismaClient();

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) return NextResponse.json({ error: "Selecione uma escola autorizada." }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const turmaId = searchParams.get("turmaId") ?? "";
  const monthKeys = [...new Set(searchParams.getAll("month"))].sort();
  if (!turmaId || !monthKeys.length || monthKeys.some((monthKey) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey))) {
    return NextResponse.json({ error: "Turma e pelo menos um mês válido são obrigatórios." }, { status: 400 });
  }

  const selectedMonths = monthKeys.map((monthKey) => {
    const [year, month] = monthKey.split("-").map(Number);
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    return { key: monthKey, start, end };
  });
  if (selectedMonths.some(({ key, start }) => Number.isNaN(start.getTime()) || start.toISOString().slice(0, 7) !== key)) {
    return NextResponse.json({ error: "Um ou mais meses são inválidos." }, { status: 400 });
  }
  const monthSet = new Set(monthKeys);

  try {
    const role = schoolContext.role;
    const assignedSubjects = role === "COORDENADOR" ? await getTeacherAssignedSubjectNames(prisma, session.user.id, turmaId) : null;
    const assignedSubjectFilter = assignedSubjects === null ? {} : { subject: { in: assignedSubjects } };
    const accessFilter = role === "ADMIN"
      ? { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(role, schoolContext.academicYear, schoolContext.closedAcademicYears) }
      : role === "DIRECCAO"
        ? { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(role, schoolContext.academicYear, schoolContext.closedAcademicYears), OR: [
          { teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
          { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } },
        ] }
        : { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } };

    const turma = await prisma.turma.findFirst({
      where: { id: turmaId, ...accessFilter },
      select: {
        id: true,
        name: true,
        gradeScale: true,
        educationType: true,
        students: {
          where: { active: true },
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            grades: {
              where: {
                ...assignedSubjectFilter,
                OR: [
                  { assessmentType: null, OR: monthKeys.map((monthKey) => ({ term: { startsWith: `Semanal:${monthKey}` } })) },
                  { assessmentType: { in: ["AC2", "NPP", "NPT"] } },
                ],
              },
              select: { subject: true, value: true, term: true, assessmentType: true },
            },
            absences: {
              where: { ...assignedSubjectFilter, OR: selectedMonths.map(({ start, end }) => ({ dia: { gte: start, lt: end } })) },
              select: { justified: true },
            },
          },
        },
      },
    });
    if (!turma) return NextResponse.json({ error: "Turma não encontrada." }, { status: 404 });

    const weeklyTermPattern = /^Semanal:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;
    const students = turma.students.map((student) => {
      const monthGrades = student.grades.filter((grade) => {
        const match = weeklyTermPattern.exec(grade.term);
        return Boolean(match && monthSet.has(match[1].slice(0, 7)));
      });
      const applicableAssessmentTypes = turma.educationType === "ENSINO_GERAL" ? ["AC2", "NPT"] : ["NPP", "NPT"];
      const subjectComponents = new Map<string, Map<string, number[]>>();
      student.grades.forEach((grade) => {
        const component = grade.assessmentType ?? "AC1";
        if (component === "AC1" && !monthGrades.includes(grade)) return;
        if (component !== "AC1" && !applicableAssessmentTypes.includes(component)) return;
        const components = subjectComponents.get(grade.subject) ?? new Map<string, number[]>();
        const values = components.get(component) ?? [];
        values.push(Number(grade.value));
        components.set(component, values);
        subjectComponents.set(grade.subject, components);
      });
      const subjectAverageEntries = [...subjectComponents.entries()].flatMap(([subject, components]) => {
        const componentAverages = [...components.values()].map((values) => values.reduce((sum, value) => sum + value, 0) / values.length);
        return componentAverages.length ? [{ subject, average: componentAverages.reduce((sum, average) => sum + average, 0) / componentAverages.length }] : [];
      });
      const subjectAverages = subjectAverageEntries.map(({ average }) => average);
      const gradeAverage = subjectAverages.length
        ? subjectAverages.reduce((sum, average) => sum + average, 0) / subjectAverages.length
        : null;
      const justifiedAbsences = student.absences.filter((absence) => absence.justified).length;
      return {
        id: student.id,
        name: student.name,
        avatarUrl: student.avatarUrl,
        subjectAverageEntries,
        subjectAverages,
        gradeAverage: gradeAverage === null ? null : Math.round(gradeAverage * 10) / 10,
        gradeCount: monthGrades.length,
        absenceCount: student.absences.length,
        justifiedAbsenceCount: justifiedAbsences,
        unjustifiedAbsenceCount: student.absences.length - justifiedAbsences,
      };
    });

    const negativeThreshold = turma.gradeScale * 0.5;
    const highAverageThreshold = turma.gradeScale * 0.7;
    const studentsWithNegativeSubjectCounts = students.map((student) => ({
      student,
      negativeSubjects: student.subjectAverageEntries.filter(({ average }) => average < negativeThreshold),
    }));
    const highSubjectAverageStudents = students.filter((student) => student.subjectAverageEntries.length > 0 && student.subjectAverageEntries.every(({ average }) => average > highAverageThreshold));
    const subjectPerformance = getSubjectPerformance(turma.students, monthSet);
    const generalStatistics = {
      subjectPerformance,
      highSubjectAverageStudentCount: highSubjectAverageStudents.length,
      highSubjectAverageStudents: highSubjectAverageStudents.map(({ id, name, avatarUrl, subjectAverageEntries }) => ({ id, name, avatarUrl, subjects: subjectAverageEntries })),
      oneOrMoreNegativeSubjectAverageStudentCount: studentsWithNegativeSubjectCounts.filter(({ negativeSubjects }) => negativeSubjects.length >= 1).length,
      oneOrMoreNegativeSubjectAverageStudents: studentsWithNegativeSubjectCounts.filter(({ negativeSubjects }) => negativeSubjects.length >= 1).map(({ student: { id, name, avatarUrl }, negativeSubjects }) => ({ id, name, avatarUrl, subjects: negativeSubjects })),
      twoOrMoreNegativeSubjectAverageStudentCount: studentsWithNegativeSubjectCounts.filter(({ negativeSubjects }) => negativeSubjects.length >= 2).length,
      twoOrMoreNegativeSubjectAverageStudents: studentsWithNegativeSubjectCounts.filter(({ negativeSubjects }) => negativeSubjects.length >= 2).map(({ student: { id, name, avatarUrl }, negativeSubjects }) => ({ id, name, avatarUrl, subjects: negativeSubjects })),
      threeOrMoreNegativeSubjectAverageStudentCount: studentsWithNegativeSubjectCounts.filter(({ negativeSubjects }) => negativeSubjects.length >= 3).length,
      threeOrMoreNegativeSubjectAverageStudents: studentsWithNegativeSubjectCounts.filter(({ negativeSubjects }) => negativeSubjects.length >= 3).map(({ student: { id, name, avatarUrl }, negativeSubjects }) => ({ id, name, avatarUrl, subjects: negativeSubjects })),
    };

    const assessedStudents = students.filter((student) => student.gradeAverage !== null);
    const classAverage = assessedStudents.length
      ? assessedStudents.reduce((sum, student) => sum + (student.gradeAverage ?? 0), 0) / assessedStudents.length
      : null;
    const compareBestGrades = (a: typeof students[number], b: typeof students[number]) =>
      (b.gradeAverage ?? 0) - (a.gradeAverage ?? 0) || a.name.localeCompare(b.name, "pt");
    const compareWorstGrades = (a: typeof students[number], b: typeof students[number]) =>
      (a.gradeAverage ?? 0) - (b.gradeAverage ?? 0) || a.name.localeCompare(b.name, "pt");
    const compareFewestAbsences = (a: typeof students[number], b: typeof students[number]) =>
      a.absenceCount - b.absenceCount || a.name.localeCompare(b.name, "pt");
    const compareMostAbsences = (a: typeof students[number], b: typeof students[number]) =>
      b.absenceCount - a.absenceCount || a.name.localeCompare(b.name, "pt");

    return NextResponse.json({
      turmaName: turma.name,
      months: monthKeys,
      gradeScale: turma.gradeScale,
      studentCount: turma.students.length,
      assessedStudentCount: assessedStudents.length,
      classAverage: classAverage === null ? null : Math.round(classAverage * 10) / 10,
      absenceCount: students.reduce((sum, student) => sum + student.absenceCount, 0),
      justifiedAbsenceCount: students.reduce((sum, student) => sum + student.justifiedAbsenceCount, 0),
      unjustifiedAbsenceCount: students.reduce((sum, student) => sum + student.unjustifiedAbsenceCount, 0),
      bestGradeStudents: [...assessedStudents].sort(compareBestGrades).slice(0, 5),
      worstGradeStudents: [...assessedStudents].sort(compareWorstGrades).slice(0, 5),
      fewestAbsenceStudents: [...students].sort(compareFewestAbsences).slice(0, 5),
      mostAbsenceStudents: [...students].sort(compareMostAbsences).slice(0, 5),
      generalStatistics,
    });
  } catch (error) {
    console.error("Turma monthly statistics error:", error);
    return NextResponse.json({ error: "Não foi possível carregar as estatísticas mensais." }, { status: 500 });
  }
}