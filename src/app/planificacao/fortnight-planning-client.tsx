"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ClipboardList, LoaderCircle, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

type Turma = { id: string; name: string; classe: number | null; subjects: string[] };
type Plan = {
  id: string;
  subject: string;
  turmaId: string;
  nextPlanningDate: string | null;
  analysisItems: string[];
  week1Summary: string;
  week1Objective: string;
  week1Methodology: string;
  week1Homework: string;
  week2Summary: string;
  week2Objective: string;
  week2Methodology: string;
  week2Homework: string;
  updatedAt: string;
  turma: { name: string; matrizCurricular: { classe: number } | null };
};
type Draft = Omit<Plan, "id" | "updatedAt" | "turma"> & { nextPlanningDate: string };
type Props = { turmas: Turma[] };

const blankDraft: Draft = {
  subject: "", turmaId: "", nextPlanningDate: "", analysisItems: [],
  week1Summary: "", week1Objective: "", week1Methodology: "", week1Homework: "",
  week2Summary: "", week2Objective: "", week2Methodology: "", week2Homework: "",
};
const analysisOptions = [
  { value: "RENDIMENTO_GERAL", label: "Nível de rendimento geral da turma" },
  { value: "BAIXO_DESEMPENHO", label: "Alunos com baixo desempenho ou dificuldades de aprendizagem" },
  { value: "NECESSIDADES_ESPECIAIS", label: "Alunos com necessidade educativa especial" },
];
const inputClass = "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const labelClass = "text-sm font-medium";

function dateInputValue(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

function formatDate(value: string | null) {
  if (!value) return "Data não definida";
  return new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
}

export function FortnightPlanningClient({ turmas }: Props) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const selectedTurma = turmas.find((turma) => turma.id === draft.turmaId) ?? null;

  async function loadPlans() {
    setLoading(true);
    try {
      const response = await fetch("/api/fortnight-plans", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar as planificações.");
      setPlans(result.plans ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar as planificações.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { Promise.resolve().then(() => loadPlans()); }, []);

  function startNew() {
    setEditingId("");
    setDraft({ ...blankDraft });
  }

  function editPlan(plan: Plan) {
    setEditingId(plan.id);
    setDraft({
      subject: plan.subject,
      turmaId: plan.turmaId,
      nextPlanningDate: dateInputValue(plan.nextPlanningDate),
      analysisItems: plan.analysisItems,
      week1Summary: plan.week1Summary,
      week1Objective: plan.week1Objective,
      week1Methodology: plan.week1Methodology,
      week1Homework: plan.week1Homework,
      week2Summary: plan.week2Summary,
      week2Objective: plan.week2Objective,
      week2Methodology: plan.week2Methodology,
      week2Homework: plan.week2Homework,
    });
  }

  async function savePlan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch("/api/fortnight-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, id: editingId || undefined, nextPlanningDate: draft.nextPlanningDate || null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível guardar a planificação.");
      setPlans((current) => [result.plan, ...current.filter((plan) => plan.id !== result.plan.id)]);
      setEditingId(result.plan.id);
      toast.success("Planificação quinzenal guardada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar a planificação.");
    } finally {
      setSaving(false);
    }
  }

  async function deletePlan(plan: Plan) {
    if (!window.confirm(`Eliminar a planificação de ${plan.subject} — ${plan.turma.name}?`)) return;
    const response = await fetch("/api/fortnight-plans", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: plan.id }),
    });
    const result = await response.json();
    if (!response.ok) { toast.error(result.error ?? "Não foi possível eliminar a planificação."); return; }
    setPlans((current) => current.filter((item) => item.id !== plan.id));
    if (editingId === plan.id) startNew();
    toast.success("Planificação eliminada.");
  }

  function toggleAnalysisItem(value: string) {
    setDraft((current) => ({
      ...current,
      analysisItems: current.analysisItems.includes(value)
        ? current.analysisItems.filter((item) => item !== value)
        : [...current.analysisItems, value],
    }));
  }

  function weekFields(week: 1 | 2) {
    const prefix = `week${week}` as const;
    const title = week === 1 ? "1.ª Semana" : "2.ª Semana";
    return (
      <section className="grid gap-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby={`week-${week}-title`}>
        <div className="flex items-center gap-3 border-b pb-3">
          <span className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{week}</span>
          <h3 id={`week-${week}-title`} className="font-semibold">{title}</h3>
        </div>
        <label className="grid gap-2">
          <span className={labelClass}>Sumário (tema e subtemas) *</span>
          <Textarea required rows={3} maxLength={8000} placeholder="Registe o tema e os subtemas previstos para a semana." value={draft[`${prefix}Summary`]} onChange={(event) => setDraft((current) => ({ ...current, [`${prefix}Summary`]: event.target.value }))} />
        </label>
        <div className="grid gap-4 sm:ml-8 sm:border-l-2 sm:border-primary/15 sm:pl-5">
          <label className="grid gap-2">
            <span className={labelClass}>Objectivo da aula *</span>
            <Textarea required rows={2} maxLength={8000} placeholder="O que deverão aprender ou conseguir fazer os alunos?" value={draft[`${prefix}Objective`]} onChange={(event) => setDraft((current) => ({ ...current, [`${prefix}Objective`]: event.target.value }))} />
          </label>
          <label className="grid gap-2">
            <span className={labelClass}>Metodologia *</span>
            <Textarea required rows={2} maxLength={8000} placeholder="Descreva as estratégias, actividades e recursos." value={draft[`${prefix}Methodology`]} onChange={(event) => setDraft((current) => ({ ...current, [`${prefix}Methodology`]: event.target.value }))} />
          </label>
        </div>
        <label className="grid gap-2">
          <span className={labelClass}>Tarefa para casa (opcional)</span>
          <Textarea rows={2} maxLength={8000} placeholder="Indique uma tarefa, se aplicável." value={draft[`${prefix}Homework`]} onChange={(event) => setDraft((current) => ({ ...current, [`${prefix}Homework`]: event.target.value }))} />
        </label>
      </section>
    );
  }

  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,.8fr)]">
      <Card className="shadow-sm">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>{editingId ? "Editar planificação" : "Nova planificação quinzenal"}</CardTitle>
              <CardDescription className="mt-1">Preencha as duas semanas e registe os aspectos a considerar antes de começar.</CardDescription>
            </div>
            <Button type="button" variant="outline" onClick={startNew}><Plus /> Nova planificação</Button>
          </div>
        </CardHeader>
        <CardContent>
          {turmas.length ? <form className="grid gap-5" onSubmit={savePlan}>
            <section className="grid gap-3 rounded-xl border border-red-200 bg-red-50/70 p-4 dark:border-red-900/60 dark:bg-red-950/20">
              <div className="flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-300"><ClipboardList className="size-4" /> Ao começar, é importante analisar o seguinte:</div>
              <div className="grid gap-2 pl-1 sm:pl-6">
                {analysisOptions.map((option) => <label key={option.value} className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
                  <input type="checkbox" checked={draft.analysisItems.includes(option.value)} onChange={() => toggleAnalysisItem(option.value)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                  <span>{option.label}</span>
                </label>)}
              </div>
            </section>

            <div className="grid gap-4 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2 sm:p-5">
              <label className="grid gap-2">
                <span className={labelClass}>Disciplina *</span>
                <select required className={inputClass} value={draft.subject} onChange={(event) => setDraft((current) => ({ ...current, subject: event.target.value }))}>
                  <option value="">Seleccione uma disciplina</option>
                  {(selectedTurma?.subjects ?? []).map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                </select>
              </label>
              <label className="grid gap-2">
                <span className={labelClass}>Próxima planificação</span>
                <input type="date" className={inputClass} value={draft.nextPlanningDate} onChange={(event) => setDraft((current) => ({ ...current, nextPlanningDate: event.target.value }))} />
              </label>
              <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
                <label className="grid gap-2">
                  <span className={labelClass}>Classe</span>
                  <input className={`${inputClass} bg-muted/50`} readOnly value={selectedTurma?.classe ? `${selectedTurma.classe}.ª classe` : "Automática pela turma"} />
                </label>
                <label className="grid gap-2">
                  <span className={labelClass}>Turma *</span>
                  <select required className={inputClass} value={draft.turmaId} onChange={(event) => setDraft((current) => ({ ...current, turmaId: event.target.value, subject: "" }))}>
                    <option value="">Seleccione uma turma</option>
                    {turmas.map((turma) => <option key={turma.id} value={turma.id}>{turma.name}</option>)}
                  </select>
                </label>
              </div>
            </div>

            {weekFields(1)}
            {weekFields(2)}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <span className="text-xs text-muted-foreground">A planificação fica guardada na escola activa e só é visível para si.</span>
              <Button type="submit" disabled={saving || loading}>{saving ? <LoaderCircle className="animate-spin" /> : <Save />}{saving ? "A guardar…" : editingId ? "Guardar alterações" : "Guardar planificação"}</Button>
            </div>
          </form> : <div className="grid min-h-48 place-content-center justify-items-center gap-2 rounded-xl border border-dashed p-6 text-center"><CalendarDays className="size-7 text-muted-foreground" /><p className="font-medium">Não há turmas atribuídas à sua conta.</p><p className="max-w-md text-sm text-muted-foreground">Peça à administração da escola para associar turmas e disciplinas ao seu perfil.</p></div>}
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader><CardTitle>Planificações guardadas</CardTitle><CardDescription>Os seus registos quinzenais nesta escola.</CardDescription></CardHeader>
        <CardContent className="grid gap-3">
          {loading ? <p className="py-4 text-sm text-muted-foreground">A carregar planificações…</p> : plans.length ? plans.map((plan) => <article key={plan.id} className={`grid gap-3 rounded-xl border p-3 ${editingId === plan.id ? "border-primary/50 bg-primary/5" : "bg-card"}`}>
            <div className="grid gap-1">
              <p className="font-semibold">{plan.subject}</p>
              <p className="text-sm text-muted-foreground">{plan.turma.name}{plan.turma.matrizCurricular?.classe ? ` · ${plan.turma.matrizCurricular.classe}.ª classe` : ""}</p>
              <p className="text-xs text-muted-foreground">Próxima planificação: {formatDate(plan.nextPlanningDate)}</p>
              <p className="mt-1 line-clamp-2 text-sm">{plan.week1Summary}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant="outline">Actualizada {formatDate(plan.updatedAt)}</Badge>
              <div className="flex gap-2"><Button type="button" size="sm" variant="outline" onClick={() => editPlan(plan)}>Editar</Button><Button type="button" size="icon-sm" variant="ghost" aria-label={`Eliminar planificação de ${plan.subject}`} onClick={() => void deletePlan(plan)}><Trash2 className="size-4" /></Button></div>
            </div>
          </article>) : <div className="grid min-h-40 place-content-center justify-items-center gap-2 rounded-xl border border-dashed p-5 text-center"><CalendarDays className="size-6 text-muted-foreground" /><p className="text-sm font-medium">Ainda não há planificações.</p><p className="text-xs text-muted-foreground">Guarde a primeira planificação quinzenal no formulário.</p></div>}
        </CardContent>
      </Card>
    </div>
  );
}