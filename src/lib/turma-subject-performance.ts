export type SubjectPerformance = { subjects: string[]; average: number; studentCounts: number[] };

type StudentGrades = { grades: Array<{ subject: string; value: number; term: string; assessmentType: string | null }> };

// Weekly AC1 terms contain dates; trimester grades do not have a reliable month.
export function getSubjectPerformance(students: StudentGrades[], selectedMonths: Set<string>) {
  const subjects = new Map<string, number[]>();
  for (const student of students) {
    const bySubject = new Map<string, number[]>();
    for (const grade of student.grades) {
      const term = /^Semanal:(\d{4}-\d{2}-\d{2}):\d{4}-\d{2}-\d{2}$/.exec(grade.term);
      if (grade.assessmentType !== null || !term || !selectedMonths.has(term[1].slice(0, 7))) continue;
      const values = bySubject.get(grade.subject) ?? [];
      values.push(Number(grade.value));
      bySubject.set(grade.subject, values);
    }
    for (const [subject, values] of bySubject) {
      const averages = subjects.get(subject) ?? [];
      averages.push(values.reduce((sum, value) => sum + value, 0) / values.length);
      subjects.set(subject, averages);
    }
  }
  const averages = [...subjects].map(([subject, values]) => ({ subject, average: values.reduce((sum, value) => sum + value, 0) / values.length, studentCount: values.length }));
  if (!averages.length) return { highest: null, lowest: null };

  function extreme(direction: "highest" | "lowest"): SubjectPerformance {
    const value = direction === "highest" ? Math.max(...averages.map((entry) => entry.average)) : Math.min(...averages.map((entry) => entry.average));
    const tied = averages.filter((entry) => Math.abs(entry.average - value) < 1e-10).sort((a, b) => a.subject.localeCompare(b.subject, "pt"));
    return { subjects: tied.map((entry) => entry.subject), average: value, studentCounts: tied.map((entry) => entry.studentCount) };
  }
  return { highest: extreme("highest"), lowest: extreme("lowest") };
}