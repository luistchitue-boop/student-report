import { redirect } from "next/navigation";
import { PrismaClient } from "@prisma/client";
import { FolderOpen } from "lucide-react";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { PageHeaderCard } from "@/components/page-header-card";
import { getSchoolContext } from "@/lib/school-context";
import { DocumentsClient } from "./documents-client";

const prisma = new PrismaClient();

export default async function DocumentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  const school = await getSchoolContext(session.user.id);
  if (!school || (school.role !== "ADMIN" && school.role !== "DIRECCAO")) redirect("/");

  const turmas = await prisma.turma.findMany({
    where: { schoolId: school.schoolId, academicYear: school.academicYear },
    orderBy: { name: "asc" },
    select: { id: true, name: true, students: { where: { rosterOrder: { not: null } }, select: { id: true }, take: 1 }, _count: { select: { students: { where: { active: true } } } } },
  });

  return (
    <AppShell active="documentos">
      <main className="main-content mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 sm:px-6 lg:gap-8 lg:px-8">
        <PageHeaderCard badge="Gestão escolar" title="Documentos" description="Encontre e imprima documentos preparados para cada turma da escola." icon={FolderOpen} />
        <DocumentsClient turmas={turmas.map((turma) => ({ id: turma.id, name: turma.name, studentCount: turma._count.students, hasSavedOrder: turma.students.length > 0 }))} canSetRosterOrder={school.role === "ADMIN"} />
      </main>
    </AppShell>
  );
}