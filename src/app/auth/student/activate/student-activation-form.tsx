"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function StudentActivationForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [activated, setActivated] = useState(false);
  const [username, setUsername] = useState("");

  async function activate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!token) { setError("O convite está incompleto. Peça um novo acesso à escola."); return; }
    if (password !== confirmation) { setError("As palavras-passe não coincidem."); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/auth/student-activation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível ativar a conta.");
      setUsername(result.username ?? "");
      setActivated(true);
    } catch (activationError) {
      setError(activationError instanceof Error ? activationError.message : "Não foi possível ativar a conta.");
    } finally { setSaving(false); }
  }

  return <Card className="w-full max-w-md shadow-xl shadow-black/5">
    <CardHeader><div className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><KeyRound className="size-5" /></div><CardTitle>{activated ? "Conta ativada" : "Ative a sua conta de aluno"}</CardTitle><CardDescription>{activated ? "A sua palavra-passe foi criada. Já pode entrar na plataforma." : "Crie uma palavra-passe para receber e concluir os trabalhos da sua turma."}</CardDescription></CardHeader>
    <CardContent>
      {activated ? <div className="grid gap-4"><div className="rounded-lg border bg-muted/40 p-3"><p className="text-xs font-medium text-muted-foreground">O seu nome de utilizador</p><p className="mt-1 break-all font-semibold">{username}</p></div><Button className="w-full" onClick={() => router.push("/auth/signin")}>Ir para iniciar sessão <ArrowRight /></Button></div> : <form className="grid gap-4" onSubmit={activate}>
        <div className="grid gap-2"><Label htmlFor="student-password">Nova palavra-passe</Label><Input id="student-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} /><p className="text-xs text-muted-foreground">Pelo menos 8 caracteres.</p></div>
        <div className="grid gap-2"><Label htmlFor="student-password-confirm">Confirmar palavra-passe</Label><Input id="student-password-confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></div>
        {error && <p className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{error}</p>}
        <Button type="submit" disabled={saving || !token}>{saving ? <LoaderCircle className="animate-spin" /> : <ArrowRight />} {saving ? "A ativar…" : "Ativar conta"}</Button>
      </form>}
    </CardContent>
  </Card>;
}
