export type CouncilParticipants = { professores: string[]; direccao: string[] };

const marker = "COUNCIL_PARTICIPANTS_V1:";

function parseNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((name): name is string => typeof name === "string").map((name) => name.trim()).filter(Boolean);
}

/** Reads the current structured format and legacy plain-text participant lists. */
export function parseCouncilParticipants(value: string | null | undefined): CouncilParticipants {
  const text = value?.trim() ?? "";
  if (!text) return { professores: [], direccao: [] };
  if (text.startsWith(marker)) {
    try {
      const parsed = JSON.parse(text.slice(marker.length)) as Record<string, unknown>;
      return { professores: parseNames(parsed.professores), direccao: parseNames(parsed.direccao) };
    } catch { return { professores: [], direccao: [] }; }
  }
  return { professores: text.split(/[\n,;]+/).map((name) => name.trim()).filter(Boolean), direccao: [] };
}

export function serializeCouncilParticipants(value: CouncilParticipants): string {
  return `${marker}${JSON.stringify({ professores: parseNames(value.professores), direccao: parseNames(value.direccao) })}`;
}