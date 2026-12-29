"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, ClipboardList, LoaderCircle, Send, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

type Question = { prompt: string; type: "OPEN" | "CHOICE"; points: number; options: string[] };
type LessonPlanContext = { id: string; title: string; objectives: string; lessonDetails: string; resourceUrls: string[]; files: Array<{ name: string; url: string; contentType: string; size: number }> };
type StudentAssignment = {
  id: string;
  title: string;
  subject: string;
  level: string;
  duration: number | null;
  instructions: string;
  lessonPlan: LessonPlanContext | null;
  questions: Question[];
  turmaName: string;
  dueAt: string | null;
  maxScore: number;
  score: number | null;
  feedback: string | null;
  answers: string[];
  submittedAt: string | null;
};

function dueLabel(date: string | null) {
  if (!date) return "Sem prazo definido";
  return new Date(date).toLocaleDateString("pt-AO", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
}

function isExpired(date: string | null) {
  return date !== null && new Date(date).getTime() < Date.now();
}

export function StudentAssignmentsClient() {
  const [assignments, setAssignments] = useState<StudentAssignment[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [answers, setAnswers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const selected = assignments.find((assignment) => assignment.id === selectedId) ?? null;

  async function loadAssignments() {
    setLoading(true);
    try {
      const response = await fetch("/api/student/assignments", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar os trabalhos.");
      setAssignments(result.assignments ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar os trabalhos.");
    } finally { setLoading(false); }
  }

  useEffect(() => { Promise.resolve().then(() => loadAssignments()); }, []);

  function openAssignment(assignment: StudentAssignment) {
    setSelectedId(assignment.id);
    setAnswers(assignment.questions.map((_, index) => assignment.answers[index] ?? ""));
    setDialogOpen(true);
  }

  async function saveAnswers(submit: boolean) {
    if (!selected) return;
    if (submit && !window.confirm("Depois de entregar, já não poderá alterar as respostas. Pretende continuar?")) return;
    setSaving(true);
    try {
      const response = await fetch("/api/student/assignments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId: selected.id, answers, submit }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível guardar as respostas.");
      setAssignments((current) => current.map((assignment) => assignment.id !== selected.id ? assignment : {
        ...assignment,
        answers,
        submittedAt: submit ? new Date().toISOString() : assignment.submittedAt,
        score: submit ? null : assignment.score,
        feedback: submit ? null : assignment.feedback,
      }));
      toast.success(submit ? "Avaliação entregue com sucesso." : "Rascunho guardado.");
      if (submit) setDialogOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar as respostas.");
    } finally { setSaving(false); }
  }

  const expired = selected ? isExpired(selected.dueAt) : false;

  return <>
    <section className="grid gap-4" aria-label="Trabalhos atribuídos">
      {loading ? <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> A carregar trabalhos…</CardContent></Card> : assignments.length ? assignments.map((assignment) => {
        const submitted = Boolean(assignment.submittedAt);
        const assignmentExpired = isExpired(assignment.dueAt);
        return <Card key={assignment.id} className="border-border/70 shadow-sm"><CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="mb-2 flex flex-wrap gap-2"><Badge variant="outline">{assignment.subject}</Badge><Badge variant={submitted ? "secondary" : assignmentExpired ? "destructive" : "outline"}>{submitted ? "Entregue" : assignmentExpired ? "Prazo terminado" : "Por concluir"}</Badge>{submitted && assignment.score !== null && <Badge variant="default">Nota: {assignment.score} / {assignment.maxScore}</Badge>}</div><CardTitle>{assignment.title}</CardTitle><CardDescription className="mt-1">{assignment.turmaName} · {assignment.level} · {assignment.questions.length} pergunta(s)</CardDescription></div><Button className="shrink-0" disabled={assignmentExpired && !submitted} onClick={() => openAssignment(assignment)}>{submitted ? <CheckCircle2 /> : <ClipboardList />}{submitted ? "Ver entrega" : assignmentExpired ? "Prazo terminado" : "Abrir avaliação"}</Button></CardHeader><CardContent className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-4 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1.5"><Clock3 className="size-4" /> Prazo: {dueLabel(assignment.dueAt)}</span>{assignment.duration && <span>{assignment.duration} minutos</span>}<span>{submitted ? `Entregue em ${new Date(assignment.submittedAt!).toLocaleDateString("pt-AO")}` : "As respostas só ficam visíveis para o professor depois da entrega."}</span>{submitted && assignment.score === null && <span>Aguardando correção do professor</span>}{submitted && assignment.feedback && <p className="basis-full rounded-lg bg-primary/5 p-3 text-foreground"><span className="font-medium">Feedback do professor: </span>{assignment.feedback}</p>}</CardContent></Card>;
      }) : <Card className="border-dashed shadow-none"><CardContent className="grid min-h-64 place-content-center justify-items-center gap-3 p-6 text-center"><span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><ClipboardList className="size-6" /></span><div><p className="font-semibold">Ainda não tem trabalhos atribuídos</p><p className="mt-1 text-sm text-muted-foreground">Quando o professor atribuir uma avaliação à sua turma, ela aparecerá aqui.</p></div></CardContent></Card>}
    </section>

    <Dialog open={dialogOpen} onOpenChange={(open) => { if (!saving) setDialogOpen(open); }}>
      <DialogContent className="max-h-[min(90dvh,56rem)] max-w-3xl overflow-y-auto">
        <DialogCloseButton />
        {selected && <>
          <DialogHeader className="pr-8"><DialogTitle>{selected.title}</DialogTitle><DialogDescription>{selected.subject} · {selected.turmaName} · Entrega até {dueLabel(selected.dueAt)}</DialogDescription></DialogHeader>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm"><p className="font-medium">Instruções</p><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{selected.instructions || "Leia cada pergunta com atenção e responda com clareza."}</p></div>
          {selected.lessonPlan && <section className="grid gap-3 rounded-xl border border-primary/20 bg-primary/[0.035] p-4" aria-label="Contexto do plano de aula"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Plano de aula associado</p><h3 className="mt-1 font-semibold">{selected.lessonPlan.title}</h3></div>{selected.lessonPlan.objectives && <div><p className="text-sm font-medium">Objetivos</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{selected.lessonPlan.objectives}</p></div>}{selected.lessonPlan.lessonDetails && <div><p className="text-sm font-medium">Detalhes da aula</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{selected.lessonPlan.lessonDetails}</p></div>}{(selected.lessonPlan.files.length > 0 || selected.lessonPlan.resourceUrls.length > 0) && <div className="grid gap-2 border-t pt-3"><p className="text-sm font-medium">Recursos de apoio</p>{selected.lessonPlan.files.map((file, index) => <a key={`${file.url}-${index}`} href={file.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2 text-sm text-primary hover:underline"><span className="min-w-0 truncate">{file.name}</span><span className="shrink-0 text-xs text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB · Abrir</span></a>)}{selected.lessonPlan.resourceUrls.map((url) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block truncate rounded-lg border bg-background px-3 py-2 text-sm text-primary hover:underline">{url}</a>)}</div>}</section>}
          <div className="grid gap-4">{selected.questions.map((question, index) => <section key={index} className="grid gap-3 rounded-xl border p-3 sm:p-4">
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Pergunta {index + 1}</p><p className="mt-1 whitespace-pre-wrap text-sm font-medium">{question.prompt}</p></div><Badge variant="outline" className="shrink-0">{question.points} val.</Badge></div>
            {question.type === "CHOICE" ? <fieldset className="grid gap-2"><legend className="text-sm font-medium">Escolha uma resposta</legend>{question.options.map((option, optionIndex) => <label key={optionIndex} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm has-checked:border-primary/50 has-checked:bg-primary/5"><input className="mt-0.5 accent-primary" type="radio" name={`student-answer-${selected.id}-${index}`} value={option} checked={answers[index] === option} disabled={Boolean(selected.submittedAt) || expired} onChange={() => setAnswers((current) => current.map((answer, answerIndex) => answerIndex === index ? option : answer))} /><span>{String.fromCharCode(65 + optionIndex)}. {option}</span></label>)}</fieldset> : <label className="grid gap-2"><span className="text-sm font-medium">A sua resposta</span><Textarea rows={4} maxLength={10000} placeholder="Escreva a sua resposta…" disabled={Boolean(selected.submittedAt) || expired} value={answers[index] ?? ""} onChange={(event) => setAnswers((current) => current.map((answer, answerIndex) => answerIndex === index ? event.target.value : answer))} /></label>}
          </section>)}</div>
          {!selected.submittedAt && <div className="flex flex-wrap justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" disabled={saving || expired} onClick={() => void saveAnswers(false)}>{saving ? <LoaderCircle className="animate-spin" /> : <Save />} Guardar rascunho</Button><Button type="button" disabled={saving || expired} onClick={() => void saveAnswers(true)}>{saving ? <LoaderCircle className="animate-spin" /> : <Send />} Entregar avaliação</Button></div>}
          {selected.submittedAt && <div className="grid gap-2 rounded-lg border bg-primary/5 p-3 text-sm text-primary"><p>A avaliação foi entregue. Contacte o professor se precisar de corrigir uma resposta.</p>{selected.score !== null ? <p className="font-semibold">Classificação: {selected.score} / {selected.maxScore} valores</p> : <p>A classificação ficará disponível após a correção do professor.</p>}{selected.feedback && <p className="whitespace-pre-wrap border-t border-primary/15 pt-2"><span className="font-semibold">Feedback do professor: </span>{selected.feedback}</p>}</div>}
        </>}
      </DialogContent>
    </Dialog>
  </>;
}
