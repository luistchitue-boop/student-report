export type CouncilMinutesTrimester = "I" | "II" | "III";

export type CouncilMinutesInputStudent = {
  id: string;
  name: string;
  active: boolean;
  subjects: readonly {
    disciplina: string;
    mt1?: number | null;
    mt2?: number | null;
    mt3?: number | null;
  }[];
};

export type CouncilMinutesSummaryStudent = {
  name: string;
  subjects: { name: string; mt: number }[];
};

export type CouncilMinutesSummary = {
  strugglingStudents: CouncilMinutesSummaryStudent[];
  exceptionalStudents: CouncilMinutesSummaryStudent[];
};

export type CouncilSubjectAverage = { name: string; average: number; studentCount: number };

/** Use one MT per active student, rank unrounded averages and break ties by subject name. */
export function lowestCouncilSubjectAverages(students: readonly CouncilMinutesInputStudent[], trimester: CouncilMinutesTrimester): CouncilSubjectAverage[] {
  const mtKey = { I: "mt1", II: "mt2", III: "mt3" } as const;
  const subjects = new Map<string, { total: number; count: number }>();
  for (const student of students) {
    if (!student.active) continue;
    const seen = new Set<string>();
    for (const subject of student.subjects) {
      const mt = subject[mtKey[trimester]];
      if (seen.has(subject.disciplina) || typeof mt !== "number" || !Number.isFinite(mt)) continue;
      seen.add(subject.disciplina);
      const current = subjects.get(subject.disciplina) ?? { total: 0, count: 0 };
      current.total += mt;
      current.count++;
      subjects.set(subject.disciplina, current);
    }
  }
  return [...subjects].map(([name, value]) => ({ name, average: value.total / value.count, studentCount: value.count }))
    .sort((a, b) => a.average - b.average || a.name.localeCompare(b.name, "pt-AO"))
    .slice(0, 3);
}

/** Classifies active students using only the selected trimester's MT values. */
export function classifyCouncilMinutesStudents(
  students: readonly CouncilMinutesInputStudent[],
  gradeScale: number,
  trimester: CouncilMinutesTrimester,
): CouncilMinutesSummary {
  const mtKey = { I: "mt1", II: "mt2", III: "mt3" } as const;
  const result: CouncilMinutesSummary = { strugglingStudents: [], exceptionalStudents: [] };

  for (const student of students) {
    if (!student.active) continue;

    const gradedSubjects = student.subjects.flatMap((subject) => {
      const mt = subject[mtKey[trimester]];
      return typeof mt === "number" && Number.isFinite(mt)
        ? [{ name: subject.disciplina, mt }]
        : [];
    });
    const negativeSubjects = gradedSubjects.filter((subject) => subject.mt < gradeScale / 2);

    if (negativeSubjects.length >= 2) {
      result.strugglingStudents.push({ name: student.name, subjects: negativeSubjects });
    }
    if (
      gradeScale === 20 &&
      student.subjects.length > 0 &&
      gradedSubjects.length === student.subjects.length &&
      gradedSubjects.every((subject) => subject.mt > 14)
    ) {
      result.exceptionalStudents.push({ name: student.name, subjects: gradedSubjects });
    }
  }

  return result;
}