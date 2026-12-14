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