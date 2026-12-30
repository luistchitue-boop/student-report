import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { PageHeaderCard } from "@/components/page-header-card";
import { getSchoolContext } from "@/lib/school-context";
import { getCoordinatorPresentationTurmas } from "@/lib/teacher-data";
import { FortnightPlanningClient } from "./fortnight-planning-client";

export default async function FortnightPlanningPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || !["COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) redirect("/");

  const turmas = await getCoordinatorPresentationTurmas(session.user.id);

  return (
    <AppShell active="planificacao">
      <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 lg:py-8">
        <PageHeaderCard badge="Ferramenta pedagógica" title="Planificação quinzenal" description="Registe os temas, objectivos e estratégias para as próximas duas semanas de aulas." icon={CalendarDays} />
        <FortnightPlanningClient turmas={turmas} />
      </main>
    </AppShell>
  );
}