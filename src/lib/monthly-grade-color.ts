export function monthlyGradeColor(value: number, gradeScale: number): [number, number, number] {
  return value >= gradeScale * 0.7 ? [57, 117, 93] : value >= gradeScale * 0.5 ? [215, 139, 48] : [194, 74, 67];
}

export function monthlyGradeCssColor(value: number | string | null | undefined, gradeScale: number): string | undefined {
  if (value == null || typeof value === "string" && !value.trim() || !Number.isFinite(gradeScale) || gradeScale <= 0) return undefined;
  const grade = Number(value);
  if (!Number.isFinite(grade) || grade < 0 || grade > gradeScale) return undefined;
  return `rgb(${monthlyGradeColor(grade, gradeScale).join(", ")})`;
}