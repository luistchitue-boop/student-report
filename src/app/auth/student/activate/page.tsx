import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ThemeToggle } from "@/components/theme-toggle";
import { StudentActivationForm } from "./student-activation-form";

export default async function StudentActivationPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const session = await auth();
  if (session?.user?.role === "STUDENT") redirect("/student/assignments");
  const params = await searchParams;
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";

  return <main className="relative flex min-h-dvh items-center justify-center bg-gradient-to-br from-primary/10 via-background to-secondary/20 p-4">
    <div className="absolute right-4 top-4"><ThemeToggle /></div>
    <div className="grid w-full max-w-md justify-items-center gap-4">
      <StudentActivationForm token={token} />
      <p className="text-center text-xs text-muted-foreground">Precisa de ajuda? Contacte a escola. <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/auth/signin">Voltar ao início de sessão</Link></p>
    </div>
  </main>;
}
