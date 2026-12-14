export function councilPeriodTrimester(periodKey: string): "I" | "II" | "III" {
  if (!periodKey.startsWith("TRIMESTRAL-")) return "III";
  const trimester = periodKey.slice("TRIMESTRAL-".length);
  return trimester === "I" || trimester === "II" || trimester === "III" ? trimester : "III";
}