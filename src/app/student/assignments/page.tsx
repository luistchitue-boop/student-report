import { redirect } from "next/navigation";
import { ClipboardList, School, Sparkles } from "lucide-react";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { StudentAssignmentsClient } from "./student-assignments-client";
import { StudentProfileMenu } from "./student-profile-menu";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";

const prisma = new PrismaClient();

export default async function StudentAssignmentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  if (session.user.role !== "STUDENT" || !session.user.studentIdentityId) redirect("/");

  const identity = await prisma.studentIdentity.findFirst({
    where: { id: session.user.studentIdentityId, active: true, activatedAt: { not: null }, school: { isActive: true } },
    select: {
      username: true,
      name: true,
      students: {
        where: { active: true, turma: { academicYear: DEFAULT_ACADEMIC_YEAR } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { avatarUrl: true, turma: { select: { name: true, school: { select: { name: true } } } } },
      },
    },
  });
  if (!identity) redirect("/auth/signin");
  const currentStudent = identity.students[0];
  const studentName = identity.name || session.user.name || "Aluno";

  return <main className="min-h-dvh bg-gradient-to-b from-primary/[0.035] via-background to-background">
    <header className="sticky top-0 z-30 border-b bg-background/85 shadow-sm backdrop-blur-xl supports-backdrop-filter:bg-background/70">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm"><School className="size-5" /></span><div className="min-w-0"><p className="truncate text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Área do aluno</p><p className="truncate text-xs text-muted-foreground">{currentStudent?.turma.school.name ?? "Plataforma escolar"}</p></div></div>
        <StudentProfileMenu name={studentName} username={identity.username} avatarUrl={currentStudent?.avatarUrl ?? null} />
      </div>
    </header>
    <div className="mx-auto grid w-full max-w-6xl gap-7 px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <section className="relative isolate overflow-hidden rounded-3xl border bg-card shadow-sm">
        <div className="absolute inset-y-0 right-0 -z-10 w-2/3 bg-gradient-to-l from-primary/10 via-primary/5 to-transparent" />
        <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-8">
          <div className="grid gap-3"><div className="flex items-center gap-2 text-sm font-medium text-primary"><Sparkles className="size-4" /> O teu espaço de aprendizagem</div><div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Olá, {studentName.split(/\s+/)[0]}!</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Consulta os trabalhos da tua turma, responde ao teu ritmo e acompanha as classificações e o feedback dos professores.</p></div>{currentStudent && <div className="flex flex-wrap gap-2 pt-1"><span className="inline-flex items-center gap-1.5 rounded-full border bg-background/80 px-3 py-1 text-xs font-medium"><ClipboardList className="size-3.5 text-primary" /> {currentStudent.turma.name}</span><span className="inline-flex items-center rounded-full border bg-background/80 px-3 py-1 text-xs text-muted-foreground">Ano letivo {DEFAULT_ACADEMIC_YEAR}</span></div>}</div>
          <div className="hidden size-24 items-center justify-center rounded-3xl border bg-background/70 text-primary shadow-sm sm:flex"><ClipboardList className="size-11" /></div>
        </div>
      </section>
      <div className="grid gap-2"><div className="flex items-center gap-2"><ClipboardList className="size-5 text-primary" /><h2 className="text-lg font-semibold tracking-tight">Os meus trabalhos</h2></div><p className="max-w-2xl text-sm text-muted-foreground">Avaliações atribuídas, prazos, classificações e comentários dos teus professores.</p></div>
      <StudentAssignmentsClient />
    </div>
  </main>;
}
