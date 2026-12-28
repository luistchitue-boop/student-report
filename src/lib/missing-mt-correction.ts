export type EditableTrimesterWeek = { weekStart: string; weekEnd: string; term: string };
export type MissingMtTrimester = "I" | "II" | "III";

export function getStudentsWithMissingMt<T extends { active: boolean; subjects: readonly S[] }, S extends { mt1?: number | null; mt2?: number | null; mt3?: number | null }>(students: readonly T[], trimester: MissingMtTrimester): Array<{ student: T; subjects: S[] }> {
  const mtKey = { I: "mt1", II: "mt2", III: "mt3" } as const;
  return students.flatMap((student) => {
    if (!student.active) return [];
    const subjects = student.subjects.filter((subject) => subject[mtKey[trimester]] == null);
    return subjects.length ? [{ student, subjects }] : [];
  });
}

function luandaDateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Produces editable Monday-Friday AC1 periods wholly inside a trimester, through the current week. */
export function getEditableTrimesterWeeks(academicYear: string, trimester: "I" | "II" | "III", now = new Date()): EditableTrimesterWeek[] {
  const startYear = Number(academicYear.slice(0, 4));
  if (!/^\d{4}\/\d{4}$/.test(academicYear) || !Number.isInteger(startYear) || startYear < 1900 || startYear > 9998 || Number(academicYear.slice(5)) !== startYear + 1) return [];
  const trimesterStart = trimester === "I" ? new Date(Date.UTC(startYear, 8, 1))
    : trimester === "II" ? new Date(Date.UTC(startYear + 1, 0, 1))
      : new Date(Date.UTC(startYear + 1, 3, 1));
  const trimesterEnd = trimester === "I" ? new Date(Date.UTC(startYear, 11, 1))
    : trimester === "II" ? new Date(Date.UTC(startYear + 1, 3, 1))
      : new Date(Date.UTC(startYear + 1, 6, 1));
  if (trimester === "I") trimesterStart.setUTCDate(7); // The school weekly calendar starts on or after 7 September.
  const firstMonday = new Date(trimesterStart);
  firstMonday.setUTCDate(firstMonday.getUTCDate() + ((8 - firstMonday.getUTCDay()) % 7));
  const todayKey = luandaDateKey(now);
  const periods: EditableTrimesterWeek[] = [];
  for (const monday = firstMonday; monday < trimesterEnd; monday.setUTCDate(monday.getUTCDate() + 7)) {
    const friday = new Date(monday);
    friday.setUTCDate(friday.getUTCDate() + 4);
    const weekStart = monday.toISOString().slice(0, 10);
    const weekEnd = friday.toISOString().slice(0, 10);
    if (friday >= trimesterEnd || weekStart > todayKey) continue;
    periods.push({ weekStart, weekEnd, term: `Semanal:${weekStart}:${weekEnd}` });
  }
  return periods;
}
