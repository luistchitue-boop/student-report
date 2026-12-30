"use client";

import "@tavus/embed";
import { AlertTriangle, Camera, Mic, Sparkles } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TAVUS_DEPLOYMENT_ID } from "./ai/tavus-config";

export function StudentAiClient() {
  return <main className="flex h-[calc(100dvh-var(--header-height))] min-h-0 w-full flex-col p-2 sm:p-3 lg:p-4">
    <Card className="flex min-h-0 w-full flex-1 flex-col overflow-hidden shadow-sm">
      <CardHeader className="shrink-0 py-3 sm:py-4"><CardTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" /> Assistente de estudo</CardTitle><CardDescription className="flex flex-wrap gap-x-4 gap-y-1"><span className="inline-flex items-center gap-1"><Camera className="size-3.5" /> Acesso à câmara poderá ser solicitado</span><span className="inline-flex items-center gap-1"><Mic className="size-3.5" /> O microfone é necessário</span><span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3.5" /> Não partilhes dados pessoais; confirma respostas importantes com o teu professor.</span></CardDescription></CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col pt-0">
        {TAVUS_DEPLOYMENT_ID ? <div className="min-h-0 w-full flex-1 overflow-hidden rounded-xl border bg-background">
          <tavus-embed deployment-id={TAVUS_DEPLOYMENT_ID} className="block size-full" />
        </div> : <div role="status" className="grid min-h-0 flex-1 place-content-center rounded-xl border border-dashed bg-muted/20 p-6 text-center"><p className="font-semibold">A videochamada ainda não está disponível.</p><p className="mt-2 text-sm text-muted-foreground">Contacte a administração da plataforma para configurar a ligação à IA.</p></div>}
      </CardContent>
    </Card>
  </main>;
}