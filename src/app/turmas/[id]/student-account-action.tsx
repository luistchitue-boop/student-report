"use client";

import { useState } from "react";
import { Check, ClipboardCopy, KeyRound, LoaderCircle, Link2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AccountStatus = { username: string; activated: boolean } | null;
type Activation = { username: string; activated: boolean; activationUrl: string | null; expiresInDays?: number };

export function StudentAccountAction({ studentId, studentName }: { studentId: string; studentName: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<AccountStatus>(null);
  const [activation, setActivation] = useState<Activation | null>(null);
  const [error, setError] = useState("");
  const [existingUsername, setExistingUsername] = useState("");
  const [checked, setChecked] = useState(false);

  async function loadStatus() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/student-accounts?studentId=${encodeURIComponent(studentId)}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível consultar o acesso.");
      setStatus(result.account as AccountStatus);
      setChecked(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível consultar o acesso.");
    } finally { setLoading(false); }
  }

  async function provision(username?: string, resetPassword = false) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/student-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, ...(username ? { username } : {}), ...(resetPassword ? { resetPassword: true } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível preparar o acesso.");
      setActivation(result as Activation);
      setStatus({ username: result.username, activated: Boolean(result.activated) });
      setExistingUsername("");
      if (username) toast.success("Conta associada ao registo do aluno.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Não foi possível preparar o acesso.");
    } finally { setLoading(false); }
  }

  function openDialog() {
    setStatus(null);
    setActivation(null);
    setError("");
    setExistingUsername("");
    setChecked(false);
    setOpen(true);
    void loadStatus();
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copiado.`);
    } catch {
      toast.error("Não foi possível copiar. Selecione e copie o texto manualmente.");
    }
  }

  const fullActivationUrl = activation?.activationUrl && typeof window !== "undefined" ? `${window.location.origin}${activation.activationUrl}` : "";

  return <>
    <Button type="button" variant="outline" className="w-full" onClick={openDialog}><KeyRound /> Acesso do aluno</Button>
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!loading) setOpen(nextOpen); }}>
      <DialogContent className="max-h-[min(85dvh,40rem)] overflow-y-auto sm:max-w-lg">
        <DialogCloseButton />
        <DialogHeader className="pr-8"><DialogTitle>Acesso de {studentName}</DialogTitle><DialogDescription>Crie um utilizador para este aluno ou associe uma conta existente para manter o acesso entre anos letivos.</DialogDescription></DialogHeader>
        {loading ? <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> A preparar o acesso…</div> : error && <p className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{error}</p>}
        {!loading && checked && !error && status && <div className="grid gap-3">
          <Card className="border-primary/20 bg-primary/5 shadow-none"><CardContent className="grid gap-2 pt-4"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Nome de utilizador</p><div className="flex gap-2"><Input readOnly value={status.username} aria-label="Nome de utilizador do aluno" /><Button type="button" variant="outline" size="icon" aria-label="Copiar nome de utilizador" onClick={() => void copy(status.username, "Nome de utilizador")}><ClipboardCopy /></Button></div></CardContent></Card>
          {status.activated ? <div className="grid gap-3"><p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-primary" /> Esta conta foi ativada. O aluno pode iniciar sessão com o nome de utilizador acima.</p><Button type="button" variant="outline" onClick={() => { if (window.confirm("Será necessário definir uma nova palavra-passe. A palavra-passe atual deixará de funcionar. Continuar?")) void provision(undefined, true); }}><KeyRound /> Repor palavra-passe</Button></div> : <>
            <p className="text-sm text-muted-foreground">A conta ainda não foi ativada. Gere uma ligação de utilização única válida por 7 dias para o aluno definir a palavra-passe.</p>
            <Button type="button" onClick={() => void provision()}><KeyRound /> Gerar ligação de ativação</Button>
          </>}
        </div>}
        {!loading && checked && !error && !status && <div className="grid gap-4">
          <div className="grid gap-2"><Label htmlFor={`existing-username-${studentId}`}>Associar uma conta existente</Label><div className="flex gap-2"><Input id={`existing-username-${studentId}`} autoComplete="off" placeholder="Nome de utilizador" value={existingUsername} onChange={(event) => setExistingUsername(event.target.value)} /><Button type="button" variant="secondary" disabled={loading || !existingUsername.trim()} onClick={() => void provision(existingUsername.trim())}><Link2 /> Associar</Button></div><p className="text-xs text-muted-foreground">Use esta opção se o aluno já tinha uma conta numa matrícula anterior.</p></div>
          <div className="border-t pt-4"><Button type="button" onClick={() => void provision()}><Plus /> Criar conta e convite</Button></div>
        </div>}
        {!loading && activation?.activated && <p className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-primary" /> Esta conta já foi ativada. O aluno pode iniciar sessão com o nome de utilizador acima.</p>}
        {!loading && fullActivationUrl && <div className="grid gap-2 border-t pt-4"><Label htmlFor={`student-activation-${studentId}`}>Ligação de ativação</Label><div className="flex gap-2"><Input id={`student-activation-${studentId}`} readOnly value={fullActivationUrl} className="min-w-0" /><Button type="button" variant="outline" size="icon" aria-label="Copiar convite" onClick={() => void copy(fullActivationUrl, "Convite")}><ClipboardCopy /></Button></div><Button type="button" onClick={() => void copy(fullActivationUrl, "Convite")}><ClipboardCopy /> Copiar convite</Button></div>}
      </DialogContent>
    </Dialog>
  </>;
}
