"use client";

import { useEffect, useRef, useState } from "react";
import type { DailyCall, DailyParticipant } from "@daily-co/daily-js";
import { AlertTriangle, Camera, CameraOff, LoaderCircle, Mic, MicOff, PhoneOff, ShieldCheck, Sparkles, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Conversation = { conversationId: string | null; conversationUrl: string; meetingToken: string | null };

function ParticipantVideo({ participant, label, muted = false, large = false }: { participant: DailyParticipant; label: string; muted?: boolean; large?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoTrack = participant.tracks.video?.persistentTrack;
  const videoEnabled = videoTrack?.readyState === "live" && participant.tracks.video?.state === "playable";

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.srcObject = videoTrack && videoTrack.readyState === "live" ? new MediaStream([videoTrack]) : null;
    if (element.srcObject) void element.play().catch(() => undefined);
    return () => { if (element) element.srcObject = null; };
  }, [videoTrack]);

  return <div className={`relative overflow-hidden rounded-2xl bg-slate-950 ${large ? "min-h-[320px] sm:min-h-[440px]" : "min-h-36"}`}>
    <video ref={videoRef} autoPlay playsInline muted={muted} aria-label={`Vídeo de ${label}`} className={`absolute inset-0 size-full object-cover ${videoEnabled ? "opacity-100" : "opacity-0"}`} />
    {!videoEnabled && <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-white"><span className="flex size-14 items-center justify-center rounded-full bg-white/10"><Video className="size-6" /></span><span className="text-sm">{label}</span></div>}
    <span className="absolute bottom-3 left-3 rounded-full bg-black/55 px-3 py-1 text-xs font-medium text-white backdrop-blur">{label}</span>
  </div>;
}

function ParticipantAudio({ participant }: { participant: DailyParticipant }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioTrack = participant.tracks.audio?.persistentTrack;
  useEffect(() => {
    const element = audioRef.current;
    if (!element) return;
    element.srcObject = audioTrack && audioTrack.readyState === "live" ? new MediaStream([audioTrack]) : null;
    if (element.srcObject) void element.play().catch(() => undefined);
    return () => { if (element) element.srcObject = null; };
  }, [audioTrack]);
  return <audio ref={audioRef} autoPlay aria-label={`Áudio de ${participant.user_name || "assistente"}`} />;
}

export function StudentAiClient() {
  const [consent, setConsent] = useState(false);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [participants, setParticipants] = useState<DailyParticipant[]>([]);
  const [joined, setJoined] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [microphoneOn, setMicrophoneOn] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const callRef = useRef<DailyCall | null>(null);

  useEffect(() => () => {
    const call = callRef.current;
    callRef.current = null;
    if (call && !call.isDestroyed()) void call.destroy().catch(() => undefined);
  }, []);

  function syncParticipants(call: DailyCall) {
    const current = call.participants();
    setParticipants(Object.values(current).filter((participant) => Boolean(participant?.session_id)));
  }

  async function startConversation() {
    if (!consent || starting) return;
    setStarting(true);
    setError("");
    try {
      const response = await fetch("/api/student/ai-conversation", { method: "POST", cache: "no-store" });
      const result = await response.json() as { error?: string; conversationId?: string | null; conversationUrl?: string; meetingToken?: string | null };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível iniciar a sessão.");
      if (!result.conversationUrl) throw new Error("O serviço de vídeo não devolveu uma sala válida.");
      const { default: Daily } = await import("@daily-co/daily-js");
      const call = Daily.createCallObject({ subscribeToTracksAutomatically: true });
      callRef.current = call;
      const update = () => syncParticipants(call);
      call.on("joined-meeting", () => { setJoined(true); update(); });
      call.on("participant-joined", update);
      call.on("participant-updated", update);
      call.on("participant-left", update);
      call.on("left-meeting", () => { setJoined(false); setParticipants([]); });
      call.on("error", () => setError("A chamada teve um problema de ligação. Verifica a rede e tenta novamente."));
      await call.join({ url: result.conversationUrl, ...(result.meetingToken ? { token: result.meetingToken } : {}) });
      syncParticipants(call);
      setCameraOn(call.localVideo());
      setMicrophoneOn(call.localAudio());
      setConversation({ conversationId: result.conversationId ?? null, conversationUrl: result.conversationUrl, meetingToken: result.meetingToken ?? null });
    } catch (cause) {
      const call = callRef.current;
      callRef.current = null;
      if (call && !call.isDestroyed()) void call.destroy().catch(() => undefined);
      setError(cause instanceof Error ? cause.message : "Não foi possível iniciar a sessão.");
    } finally {
      setStarting(false);
    }
  }

  function endConversation() {
    const call = callRef.current;
    callRef.current = null;
    if (call && !call.isDestroyed()) void call.destroy().catch(() => undefined);
    setConversation(null);
    setParticipants([]);
    setJoined(false);
    setConsent(false);
  }

  function toggleCamera() {
    const call = callRef.current;
    if (!call) return;
    const next = !call.localVideo();
    call.setLocalVideo(next);
    setCameraOn(next);
  }

  function toggleMicrophone() {
    const call = callRef.current;
    if (!call) return;
    const next = !call.localAudio();
    call.setLocalAudio(next);
    setMicrophoneOn(next);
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
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><CardTitle className="flex items-center gap-2"><span className={`size-2 rounded-full ${joined ? "animate-pulse bg-emerald-500" : "bg-amber-500"}`} /> {joined ? "Sessão de estudo activa" : "A ligar à sessão…"}</CardTitle><CardDescription>A chamada decorre directamente nesta página; não é necessário abrir outra aplicação.</CardDescription></div><Button type="button" variant="outline" onClick={endConversation}><PhoneOff /> Terminar sessão</Button></CardHeader>
      <CardContent className="grid gap-4 pt-0">
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,.7fr)]">
          {participants.filter((participant) => !participant.local).map((participant) => <ParticipantVideo key={participant.session_id} participant={participant} label={participant.user_name || "Assistente de IA"} large />)}
          {!participants.some((participant) => !participant.local) && <div className="grid min-h-[320px] place-content-center justify-items-center gap-3 rounded-2xl bg-slate-950 p-6 text-center text-white sm:min-h-[440px]"><span className="flex size-16 items-center justify-center rounded-full bg-primary/20 text-primary"><Sparkles className="size-8" /></span><p className="font-medium">À espera do assistente de IA…</p><p className="max-w-sm text-sm text-white/65">Mantém esta página aberta enquanto a chamada é iniciada.</p></div>}
          {participants.filter((participant) => participant.local).map((participant) => <ParticipantVideo key={participant.session_id} participant={participant} label="Tu" muted />)}
        </div>
        {participants.filter((participant) => !participant.local).map((participant) => <ParticipantAudio key={`audio-${participant.session_id}`} participant={participant} />)}
        <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border bg-muted/30 p-3">
          <Button type="button" variant={microphoneOn ? "secondary" : "destructive"} aria-label={microphoneOn ? "Silenciar microfone" : "Ligar microfone"} onClick={toggleMicrophone}>{microphoneOn ? <Mic /> : <MicOff />}{microphoneOn ? "Microfone ligado" : "Microfone desligado"}</Button>
          <Button type="button" variant={cameraOn ? "secondary" : "destructive"} aria-label={cameraOn ? "Desligar câmara" : "Ligar câmara"} onClick={toggleCamera}>{cameraOn ? <Camera /> : <CameraOff />}{cameraOn ? "Câmara ligada" : "Câmara desligada"}</Button>
          <span className="text-xs text-muted-foreground">Sala segura · {conversation.conversationId ?? "Tavus"}</span>
        </div>
      </CardContent>
    </Card>}
  </main>;
}