import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { PageHeaderCard } from "@/components/page-header-card";
import { formatPeriodDate, getWeeklyCoordinationPeriods } from "@/lib/weekly-coordination";
import { getClosedWeeklyPeriods } from "@/lib/closed-periods";
import { hasTurmaPeriodActivity } from "@/lib/turma-completeness";
import { BiometricoClient } from "./biometrico-client";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

export default async function BiometricoPage({
  searchParams,
}: {
  searchParams?: Promise<{ turmaId?: string }>;
}) {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;

  if (!session?.user?.id || !schoolContext || schoolContext.role !== "COORDENADOR") redirect("/");

  const now = new Date();
  const turmas = await prisma.turma.findMany({
    where: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { isMain: true, teacher: { userId: session.user.id } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const requestedTurmaId = searchParams ? (await searchParams).turmaId : undefined;
  const turmaId = turmas.some((turma) => turma.id === requestedTurmaId) ? requestedTurmaId! : turmas[0]?.id;
  const academicYear = schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR;
  const schoolYearStart = Number(academicYear.slice(0, 4));
  const periods = getWeeklyCoordinationPeriods(schoolYearStart);
  const closedPeriods = await getClosedWeeklyPeriods(prisma, schoolContext.schoolId);
  const closedPeriodKeys = new Set(closedPeriods.map((period) => `${formatPeriodDate(period.weekStart)}:${formatPeriodDate(period.weekEnd)}`));
  const reports = await prisma.weeklyCoordinationReport.findMany({
    where: { userId: session.user.id, turmaId, turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) }, weekStart: { gte: periods[0]?.start, lte: periods[periods.length - 1]?.end } },
    select: { id: true, weekStart: true, weekEnd: true, title: true, description: true },
  });
  const reportByWeek = new Map(reports.map((report) => [formatPeriodDate(report.weekStart), report]));
  const activityByPeriod = new Map(await Promise.all(periods.filter((period) => period.start <= now).map(async (period) => [period.key, await hasTurmaPeriodActivity(prisma, turmaId ?? "", period)] as const)));

  return (
    <AppShell active="biometrico">
      <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 lg:py-8">
        <PageHeaderCard badge={`Coordenação semanal / ${academicYear}`} title="Biométrico" description="Consulte e registe a coordenação semanal das suas turmas." icon={CalendarDays} />
        <BiometricoClient
          turmas={turmas}
          selectedTurmaId={turmaId ?? ""}
          periods={periods.map((period) => ({
            key: period.key,
            start: period.start.toISOString(),
            end: period.end.toISOString(),
            isTest: period.isTest,
            status: reportByWeek.has(period.key) ? "registado" : "ausente",
            title: reportByWeek.get(period.key)?.title ?? "",
            description: reportByWeek.get(period.key)?.description ?? "",
            isCurrent: period.start <= now && period.end >= now,
            isClosed: closedPeriodKeys.has(`${period.key}:${formatPeriodDate(period.end)}`),
            hasActivity: activityByPeriod.get(period.key) ?? false,
          }))}
        />
      </main>
    </AppShell>
  );
}