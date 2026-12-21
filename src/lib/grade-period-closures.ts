import type { GradeClosureAssessmentType, GradeClosurePeriodType, PrismaClient } from "@prisma/client";

export type GradeClosureContext = {
  periodType: GradeClosurePeriodType;
  periodKey: string;
  assessmentType: GradeClosureAssessmentType;
};

type GradeClosureReader = Pick<PrismaClient, "gradePeriodClosure">;

const TRIMESTERS = ["I", "II", "III"] as const;
const ASSESSMENT_TYPES = ["AC1", "AC2", "NPP", "NPT"] as const;

export function getGradeTrimesterMonths(academicYear: string, trimester: string) {
  const startYear = Number(academicYear.slice(0, 4));
  const ranges: Record<string, Array<[number, number]>> = {
    I: [[startYear, 9], [startYear, 10], [startYear, 11]],
    II: [[startYear + 1, 1], [startYear + 1, 2], [startYear + 1, 3]],
    III: [[startYear + 1, 4], [startYear + 1, 5], [startYear + 1, 6]],
  };
  return (ranges[trimester] ?? []).map(([year, month]) => `${year}-${String(month).padStart(2, "0")}`);
}

export function isGradeClosurePeriodType(value: unknown): value is GradeClosurePeriodType {
  return value === "MONTHLY" || value === "TRIMESTER";
}

export function isGradeClosureAssessmentType(value: unknown): value is GradeClosureAssessmentType {
  return typeof value === "string" && ASSESSMENT_TYPES.includes(value as (typeof ASSESSMENT_TYPES)[number]);
}

export function isGradeClosurePeriodKeyValid(periodType: GradeClosurePeriodType, periodKey: string, academicYear: string) {
  if (periodType === "TRIMESTER") return (TRIMESTERS as readonly string[]).includes(periodKey);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) return false;
  const startYear = Number(academicYear.slice(0, 4));
    if (!Number.isInteger(startYear) || !/^\d{4}\/\d{4}$/.test(academicYear) || Number(academicYear.slice(5)) !== startYear + 1) return false;
  const [year, month] = periodKey.split("-").map(Number);
  return year === startYear && month >= 9 || year === startYear + 1 && month <= 8;
}

export function isGradeClosureCombinationSupported(
  educationType: string | null,
  periodType: GradeClosurePeriodType,
  assessmentType: GradeClosureAssessmentType,
) {
  if (periodType === "MONTHLY") return assessmentType === "AC1";
  if (assessmentType === "NPT") return true;
  if (assessmentType === "AC2") return educationType === "ENSINO_GERAL";
  if (assessmentType === "NPP") return educationType === "ENSINO_TECNICO";
  return false;
}

export function gradeClosureErrorMessage(context: GradeClosureContext) {
  if (context.periodType === "MONTHLY" && context.assessmentType === "AC1") {
    return `A nota AC1 de ${context.periodKey} está fechada para esta turma.`;
  }
  const label = context.periodType === "TRIMESTER" ? `${context.periodKey} trimestre` : context.periodKey;
  return `A nota ${context.assessmentType} do ${label} está fechada para esta turma.`;
}

export async function getGradePeriodClosureError(
  prisma: GradeClosureReader,
  turmaId: string,
  context: GradeClosureContext,
) {
  const closure = await prisma.gradePeriodClosure.findUnique({
    where: {
      turmaId_periodType_periodKey_assessmentType: {
        turmaId,
        periodType: context.periodType,
        periodKey: context.periodKey,
        assessmentType: context.assessmentType,
      },
    },
    select: { id: true },
  });
  return closure ? gradeClosureErrorMessage(context) : null;
}

export function getGradeAssessmentContext(
  assessmentType: string | null | undefined,
  trimester: string | null | undefined,
  term: string | null | undefined,
): GradeClosureContext | null {
  const normalizedType = assessmentType || "AC1";
  if (normalizedType === "AC1") {
    const match = /^Semanal:(\d{4}-\d{2})-\d{2}:\d{4}-\d{2}-\d{2}$/.exec(term ?? "");
    return match ? { periodType: "MONTHLY", periodKey: match[1], assessmentType: "AC1" } : null;
  }
  if (["AC2", "NPP", "NPT"].includes(normalizedType) && (TRIMESTERS as readonly string[]).includes(trimester ?? "")) {
    return { periodType: "TRIMESTER", periodKey: trimester!, assessmentType: normalizedType as GradeClosureAssessmentType };
  }
  return null;
}

export async function getGradeAssessmentClosureError(
  prisma: GradeClosureReader,
  turmaId: string,
  assessmentType: string | null | undefined,
  trimester: string | null | undefined,
  term: string | null | undefined,
) {
  const context = getGradeAssessmentContext(assessmentType, trimester, term);
  return context ? getGradePeriodClosureError(prisma, turmaId, context) : null;
}