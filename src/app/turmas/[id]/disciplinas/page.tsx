import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PrismaClient } from "@prisma/client";
import { ArrowLeft, BookOpen } from "lucide-react";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { PageHeaderCard } from "@/components/page-header-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getCoordinatorTurmas } from "@/lib/teacher-data";
import { getSchoolContext } from "@/lib/school-context";
import { TurmaDisciplinasClient, type SubjectEntry, type TeacherOption } from "../disciplinas-client";

const prisma = new PrismaClient();

export default async function TurmaDisciplinasPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) redirect("/");
  const { id } = await params;
  const turmas = await getCoordinatorTurmas(session.user.id);
  const turma = turmas.find((candidate) => candidate.id === id);
  if (!turma) notFound();

  const detailedTurma = await prisma.turma.findFirst({
    where: { id, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
    select: {
      subjects: {
        orderBy: { name: "asc" },
        select: { id: true, name: true, teacherAssignments: { select: { teacher: { select: { id: true, name: true } } } } },
      },
    },
  });
  if (!detailedTurma) notFound();

  const initialSubjects: SubjectEntry[] = detailedTurma.subjects.map(({ teacherAssignments, ...subject }) => ({
    ...subject,
    teachers: teacherAssignments.map(({ teacher }) => teacher),
  }));
  const isAdmin = schoolContext.role === "ADMIN";
  const teachers: TeacherOption[] = isAdmin ? await prisma.teacher.findMany({
    where: { user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  }) : [];

  return (
    <AppShell active="turmas">
      <main className="main-content mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 sm:px-6 lg:gap-8 lg:px-8">
        <PageHeaderCard
          badge={`Turma / ${turma.name}`}
          title="Disciplinas"
          description={isAdmin ? "Gira as disciplinas da turma e atribua docentes a cada uma." : "Consulte as disciplinas e docentes atribuídos a esta turma."}
          icon={BookOpen}
          titleAdornment={<Badge variant="outline">{initialSubjects.length} {initialSubjects.length === 1 ? "disciplina" : "disciplinas"}</Badge>}
          action={<Button variant="outline" render={<Link href={`/turmas/${turma.id}`} />}><ArrowLeft /> Voltar à turma</Button>}
        />
        <TurmaDisciplinasClient turmaId={turma.id} turmaName={turma.name} initialSubjects={initialSubjects} initialTeachers={teachers} isAdmin={isAdmin} />
      </main>
    </AppShell>
  );
}
