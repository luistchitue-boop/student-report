import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";

export function academicYearAccessFilter(role: string, academicYear: string | undefined, closedAcademicYears: string[]) {
  if (role === "ADMIN" || role === "DIRECCAO") return { academicYear: academicYear ?? DEFAULT_ACADEMIC_YEAR };
  if (!closedAcademicYears.length) return {};
  return { academicYear: { notIn: closedAcademicYears } };
}
