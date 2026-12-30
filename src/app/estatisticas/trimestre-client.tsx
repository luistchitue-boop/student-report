"use client";

import { useEffect, useMemo, useState } from "react";
import { Award, BarChart3, BookOpenCheck, CircleAlert, Download, LoaderCircle, Medal, TrendingDown, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { generateTrimestralStatisticsPdf, type StatisticsPaperSize } from "@/lib/trimestral-statistics-pdf";

type Turma = { id: string; name: string; gradeScale: number };
type SubjectStat = { subject: string; positiveCount: number; negativeCount: number; assessedCount: number; average: number | null; passRate: number | null; negativeRate: number | null };
type RankedStudent = { id: string; name: string; avatarUrl: string | null; average: number; assessedCount: number };
type Statistics = { activeStudentCount: number; assessedStudentCount: number; assessedMarkCount: number; classAverage: number | null; positiveCount: number; negativeCount: number; negativeRate: number | null; leastPerformingSubject: SubjectStat | null; subjects: SubjectStat[]; topStudents: RankedStudent[] };
type ResponseData = { turma: { id: string; name: string; academicYear: string; trimester: string; gradeScale: number; classe: number | null; classes: number[]; count: number }; statistics: Statistics };

const trimesterLabels = { I: "1.º trimestre", II: "2.º trimestre", III: "3.º trimestre" } as const;
const topChartConfig = { average: { label: "Média MT", color: "var(--chart-1)" } } satisfies ChartConfig;

function numberLabel(value: number | null | undefined) {
  return value == null ? "—" : new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
}

export function TrimesterStatisticsClient({ turmas, initialTurmaId, school }: { turmas: Turma[]; initialTurmaId: string; school: { name: string; logoDataUrl: string | null; qrTarget: string | null } }) {
  const [selectedTurmaIds, setSelectedTurmaIds] = useState<string[]>(initialTurmaId ? [initialTurmaId] : []);
  const [trimester, setTrimester] = useState<"I" | "II" | "III">("I");
  const [data, setData] = useState<ResponseData | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingMerit, setExportingMerit] = useState(false);
  const [paperSize, setPaperSize] = useState<StatisticsPaperSize>("a4");
  const [error, setError] = useState("");
  const selectedTurmas = turmas.filter((turma) => selectedTurmaIds.includes(turma.id));
  const selectedScales = [...new Set(selectedTurmas.map(({ gradeScale }) => gradeScale))];
  const hasMixedScales = selectedScales.length > 1;
  const subjectsForChart = useMemo(() => data?.statistics.subjects ?? [], [data]);
  const passMark = (data?.turma.gradeScale ?? 20) / 2;
  const subjectChartConfig = {
    positiveCount: { label: `Positivas (≥ ${passMark})`, color: "var(--chart-2)" },
    negativeCount: { label: `Negativas (< ${passMark})`, color: "var(--chart-5)" },
  } satisfies ChartConfig;

  useEffect(() => {
    if (!selectedTurmaIds.length || hasMixedScales) return;
    let cancelled = false;
    fetch(`/api/estatisticas/trimestrais?turmaIds=${encodeURIComponent(selectedTurmaIds.join(","))}&trimester=${trimester}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as ResponseData & { error?: string };
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar as estatísticas.");
        return result;
      })
      .then((result) => { if (!cancelled) { setData(result); setError(""); setLoading(false); } })
      .catch((cause: unknown) => { if (!cancelled) { setData(null); setError(cause instanceof Error ? cause.message : "Não foi possível carregar as estatísticas."); setLoading(false); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedTurmaIds, hasMixedScales, trimester]);

  const stats = data?.statistics;

  async function exportPdf() {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const pdf = await generateTrimestralStatisticsPdf({
        schoolName: school.name,
        logoDataUrl: school.logoDataUrl,
        qrTarget: school.qrTarget,
        turmaName: data.turma.name,
        academicYear: data.turma.academicYear,
        trimester: data.turma.trimester,
        classe: data.turma.classe,
        gradeScale: data.turma.gradeScale,
        ...data.statistics,
        paperSize,
      });
      const safeTurma = data.turma.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "turma";
      pdf.save(`estatisticas-${data.turma.trimester.toLowerCase()}-${safeTurma}-${paperSize}.pdf`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar o PDF.");
    } finally { setExporting(false); }
  }

  async function exportMeritBoards() {
    if (exportingMerit) return;
    setExportingMerit(true);
    setError("");
    try {
      const response = await fetch(`/api/estatisticas/merit?trimester=${trimester}`, { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? "Não foi possível gerar o quadro de mérito.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = `quadro-de-merito-${trimester.toLowerCase()}.pdf`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar o quadro de mérito.");
    } finally { setExportingMerit(false); }
  }

  function toggleTurma(turmaId: string) {
    const next = selectedTurmaIds.includes(turmaId)
      ? selectedTurmaIds.filter((id) => id !== turmaId)
      : [...selectedTurmaIds, turmaId];
    const scales = new Set(turmas.filter((turma) => next.includes(turma.id)).map(({ gradeScale }) => gradeScale));
    setSelectedTurmaIds(next);
    setData(null);
    setError("");
    setLoading(next.length > 0 && scales.size === 1);
  }

  return <section className="grid gap-5" aria-label="Estatísticas de desempenho trimestral">
    <Card className="overflow-hidden border-border/70 shadow-sm">
      <div className="grid gap-5 bg-gradient-to-br from-primary/[0.08] via-card to-card p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(260px,.8fr)] lg:items-end">
        <div><Badge variant="secondary" className="mb-3">Desempenho por MT</Badge><h2 className="text-xl font-semibold tracking-tight">{selectedTurmaIds.length > 1 ? "Análise colectiva das turmas" : "Análise da turma"}</h2><p className="mt-1 text-sm text-muted-foreground">As médias são calculadas pela pauta oficial. Notas em falta não são tratadas como zero.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset className="grid gap-2 text-sm font-medium sm:row-span-2"><legend>Turmas <span className="font-normal text-muted-foreground">(pode seleccionar várias)</span></legend><div className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border bg-background p-2">{turmas.map((turma) => { const checked = selectedTurmaIds.includes(turma.id); return <label key={turma.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 font-normal hover:bg-muted/60"><input type="checkbox" checked={checked} disabled={!checked && selectedTurmaIds.length >= 20} onChange={() => toggleTurma(turma.id)} className="size-4 accent-primary" /><span className="min-w-0 flex-1 truncate">{turma.name}</span><Badge variant="outline" className="text-[10px]">0–{turma.gradeScale}</Badge></label>; })}</div><span className="text-xs font-normal text-muted-foreground">Seleccione até 20 turmas. Uma selecção pode incluir uma única turma ou várias da mesma escala.</span></fieldset>
          <label className="grid gap-2 text-sm font-medium">Trimestre<Select value={trimester} onValueChange={(value) => { if (value === "I" || value === "II" || value === "III") { setData(null); setLoading(selectedTurmaIds.length > 0 && !hasMixedScales); setError(""); setTrimester(value); } }}><SelectTrigger className="h-10 w-full bg-background"><SelectValue /></SelectTrigger><SelectContent alignItemWithTrigger={false}>{Object.entries(trimesterLabels).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></label>
        </div>
        {selectedTurmas.length > 0 && <p className="text-xs text-muted-foreground">{selectedTurmas.length} turma(s) seleccionada(s) · escala 0–{selectedScales[0] ?? "—"}</p>}
        <div className="flex flex-wrap justify-end gap-2 lg:col-span-2"><Button type="button" variant="outline" onClick={() => void exportMeritBoards()} disabled={exportingMerit || !turmas.length}><Medal />{exportingMerit ? "A gerar quadro…" : "Quadro de mérito"}</Button><span className="self-center text-xs text-muted-foreground">Inclui as turmas autorizadas na escala 0–20.</span></div>
      </div>
    </Card>

    {hasMixedScales && <Card role="alert" className="border-amber-500/40 bg-amber-500/[0.06]"><CardContent className="flex items-start gap-3 p-4 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" /><p>Não é possível calcular estatísticas colectivas porque as turmas seleccionadas usam escalas diferentes ({selectedScales.map((scale) => `0–${scale}`).join(" e ")}). Seleccione apenas turmas com a mesma escala.</p></CardContent></Card>}
    {selectedTurmaIds.length === 0 && <Card className="border-dashed"><CardContent className="py-10 text-center text-sm text-muted-foreground">Seleccione pelo menos uma turma para consultar as estatísticas.</CardContent></Card>}
    {error && <Card className="border-destructive/30 bg-destructive/[0.035]"><CardContent className="flex items-start gap-3 p-4 text-sm text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" /><p>{error}</p></CardContent></Card>}
    {loading && <Card><CardContent className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> A calcular as médias do trimestre…</CardContent></Card>}
    {!loading && !error && !turmas.length && <Card className="border-dashed"><CardContent className="py-16 text-center text-sm text-muted-foreground">Não existem turmas disponíveis para análise nesta escola e ano letivo.</CardContent></Card>}
    {!loading && !error && data && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold">{data.turma.count > 1 ? `Resumo colectivo · ${data.turma.count} turmas` : data.turma.name}</h3><p className="text-sm text-muted-foreground">{trimesterLabels[trimester]} · {data.turma.classe ? `${data.turma.classe}.ª classe` : `${data.turma.classes.map((classe) => `${classe}.ª`).join(", ")} classes`} · Ano letivo {data.turma.academicYear}</p></div><div className="flex flex-wrap items-center gap-2"><Badge variant="outline">Escala 0–{data.turma.gradeScale}</Badge><Select value={paperSize} onValueChange={(value) => { if (value === "a2" || value === "a3" || value === "a4") setPaperSize(value); }}><SelectTrigger className="h-9 w-28 bg-background" aria-label="Formato do PDF"><SelectValue /></SelectTrigger><SelectContent alignItemWithTrigger={false}><SelectItem value="a4">A4</SelectItem><SelectItem value="a3">A3</SelectItem><SelectItem value="a2">A2</SelectItem></SelectContent></Select><Button type="button" size="sm" onClick={() => void exportPdf()} disabled={exporting || loading}><Download />{exporting ? "A gerar PDF…" : "Exportar PDF"}</Button></div></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={BarChart3} label="Média da turma" value={numberLabel(stats?.classAverage)} detail="Média de todas as MT disponíveis" />
        <Metric icon={Users} label="Alunos avaliados" value={`${stats?.assessedStudentCount ?? 0} / ${stats?.activeStudentCount ?? 0}`} detail="Com pelo menos uma MT" />
        <Metric icon={BookOpenCheck} label="MT registadas" value={String(stats?.assessedMarkCount ?? 0)} detail={`${stats?.positiveCount ?? 0} positivas · ${stats?.negativeCount ?? 0} negativas (${stats?.negativeRate == null ? "—" : `${stats.negativeRate.toFixed(1)}%`})`} />
        <Metric icon={TrendingDown} label="Menor média por disciplina" value={stats?.leastPerformingSubject ? numberLabel(stats.leastPerformingSubject.average) : "—"} detail={stats?.leastPerformingSubject?.subject ?? "Sem MT disponíveis"} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.85fr)]">
        <Card className="shadow-sm"><CardHeader><CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="size-4 text-primary" /> Positivas e negativas por disciplina</CardTitle><CardDescription>Contagem de MT ≥ {passMark} e MT &lt; {passMark} na escala {data.turma.gradeScale}, entre os alunos com classificação disponível.</CardDescription></CardHeader><CardContent>
          {subjectsForChart.some((subject) => subject.assessedCount > 0) ? <ChartContainer config={subjectChartConfig} className="h-[320px] w-full aspect-auto"><BarChart accessibilityLayer data={subjectsForChart} layout="vertical" margin={{ left: 8, right: 12, top: 4, bottom: 4 }} barGap={4}><CartesianGrid horizontal={false} /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="subject" width={132} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><Bar dataKey="positiveCount" stackId="counts" fill="var(--color-positiveCount)" radius={[0, 4, 4, 0]} /><Bar dataKey="negativeCount" stackId="counts" fill="var(--color-negativeCount)" radius={[0, 4, 4, 0]} /></BarChart></ChartContainer> : <EmptyChart text="Ainda não existem MT disponíveis para este trimestre." />}
        </CardContent></Card>
        <Card className="shadow-sm"><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Award className="size-4 text-primary" /> Top 5 alunos</CardTitle><CardDescription>Ordenado pela média das MT disponíveis; a cobertura indica disciplinas avaliadas.</CardDescription></CardHeader><CardContent>
          {stats?.topStudents.length ? <><ChartContainer config={topChartConfig} className="h-[260px] w-full aspect-auto"><BarChart accessibilityLayer data={[...stats.topStudents].reverse()} layout="vertical" margin={{ left: 10, right: 18, top: 4, bottom: 4 }}><CartesianGrid horizontal={false} /><XAxis type="number" domain={[0, data.turma.gradeScale]} tickLine={false} axisLine={false} /><YAxis type="category" dataKey="name" width={118} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} /><ChartTooltip cursor={false} content={<ChartTooltipContent formatter={(value, _name, item) => <span>{numberLabel(Number(value))} valores · {item.payload.assessedCount} disciplina(s)</span>} />} /><Bar dataKey="average" fill="var(--color-average)" radius={[0, 5, 5, 0]} /></BarChart></ChartContainer><div className="grid gap-2 border-t pt-3">{stats.topStudents.map((student, index) => <div key={student.id} className="flex items-center gap-3 rounded-lg bg-muted/30 p-2.5"><span className="w-6 text-center text-xs font-bold text-muted-foreground">#{index + 1}</span><Avatar className="size-9"><AvatarImage src={student.avatarUrl ?? undefined} alt={student.name} /><AvatarFallback>{initials(student.name)}</AvatarFallback></Avatar><span className="min-w-0 flex-1 truncate text-sm font-medium">{student.name}</span><span className="text-right"><span className="block text-sm font-semibold tabular-nums">{numberLabel(student.average)}</span><span className="text-xs text-muted-foreground">{student.assessedCount} disciplina(s)</span></span></div>)}</div></> : <EmptyChart text="Ainda não há alunos com MT calculável para classificar." />}
        </CardContent></Card>
      </div>
      <Card className="shadow-sm"><CardHeader><CardTitle className="text-base">Resumo por disciplina</CardTitle><CardDescription>As taxas são calculadas apenas entre classificações existentes; uma MT em falta não entra no denominador.</CardDescription></CardHeader><CardContent><div className="grid gap-2">{stats?.subjects.map((subject) => <div key={subject.subject} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_repeat(5,minmax(75px,.45fr))] sm:items-center"><div className="min-w-0"><p className="truncate font-medium">{subject.subject}</p><p className="text-xs text-muted-foreground">{subject.assessedCount} / {stats.activeStudentCount} alunos avaliados</p></div><SummaryValue label="Média MT" value={numberLabel(subject.average)} /><SummaryValue label="Positivas" value={String(subject.positiveCount)} positive /><SummaryValue label="Negativas" value={String(subject.negativeCount)} negative /><SummaryValue label="Taxa positiva" value={subject.passRate === null ? "—" : `${subject.passRate.toFixed(1)}%`} /><SummaryValue label="Taxa negativa" value={subject.negativeRate === null ? "—" : `${subject.negativeRate.toFixed(1)}%`} /></div>)}</div></CardContent></Card>
    </>}
  </section>;
}

function Metric({ icon: Icon, label, value, detail }: { icon: typeof Users; label: string; value: string; detail: string }) {
  return <Card className="border-border/70 shadow-sm"><CardHeader className="flex-row items-start justify-between gap-3 pb-2"><div className="space-y-1"><CardDescription>{label}</CardDescription><CardTitle className="text-2xl tabular-nums">{value}</CardTitle></div><span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-5" /></span></CardHeader><CardContent className="pt-0 text-xs text-muted-foreground">{detail}</CardContent></Card>;
}

function SummaryValue({ label, value, positive, negative }: { label: string; value: string; positive?: boolean; negative?: boolean }) {
  return <div className="flex items-center justify-between gap-2 sm:block"><p className="text-xs text-muted-foreground">{label}</p><p className={`text-sm font-semibold tabular-nums ${positive ? "text-emerald-700 dark:text-emerald-400" : negative ? "text-destructive" : ""}`}>{value}</p></div>;
}

function EmptyChart({ text }: { text: string }) {
  return <div className="flex h-[320px] items-center justify-center rounded-xl border border-dashed px-5 text-center text-sm text-muted-foreground">{text}</div>;
}
