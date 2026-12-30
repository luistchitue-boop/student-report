import { redirect } from "next/navigation";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { StudentAppShell } from "./student-app-shell";

const prisma = new PrismaClient();

export default async function StudentLayout({ children }: Readonly<{ children: React.ReactNode }>) {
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
  return (
    <StudentAppShell
      name={identity.name || session.user.name || "Aluno"}
      username={identity.username}
      avatarUrl={currentStudent?.avatarUrl ?? null}
      schoolName={currentStudent?.turma.school.name ?? "Plataforma escolar"}
    >
      {children}
    </StudentAppShell>
  );
}