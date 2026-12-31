import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { StaffPasswordResetForm } from "../reset-password-form";

export const dynamic = "force-dynamic";

export default async function StaffPasswordResetPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const params = await searchParams;
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";
  return <main className="relative flex min-h-dvh items-center justify-center bg-gradient-to-br from-primary/10 via-background to-secondary/20 p-4">
    <div className="absolute right-4 top-4"><ThemeToggle /></div>
    <div className="grid w-full max-w-md justify-items-center gap-4">
      <StaffPasswordResetForm token={token} />
      <p className="text-center text-xs text-muted-foreground">Precisa de ajuda? Contacte a administração da escola. <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/auth/signin">Voltar ao início de sessão</Link></p>
    </div>
  </main>;
}
