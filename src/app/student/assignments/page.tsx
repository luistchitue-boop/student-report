import { redirect } from "next/navigation";
import { School } from "lucide-react";
import { auth } from "@/auth";
import { StudentAssignmentsClient } from "./student-assignments-client";
import { StudentSignOutButton } from "./student-signout-button";

export default async function StudentAssignmentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/signin");
  if (session.user.role !== "STUDENT" || !session.user.studentIdentityId) redirect("/");

  return <main className="min-h-dvh bg-muted/20">
    <header className="border-b bg-background">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><School className="size-5" /></span><div className="min-w-0"><p className="truncate text-xs font-semibold uppercase tracking-wide text-primary">Área do aluno</p><p className="truncate text-sm font-medium">{session.user.name ?? "Aluno"}</p></div></div>
        <StudentSignOutButton />
      </div>
    </header>
    <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="grid gap-2"><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Os meus trabalhos</h1><p className="max-w-2xl text-sm text-muted-foreground">Consulte as avaliações atribuídas à sua turma, guarde os rascunhos e entregue as respostas antes do prazo.</p></div>
      <StudentAssignmentsClient />
    </div>
  </main>;
}
