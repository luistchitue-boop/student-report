import { redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { PageHeaderCard } from "@/components/page-header-card";
import { getSchoolContext } from "@/lib/school-context";
import { PautasClient } from "./pautas-client";

const prisma = new PrismaClient();

export default async function PautasPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  const school = await getSchoolContext(session.user.id);
  if (!school || (school.role !== "ADMIN" && school.role !== "DIRECCAO")) redirect("/");

  const turmas = await prisma.turma.findMany({
    where: {
      schoolId: school.schoolId,
      academicYear: school.academicYear,
      ...(school.role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, educationType: true, isInternship: true, gradeScale: true },
  });

  return (
    <AppShell active="pautas">
      <main className="main-content mx-auto flex w-full max-w-[1500px] flex-col gap-6 px-4 sm:px-6 lg:gap-8 lg:px-8">
        <PageHeaderCard badge="Gestão escolar" title="Pautas" description="Consulte as médias, acompanhe a situação final dos alunos e configure a matriz curricular e as classificações de exame." icon={ClipboardCheck} />
        <PautasClient turmas={turmas} canEdit={school.role === "ADMIN"} />
      </main>
    </AppShell>
  );
}
