export type BoletimTrimester = "I" | "II" | "III";

export function getBulletinTrimesterForReportMonth(month: number): BoletimTrimester | null {
  return month === 11 ? "I" : month === 3 ? "II" : month === 7 ? "III" : null;
}

export function trimesterCalendarBounds(academicYear: string, trimester: BoletimTrimester) {
  const startYear = Number(academicYear.slice(0, 4));
  if (!Number.isInteger(startYear) || startYear < 1900 || startYear > 9998) throw new RangeError("Ano lectivo inválido.");
  const startMonth = trimester === "I" ? 8 : trimester === "II" ? 0 : 3;
  const year = trimester === "I" ? startYear : startYear + 1;
  const endMonth = startMonth + 2;
  return { start: new Date(Date.UTC(year, startMonth, 1)), endExclusive: new Date(Date.UTC(year, endMonth + 1, 1)) };
}
