export type TrimesterStudentMarks = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  subjects: Array<{ disciplina: string; mt: number | null }>;
};

export type TrimesterSubjectStatistic = {
  subject: string;
  positiveCount: number;
  negativeCount: number;
  assessedCount: number;
  average: number | null;
  passRate: number | null;
  negativeRate: number | null;
};

export function aggregateTrimesterStatistics(students: readonly TrimesterStudentMarks[], gradeScale = 20) {
  const passMark = gradeScale / 2;
  const active = students;
  const subjectNames = [...new Set(active.flatMap((student) => student.subjects.map(({ disciplina }) => disciplina)))].sort((a, b) => a.localeCompare(b, "pt"));
  const subjects: TrimesterSubjectStatistic[] = subjectNames.map((subject) => {
    const marks = active.flatMap((student) => {
      const mt = student.subjects.find((entry) => entry.disciplina === subject)?.mt;
      return typeof mt === "number" && Number.isFinite(mt) ? [mt] : [];
    });
    const positiveCount = marks.filter((mt) => mt >= passMark).length;
    const negativeCount = marks.filter((mt) => mt < passMark).length;
    return {
      subject,
      positiveCount,
      negativeCount,
      assessedCount: marks.length,
      average: marks.length ? marks.reduce((sum, mt) => sum + mt, 0) / marks.length : null,
      passRate: marks.length ? positiveCount / marks.length * 100 : null,
      negativeRate: marks.length ? negativeCount / marks.length * 100 : null,
    };
  });
  const rankedStudents = active.flatMap((student) => {
    const marks = student.subjects.flatMap(({ mt }) => typeof mt === "number" && Number.isFinite(mt) ? [mt] : []);
    return marks.length ? [{ id: student.id, name: student.name, avatarUrl: student.avatarUrl ?? null, average: marks.reduce((sum, mt) => sum + mt, 0) / marks.length, assessedCount: marks.length }] : [];
  }).sort((a, b) => b.average - a.average || a.name.localeCompare(b.name, "pt") || a.id.localeCompare(b.id)).slice(0, 5);
  const allMarks = active.flatMap((student) => student.subjects.flatMap(({ mt }) => typeof mt === "number" && Number.isFinite(mt) ? [mt] : []));
  const leastPerformingSubject = subjects.filter((subject) => subject.average !== null).sort((a, b) => a.average! - b.average! || a.subject.localeCompare(b.subject, "pt"))[0] ?? null;

  return {
    activeStudentCount: active.length,
    assessedStudentCount: new Set(active.filter((student) => student.subjects.some(({ mt }) => typeof mt === "number" && Number.isFinite(mt))).map(({ id }) => id)).size,
    assessedMarkCount: allMarks.length,
    classAverage: allMarks.length ? allMarks.reduce((sum, mt) => sum + mt, 0) / allMarks.length : null,
    positiveCount: allMarks.filter((mt) => mt >= passMark).length,
    negativeCount: allMarks.filter((mt) => mt < passMark).length,
    negativeRate: allMarks.length ? allMarks.filter((mt) => mt < passMark).length / allMarks.length * 100 : null,
    leastPerformingSubject,
    subjects,
    topStudents: rankedStudents,
  };
}
