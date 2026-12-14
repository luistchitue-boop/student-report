export function formatCouncilGrade(value: number | string | null | undefined): string {
  if (value == null || typeof value === "string" && !value.trim()) return "";
  const grade = Number(value);
  if (!Number.isFinite(grade) || grade < 0 || grade > 20) return String(value);
  return grade.toFixed(2).padStart(5, "0");
}