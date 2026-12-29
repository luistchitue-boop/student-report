export type MeritStudentInput = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  turmaName: string;
  educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  subjects: Array<{ disciplina: string; mt: number | null }>;
};

export type MeritStudent = MeritStudentInput & { subjects: Array<{ disciplina: string; mt: number }> };

/** Merit board cutoff is strictly above 14/20; every configured subject MT must exist and qualify. */
export function selectMeritStudents(students: readonly MeritStudentInput[], gradeScale: number): MeritStudent[] {
  if (gradeScale !== 20) return [];
  return students.flatMap((student) => {
    if (!student.subjects.length || student.subjects.some(({ mt }) => typeof mt !== "number" || !Number.isFinite(mt) || mt <= 14)) return [];
    return [{ ...student, subjects: student.subjects as Array<{ disciplina: string; mt: number }> }];
  }).sort((a, b) => a.turmaName.localeCompare(b.turmaName, "pt") || a.name.localeCompare(b.name, "pt") || a.id.localeCompare(b.id));
}
