export const DEFAULT_ACADEMIC_YEAR = "2026/2027";
export const ACADEMIC_YEARS = ["2026/2027", "2027/2028", "2028/2029", "2029/2030"] as const;
export type AcademicYear = (typeof ACADEMIC_YEARS)[number];

export function isAcademicYear(value: unknown): value is AcademicYear {
  return typeof value === "string" && ACADEMIC_YEARS.some((year) => year === value);
}
