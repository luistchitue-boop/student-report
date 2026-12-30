import { redirect } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { PageHeaderCard } from "@/components/page-header-card";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { loadTurmaDocumentLogo } from "@/lib/turma-documents-pdf";
import { makeSchoolWebsiteQrTarget } from "@/lib/school-report-email";
import { TrimesterStatisticsClient } from "./trimestre-client";

declare global { var trimesterStatisticsPagePrisma: PrismaClient | undefined; }
const prisma = globalThis.trimesterStatisticsPagePrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.trimesterStatisticsPagePrisma = prisma;

export default async function TrimesterStatisticsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  const context = await getSchoolContext(session.user.id);
  if (!context || !["ADMIN", "DIRECCAO", "COORDENADOR"].includes(context.role)) redirect("/");

  const academicYear = context.role === "ADMIN" || context.role === "DIRECCAO"
    ? context.academicYear ?? DEFAULT_ACADEMIC_YEAR
    : DEFAULT_ACADEMIC_YEAR;
  const [turmas, logoDataUrl] = await Promise.all([prisma.turma.findMany({
    where: {
      schoolId: context.schoolId,
      academicYear,
      ...(context.role === "COORDENADOR" && context.closedAcademicYears.includes(academicYear) ? { id: "__no-open-academic-year__" } : {}),
      ...(context.role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
      ...(context.role === "COORDENADOR" ? { teacherAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, gradeScale: true },
  }), loadTurmaDocumentLogo(context.school)]);

  return <AppShell active="estatisticas">
    <main className="main-content mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 sm:px-6 lg:gap-8 lg:px-8">
      <PageHeaderCard badge="Análise académica" title="Estatísticas trimestrais" description="Acompanhe o desempenho real das médias trimestrais por turma e disciplina." icon={BarChart3} />
      <TrimesterStatisticsClient turmas={turmas} initialTurmaId={turmas[0]?.id ?? ""} school={{ name: context.school.name, logoDataUrl, qrTarget: makeSchoolWebsiteQrTarget(context.school.website) }} />
    </main>
  </AppShell>;
}
