/** Observations are stored as UTC calendar dates, independently of server timezone. */
export function observationPeriodBounds(start: Date, end: Date): { gte: Date; lt: Date } {
  const gte = new Date(Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()));
  const lt = new Date(Date.UTC(end.getFullYear(), end.getMonth(), end.getDate() + 1));
  return { gte, lt };
}

/** Use the latest recorded nonblank behaviour, even if a later week has none. */
export function latestRecordedBehavior(observations: readonly { weekStart: Date; behavior?: string | null }[]): string | null {
  let latestTime = -Infinity;
  let latest: string | null = null;
  for (const observation of observations) {
    const behavior = observation.behavior?.trim();
    const time = observation.weekStart.getTime();
    if (behavior && Number.isFinite(time) && time > latestTime) {
      latestTime = time;
      latest = behavior;
    }
  }
  return latest;
}

/** Match the last monthly report; never fall back to an earlier month. */
export function lastTrimesterMonthBehavior(observations: readonly { weekStart: Date; behavior?: string | null }[], endExclusive: Date): string | null {
  const start = Date.UTC(endExclusive.getUTCFullYear(), endExclusive.getUTCMonth() - 1, 1);
  const end = endExclusive.getTime();
  return latestRecordedBehavior(observations.filter(({ weekStart }) => weekStart.getTime() >= start && weekStart.getTime() < end));
}