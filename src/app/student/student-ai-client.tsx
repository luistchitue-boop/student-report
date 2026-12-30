"use client";

import "@tavus/embed";
import { AlertTriangle, Camera, Mic, Sparkles } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TAVUS_DEPLOYMENT_ID } from "./ai/tavus-config";

export function StudentAiClient() {
  return <main className="mx-auto grid w-full max-w-[1440px] gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 lg:py-8">
    <section className="relative isolate overflow-hidden rounded-3xl border bg-card shadow-sm">
      <div className="absolute inset-y-0 right-0 -z-10 w-2/3 bg-gradient-to-l from-primary/10 via-primary/5 to-transparent" />
      <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-8">
        <div className="grid gap-3"><div className="flex items-center gap-2 text-sm font-medium text-primary"><Sparkles className="size-4" /> Apoio interactivo ao estudo</div><div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Conversa com IA</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Fala por vídeo com um assistente de IA para explorar matérias, esclarecer dúvidas e praticar explicações em português.</p></div></div>
        <div className="hidden size-24 items-center justify-center rounded-3xl border bg-background/70 text-primary shadow-sm sm:flex"><Sparkles className="size-11" /></div>
      </div>
    </section>

    <Card className="mx-auto w-full max-w-5xl shadow-sm">
      <CardHeader><CardTitle>Assistente de estudo</CardTitle><CardDescription>A conversa inicia-se aqui na aplicação. O Tavus gere o dispositivo, a chamada e os controlos de vídeo.</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">
          <p className="flex items-start gap-2 rounded-xl border bg-muted/20 p-3"><Camera className="mt-0.5 size-4 shrink-0 text-primary" />O Tavus pode pedir acesso à câmara para a conversa.</p>
          <p className="flex items-start gap-2 rounded-xl border bg-muted/20 p-3"><Mic className="mt-0.5 size-4 shrink-0 text-primary" />O microfone é necessário para falares com o assistente.</p>
          <p className="flex items-start gap-2 rounded-xl border bg-amber-500/[0.06] p-3 sm:col-span-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />As respostas são geradas por IA e podem conter erros. Não partilhes dados pessoais; confirma conteúdos importantes com o teu professor.</p>
        </div>
        {TAVUS_DEPLOYMENT_ID ? <div className="aspect-[9/16] w-full overflow-hidden rounded-xl border bg-background min-[900px]:aspect-video">
          <tavus-embed deployment-id={TAVUS_DEPLOYMENT_ID} className="block size-full" />
        </div> : <div role="status" className="grid aspect-[9/16] place-content-center rounded-xl border border-dashed bg-muted/20 p-6 text-center min-[900px]:aspect-video"><p className="font-semibold">A videochamada ainda não está disponível.</p><p className="mt-2 text-sm text-muted-foreground">Contacte a administração da plataforma para configurar a ligação à IA.</p></div>}
      </CardContent>
    </Card>
  </main>;
}