import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { getCoordinatorTurmaById } from "@/lib/teacher-data";
import { MiniPautaClient } from "./mini-pauta-client";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { getTeacherAssignedSubjectNames } from "@/lib/teacher-subject-access";
import { PrismaClient } from "@prisma/client";

declare global { var miniPautaPagePrisma: PrismaClient | undefined; }
const prisma = globalThis.miniPautaPagePrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.miniPautaPagePrisma = prisma;

export default async function MiniPautaPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) redirect("/");
  if (!["ADMIN", "COORDENADOR", "PROFESSOR"].includes(schoolContext.role)) notFound();

  const { id } = await params;
  let turma = await getCoordinatorTurmaById(session.user.id, id);
  if (!turma) notFound();
  if (schoolContext.role === "COORDENADOR") {
    const subjects = await prisma.subject.findMany({ where: { turmaId: turma.id }, orderBy: { name: "asc" }, select: { name: true } });
    turma = { ...turma, subjects: subjects.map(({ name }) => name) };
  }
  const editableSubjects = schoolContext.role === "ADMIN"
    ? turma.subjects
    : await getTeacherAssignedSubjectNames(prisma, session.user.id, turma.id);

  // Filter out inactive students
  turma = {
    ...turma,
    roster: turma.roster.filter((student: { active: boolean }) => student.active),
  };

  return (
    <AppShell active="turmas">
      <MiniPautaClient turma={turma} academicYear={schoolContext.academicYear ?? DEFAULT_ACADEMIC_YEAR} role={schoolContext.role} editableSubjects={editableSubjects} />
    </AppShell>
  );
}
