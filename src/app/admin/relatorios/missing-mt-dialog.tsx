"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { getEditableTrimesterWeeks, getStudentsWithMissingMt } from "@/lib/missing-mt-correction";
import { formatCouncilGrade } from "@/lib/council-grade-format";
import type { BoletimTrimester } from "@/lib/trimester-periods";

type SourceGrade = { id: string; subject: string; value: number; term: string; assessmentType: "AC2" | "NPP" | "NPT" | null; trimester: BoletimTrimester | null; createdAt: string };
type MissingSubject = { disciplina: string; mac1: number | null; mac2: number | null; mac3: number | null; mt1: number | null; mt2: number | null; mt3: number | null; npp: number | null; ac2?: number | null; npt1: number | null; npt2: number | null; npt3: number | null; temExameFinal: boolean };
type MissingStudent = { id: string; name: string; active: boolean; sourceGrades: SourceGrade[]; subjects: MissingSubject[] };
type PautaResponse = { pauta: { matrix: { classe: number } | null; students: MissingStudent[] } | null };
type Turma = { id: string; name: string; educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null; gradeScale: number };
type DirectSlot = { key: string; label: string; value: number | null; gradeId?: string; term?: string; kind: "weekly" | "assessment" | "npt"; assessmentType?: "AC2" | "NPP" };

export function MissingMtDialog({ open, onOpenChange, turma, trimester, academicYear }: { open: boolean; onOpenChange: (open: boolean) => void; turma: Turma | null; trimester: BoletimTrimester | null; academicYear: string }) {
  const [pauta, setPauta] = useState<PautaResponse["pauta"]>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const requestId = useRef(0);
  const turmaId = turma?.id ?? "";

  useEffect(() => {
    if (!open || !turmaId || !trimester) return;
    const requestSequence = requestId;
    const request = ++requestSequence.current;
    Promise.resolve().then(() => { if (request === requestId.current) { setLoading(true); setError(""); setNotice(""); setDrafts({}); } });
    fetch(`/api/pautas?turmaId=${encodeURIComponent(turmaId)}&trimester=${trimester}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as PautaResponse & { error?: string };
        if (!response.ok) throw new Error(result.error || "Não foi possível carregar as classificações da turma.");
        return result;
      })
      .then((result) => { if (request === requestId.current) setPauta(result.pauta); })
      .catch((cause: unknown) => { if (request === requestId.current) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as classificações."); })
      .finally(() => { if (request === requestId.current) setLoading(false); });
    return () => { requestSequence.current++; };
  }, [open, turmaId, trimester]);

  const missingStudents = useMemo(() => trimester ? getStudentsWithMissingMt<MissingStudent, MissingSubject>(pauta?.students ?? [], trimester) : [], [pauta, trimester]);
  const weeks = useMemo(() => trimester ? getEditableTrimesterWeeks(academicYear, trimester) : [], [academicYear, trimester]);

  function slotsFor(student: MissingStudent, subject: MissingSubject): DirectSlot[] {
    if (!trimester) return [];
    const direct = student.sourceGrades.filter((grade) => grade.subject === subject.disciplina);
    const weekly = direct.filter((grade) => grade.assessmentType === null);
    const slots: DirectSlot[] = [];
    const weeklyTerms = new Set(weeks.map((week) => week.term));
    const existingTerms = new Set(weekly.map((grade) => grade.term));
    const allWeeklyTerms = new Set([...weeklyTerms, ...existingTerms]);
    for (const term of [...allWeeklyTerms].sort()) {
      const slotWeek = weeks.find((week) => week.term === term);
      const sourceEntries = weekly.filter((grade) => grade.term === term);
      if (sourceEntries.length) {
        for (const grade of sourceEntries) slots.push({ key: `grade:${grade.id}`, label: `AC1 · ${term.replace("Semanal:", "").replace(":", " a ")}`, value: grade.value, gradeId: grade.id, kind: "weekly" });
      } else if (slotWeek) {
        slots.push({ key: `new:AC1:${student.id}:${subject.disciplina}:${term}`, label: `AC1 · ${slotWeek.weekStart} a ${slotWeek.weekEnd}`, value: null, term, kind: "weekly" });
      }
    }
    const assessmentType = turma?.educationType === "ENSINO_GERAL" ? "AC2" : "NPP";
    const assessmentGrades = direct.filter((grade) => grade.assessmentType === assessmentType && grade.trimester === trimester);
    if (assessmentGrades.length) {
      for (const grade of assessmentGrades) slots.push({ key: `grade:${grade.id}`, label: `${assessmentType} · ${trimester} trimestre`, value: grade.value, gradeId: grade.id, kind: "assessment", assessmentType });
    } else {
      slots.push({ key: `new:${assessmentType}:${student.id}:${subject.disciplina}:${trimester}`, label: `${assessmentType} · ${trimester} trimestre`, value: assessmentType === "AC2" ? subject.ac2 ?? null : subject.npp ?? null, kind: "assessment", assessmentType });
    }
    const npt = direct.find((grade) => grade.assessmentType === "NPT" && grade.trimester === trimester);
    const nptField = `npt${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}` as "npt1" | "npt2" | "npt3";
    slots.push({ key: `npt:${student.id}:${subject.disciplina}:${trimester}`, label: `NPT · ${trimester} trimestre`, value: npt?.value ?? subject[nptField] ?? null, kind: "npt" });
    return slots;
  }

  async function reload() {
    if (!turma || !trimester) return;
    const response = await fetch(`/api/pautas?turmaId=${encodeURIComponent(turma.id)}&trimester=${trimester}`, { cache: "no-store" });
    const result = await response.json() as PautaResponse & { error?: string };
    if (!response.ok) throw new Error(result.error || "Não foi possível actualizar as classificações.");
    setPauta(result.pauta);
    setDrafts({});
  }

  async function saveDirectGrade(student: MissingStudent, subject: MissingSubject, slot: DirectSlot) {
    if (!turma || !trimester || savingKey) return;
    const raw = drafts[slot.key] ?? (slot.value == null ? "" : String(slot.value));
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || value < 0 || value > turma.gradeScale) {
      setError(`Informe uma nota válida entre 0 e ${turma.gradeScale} para ${slot.label}.`);
      return;
    }
    setSavingKey(slot.key); setError(""); setNotice("");
    try {
      let response: Response;
      if (slot.kind === "npt") {
        response = await fetch("/api/pautas/conselho/grades", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turmaId: turma.id, studentId: student.id, subject: subject.disciplina, trimester, assessmentType: "NPT", value }) });
      } else if (slot.gradeId) {
        response = await fetch("/api/student-record", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "grade", id: slot.gradeId, value }) });
      } else if (slot.kind === "weekly") {
        response = await fetch("/api/student-record", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ studentId: student.id, grades: [{ subject: subject.disciplina, value, term: slot.term }] }) });
      } else {
        response = await fetch("/api/mini-pauta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turmaId: turma.id, subject: subject.disciplina, assessmentType: slot.assessmentType, trimester, grades: [{ studentId: student.id, value }] }) });
      }
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar a classificação.");
      await reload();
      setNotice(`${slot.label} guardada para ${student.name}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível guardar a classificação."); }
    finally { setSavingKey(null); }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="flex max-h-[92svh] flex-col overflow-hidden p-0 sm:max-w-5xl">
      <DialogCloseButton />
      <DialogHeader className="shrink-0 border-b bg-background px-6 pb-4 pt-12">
        <DialogTitle>MT em falta · {turma?.name}</DialogTitle>
        <DialogDescription>Alunos activos com pelo menos uma MT não calculável no {trimester} trimestre. Edite classificações directas; médias MAC/MT são recalculadas automaticamente.</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-6">
        {loading && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />A carregar classificações…</div>}
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-primary">{notice}</p>}
        {!loading && pauta && !pauta.matrix && <p className="text-sm text-muted-foreground">A turma ainda não tem matriz curricular trimestral configurada.</p>}
        {!loading && pauta?.matrix && !missingStudents.length && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Todos os alunos activos têm MT calculável neste trimestre.</p>}
        {!loading && missingStudents.map(({ student, subjects: missingSubjects }) => {
          if (!turma || !pauta) return null;
          return <details key={student.id} className="group rounded-xl border p-4" open={missingStudents.length === 1}>
            <summary className="cursor-pointer list-none"><span className="flex flex-wrap items-center justify-between gap-2"><span className="text-lg font-semibold">{student.name}</span><Badge variant="destructive">{missingSubjects.length} disciplina(s) sem MT</Badge></span></summary>
            <div className="mt-4 grid gap-3">
              {missingSubjects.map((subject) => {
                const slots = slotsFor(student, subject);
                return <section key={subject.disciplina} className="grid gap-3 rounded-lg border bg-muted/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{subject.disciplina}</h3><span className="text-sm font-bold text-destructive">MT: —</span></div>
                  <p className="text-xs text-muted-foreground">MAC actual: {formatCouncilGrade(subject[`mac${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}` as "mac1" | "mac2" | "mac3"]) || "—"}. As médias calculadas não são editáveis.</p>
                  {!slots.length && <p className="text-sm text-muted-foreground">Não há avaliações directas disponíveis para editar.</p>}
                  {slots.map((slot) => {
                    const value = drafts[slot.key] ?? (slot.value == null ? "" : String(slot.value));
                    const disabledNpt = slot.kind === "npt" && turma.educationType === "ENSINO_TECNICO" && pauta.matrix?.classe === 12 && trimester === "III" && subject.temExameFinal;
                    return <div key={slot.key} className="grid gap-2 rounded-md bg-background p-3 sm:grid-cols-[minmax(0,1fr)_160px_auto] sm:items-end"><Label htmlFor={`missing-mt-${slot.key}`}>{slot.label}{slot.gradeId ? " · nota registada" : " · inserir nota"}</Label><Input id={`missing-mt-${slot.key}`} type="number" inputMode="decimal" min="0" max={turma.gradeScale} step="0.01" value={value} disabled={disabledNpt || savingKey !== null} onChange={(event) => setDrafts((current) => ({ ...current, [slot.key]: event.target.value }))} placeholder="Nota" /><Button type="button" size="sm" disabled={disabledNpt || savingKey !== null || !value.trim() || value === (slot.value == null ? "" : String(slot.value))} onClick={() => void saveDirectGrade(student, subject, slot)}>{savingKey === slot.key ? <LoaderCircle className="size-4 animate-spin" /> : <Save />}Guardar</Button>{disabledNpt && <p className="text-xs text-muted-foreground sm:col-span-3">NPT3 não se aplica a esta disciplina com exame da 12.ª classe.</p>}</div>;
                  })}
                </section>;
              })}
            </div>
          </details>;
        })}
      </div>
    </DialogContent>
  </Dialog>;
}
