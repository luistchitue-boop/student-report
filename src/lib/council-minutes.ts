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