"use client";

import { useEffect, useState } from "react";
import { BookOpenText, CircleHelp, ExternalLink, GraduationCap, LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Assignment = {
  id: string;
  title: string;
  subject: string;
  level: string;
  instructions: string;
  lessonPlan: { title: string; objectives: string; lessonDetails: string; resourceUrls: string[]; files: Array<{ name: string; url: string; size: number }> } | null;
  turmaName: string;
  maxScore: number;
  score: number | null;
  feedback: string | null;
  submittedAt: string | null;
};

export function StudentLearningClient({ mode }: { mode: "explanation" | "grades" }) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [selectedSubject, setSelectedSubject] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/student/assignments", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar os dados.");
        return result.assignments as Assignment[];
      })
      .then((result) => { if (active) setAssignments(result); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os dados."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const explanations = assignments.filter((assignment) => assignment.lessonPlan || assignment.instructions.trim());
  const disciplines = [...new Set(explanations.map((assignment) => assignment.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
  const visibleExplanations = selectedSubject === "all"
    ? explanations
    : explanations.filter((assignment) => assignment.subject === selectedSubject);
  const graded = assignments.filter((assignment) => assignment.submittedAt && assignment.score !== null);
  const percentageAverage = graded.length
    ? graded.reduce((sum, assignment) => sum + (assignment.maxScore > 0 ? (assignment.score! / assignment.maxScore) * 100 : 0), 0) / graded.length
    : null;

  return <div className="mx-auto grid w-full max-w-[1440px] gap-5 px-4 py-6 sm:px-6 lg:gap-6 lg:px-8 lg:py-8">
    {mode === "explanation" ? <>
      <div><div className="flex items-center gap-2 text-primary"><BookOpenText className="size-5" /><h1 className="text-2xl font-bold tracking-tight">Aulas</h1></div><p className="mt-2 text-sm text-muted-foreground">Reveja instruções, objectivos e materiais de apoio associados aos trabalhos da tua turma, filtrando por disciplina.</p></div>
      {loading ? <LoadingCard /> : error ? <ErrorCard error={error} /> : explanations.length ? <>
        <Tabs value={selectedSubject} onValueChange={(value) => { if (value) setSelectedSubject(value); }} className="min-w-0">
          <TabsList aria-label="Filtrar aulas por disciplina" className="h-auto max-w-full justify-start gap-1 overflow-x-auto bg-muted/60 p-1">
            <TabsTrigger value="all" className="shrink-0">Todas <Badge variant="secondary" className="ml-1">{explanations.length}</Badge></TabsTrigger>
            {disciplines.map((subject) => <TabsTrigger key={subject} value={subject} className="shrink-0">{subject}<Badge variant="secondary" className="ml-1">{explanations.filter((assignment) => assignment.subject === subject).length}</Badge></TabsTrigger>)}
          </TabsList>
        </Tabs>
        {visibleExplanations.map((assignment) => <Card key={assignment.id} className="shadow-sm"><CardHeader><div className="flex flex-wrap gap-2"><Badge variant="outline">{assignment.subject}</Badge><Badge variant="secondary">{assignment.turmaName}</Badge></div><CardTitle>{assignment.lessonPlan?.title ?? assignment.title}</CardTitle><CardDescription>{assignment.level}</CardDescription></CardHeader><CardContent className="grid gap-4">
        {assignment.instructions && <section className="grid gap-1"><h2 className="text-sm font-semibold">Instruções do professor</h2><p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{assignment.instructions}</p></section>}
        {assignment.lessonPlan?.objectives && <section className="grid gap-1"><h2 className="text-sm font-semibold">Objectivos de aprendizagem</h2><p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{assignment.lessonPlan.objectives}</p></section>}
        {assignment.lessonPlan?.lessonDetails && <section className="grid gap-1"><h2 className="text-sm font-semibold">Explicação da aula</h2><p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{assignment.lessonPlan.lessonDetails}</p></section>}
        {assignment.lessonPlan && (assignment.lessonPlan.files.length > 0 || assignment.lessonPlan.resourceUrls.length > 0) && <section className="grid gap-2 border-t pt-3"><h2 className="text-sm font-semibold">Materiais de apoio</h2>{assignment.lessonPlan.files.map((file) => <a key={`${file.url}-${file.name}`} href={file.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm text-primary hover:bg-muted/50"><span className="truncate">{file.name}</span><span className="inline-flex shrink-0 items-center gap-1 text-xs">{Math.max(1, Math.round(file.size / 1024))} KB <ExternalLink className="size-3" /></span></a>)}{assignment.lessonPlan.resourceUrls.map((url) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 truncate rounded-lg border px-3 py-2 text-sm text-primary hover:bg-muted/50">{url}<ExternalLink className="size-3 shrink-0" /></a>)}</section>}
      </CardContent></Card>)}
      </> : <EmptyCard icon="explanation" text="Ainda não há explicações ou materiais associados aos teus trabalhos." />}
    </> : <>
      <div><div className="flex items-center gap-2 text-primary"><GraduationCap className="size-5" /><h1 className="text-2xl font-bold tracking-tight">Notas</h1></div><p className="mt-2 text-sm text-muted-foreground">Classificações e comentários disponíveis para os trabalhos já corrigidos.</p></div>
      {loading ? <LoadingCard /> : error ? <ErrorCard error={error} /> : <>
        <div className="grid gap-3 sm:grid-cols-2"><Card><CardHeader className="pb-2"><CardDescription>Trabalhos corrigidos</CardDescription><CardTitle className="text-3xl">{graded.length}</CardTitle></CardHeader></Card><Card><CardHeader className="pb-2"><CardDescription>Média percentual</CardDescription><CardTitle className="text-3xl">{percentageAverage === null ? "—" : `${percentageAverage.toFixed(1)}%`}</CardTitle></CardHeader></Card></div>
        {graded.length ? graded.map((assignment) => <Card key={assignment.id} className="shadow-sm"><CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><div className="mb-2 flex flex-wrap gap-2"><Badge variant="outline">{assignment.subject}</Badge><Badge variant="secondary">{assignment.turmaName}</Badge></div><CardTitle>{assignment.title}</CardTitle><CardDescription>{assignment.level}</CardDescription></div><div className="rounded-xl bg-primary/10 px-4 py-2 text-center"><p className="text-xs text-muted-foreground">Classificação</p><p className="text-xl font-bold text-primary">{assignment.score} <span className="text-sm font-medium">/ {assignment.maxScore}</span></p></div></CardHeader>{assignment.feedback && <CardContent><div className="rounded-lg border bg-muted/30 p-3"><p className="text-sm font-semibold">Comentário do professor</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{assignment.feedback}</p></div></CardContent>}</Card>) : <EmptyCard icon="grades" text="As notas dos trabalhos aparecerão aqui depois de entregues e corrigidos pelo professor." />}
      </>}
    </>}
  </div>;
}

function LoadingCard() {
  return <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> A carregar…</CardContent></Card>;
}

function ErrorCard({ error }: { error: string }) {
  return <Card role="alert" className="border-destructive/40"><CardContent className="py-6 text-sm text-destructive">{error}</CardContent></Card>;
}

function EmptyCard({ icon, text }: { icon: "explanation" | "grades"; text: string }) {
  const Icon = icon === "explanation" ? CircleHelp : GraduationCap;
  return <Card className="border-dashed"><CardContent className="grid min-h-56 place-content-center justify-items-center gap-3 p-6 text-center"><span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-6" /></span><p className="max-w-md text-sm text-muted-foreground">{text}</p></CardContent></Card>;
}