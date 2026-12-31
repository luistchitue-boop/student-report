"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, KeyRound, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = { token: string };

export function StaffPasswordResetForm({ token }: Props) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!token) { setError("A ligação está incompleta. Peça uma nova ligação à administração."); return; }
    if (password !== confirmation) { setError("As palavras-passe não coincidem."); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/auth/staff-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível redefinir a palavra-passe.");
      setEmail(result.email ?? "");
      setCompleted(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível redefinir a palavra-passe.");
    } finally { setSaving(false); }
  }

  return <Card className="w-full max-w-md shadow-xl shadow-black/5">
    <CardHeader>
      <div className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><KeyRound className="size-5" /></div>
      <CardTitle>{completed ? "Palavra-passe actualizada" : "Definir nova palavra-passe"}</CardTitle>
      <CardDescription>{completed ? "Já pode iniciar sessão com o e-mail da escola e a nova palavra-passe." : "Esta ligação de utilização única permite-lhe criar uma nova palavra-passe para a sua conta."}</CardDescription>
    </CardHeader>
    <CardContent>
      {completed ? <div className="grid gap-4">
        <div className="rounded-lg border bg-muted/40 p-3"><p className="text-xs font-medium text-muted-foreground">Nome de utilizador</p><p className="mt-1 break-all font-semibold">{email}</p></div>
        <Button type="button" className="w-full" onClick={() => router.push("/auth/signin")}>Iniciar sessão <ArrowRight /></Button>
      </div> : <form className="grid gap-4" onSubmit={submit}>
        <div className="grid gap-2"><Label htmlFor="staff-new-password">Nova palavra-passe</Label><Input id="staff-new-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} /><p className="text-xs text-muted-foreground">Pelo menos 8 caracteres.</p></div>
        <div className="grid gap-2"><Label htmlFor="staff-confirm-password">Confirmar palavra-passe</Label><Input id="staff-confirm-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></div>
        {error && <p className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{error}</p>}
        <Button type="submit" disabled={saving || !token}>{saving ? <LoaderCircle className="animate-spin" /> : <ArrowRight />} {saving ? "A guardar…" : "Definir palavra-passe"}</Button>
      </form>}
    </CardContent>
  </Card>;
}
