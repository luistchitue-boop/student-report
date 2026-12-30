"use client";

import { useState } from "react";
import { AlertTriangle, Camera, LoaderCircle, Mic, PhoneOff, ShieldCheck, Sparkles, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Conversation = { conversationId: string | null; roomUrl: string };

export function StudentAiClient() {
  const [consent, setConsent] = useState(false);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  async function startConversation() {
    if (!consent || starting) return;
    setStarting(true);
    setError("");
    try {
      const response = await fetch("/api/student/ai-conversation", { method: "POST", cache: "no-store" });
      const result = await response.json() as { error?: string; conversationId?: string | null; roomUrl?: string };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível iniciar a sessão.");
      if (!result.roomUrl) throw new Error("O serviço de vídeo não devolveu uma sala válida.");
      setConversation({ conversationId: result.conversationId ?? null, roomUrl: result.roomUrl });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível iniciar a sessão.");
    } finally {
      setStarting(false);
    }
  }

  function endConversation() {
    setConversation(null);
    setConsent(false);
  }

  return <main className="mx-auto grid w-full max-w-[1440px] gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 lg:py-8">
    <section className="relative isolate overflow-hidden rounded-3xl border bg-card shadow-sm">
      <div className="absolute inset-y-0 right-0 -z-10 w-2/3 bg-gradient-to-l from-primary/10 via-primary/5 to-transparent" />
      <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-8">
        <div className="grid gap-3"><div className="flex items-center gap-2 text-sm font-medium text-primary"><Sparkles className="size-4" /> Apoio interactivo ao estudo</div><div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Conversa com IA</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Fala por vídeo com um assistente de IA para explorar matérias, esclarecer dúvidas e praticar explicações em português.</p></div></div>
        <div className="hidden size-24 items-center justify-center rounded-3xl border bg-background/70 text-primary shadow-sm sm:flex"><Video className="size-11" /></div>
      </div>
    </section>

    {!conversation ? <Card className="mx-auto w-full max-w-3xl shadow-sm">
      <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary" /> Antes de começar</CardTitle><CardDescription>A sessão usa vídeo e áudio em tempo real através do Tavus.</CardDescription></CardHeader>
      <CardContent className="grid gap-5">
        <ul className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
          <li className="flex gap-2 rounded-xl border bg-muted/20 p-3"><Camera className="mt-0.5 size-4 shrink-0 text-primary" /><span>O browser poderá pedir acesso à câmara para iniciares a conversa.</span></li>
          <li className="flex gap-2 rounded-xl border bg-muted/20 p-3"><Mic className="mt-0.5 size-4 shrink-0 text-primary" /><span>O microfone é necessário para falares com o assistente.</span></li>
          <li className="flex gap-2 rounded-xl border bg-muted/20 p-3 sm:col-span-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" /><span>As respostas são geradas por IA e podem conter erros. Não partilhes dados pessoais; confirma conteúdos importantes com o teu professor. A sessão não é configurada para gravação.</span></li>
        </ul>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
          <span>Compreendo que vou interagir por áudio/vídeo com uma inteligência artificial e autorizo o acesso à câmara e ao microfone para esta sessão.</span>
        </label>
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        <Button type="button" className="w-full sm:w-fit" disabled={!consent || starting} onClick={() => void startConversation()}>{starting ? <LoaderCircle className="animate-spin" /> : <Video />}{starting ? "A preparar a sala…" : "Iniciar conversa"}</Button>
      </CardContent>
    </Card> : <Card className="overflow-hidden shadow-sm">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><CardTitle className="flex items-center gap-2"><span className="size-2 animate-pulse rounded-full bg-emerald-500" /> Sessão de estudo activa</CardTitle><CardDescription>A tua conversa de vídeo está aberta. Usa o controlo de saída dentro da sala para terminar.</CardDescription></div><Button type="button" variant="outline" onClick={endConversation}><PhoneOff /> Fechar sessão</Button></CardHeader>
      <CardContent className="pt-0"><div className="overflow-hidden rounded-xl border bg-black"><iframe key={conversation.conversationId ?? conversation.roomUrl} src={conversation.roomUrl} title="Conversa de vídeo com assistente de IA Tavus" allow="camera; microphone; autoplay; fullscreen; display-capture" allowFullScreen className="h-[min(72vh,720px)] min-h-[420px] w-full border-0" /></div><p className="mt-3 text-xs text-muted-foreground">Ao sair da sala, a sessão termina automaticamente. Podes fechar a sessão aqui para remover o vídeo da página.</p></CardContent>
    </Card>}
  </main>;
}