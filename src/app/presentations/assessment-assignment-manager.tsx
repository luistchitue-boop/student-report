"use client";

import { useEffect, useState } from "react";
import { ClipboardCheck, LoaderCircle, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Assessment = { id: string; title: string; subject: string; level: string; questions: Array<{ points: number }> };
type Turma = { id: string; name: string; subjects: string[] };
type AssignmentStudent = { id: string; name: string; active: boolean; rosterOrder: number | null };
type StudentGrade = { id: string; studentId: string; score: number | null; feedback: string; student: AssignmentStudent };
type AssessmentAssignment = {
  id: string;
  assessmentId: string;
  turmaId: string;
  maxScore: number;
  dueAt: string | null;
  assessment: { id: string; title: string; subject: string; level: string; questions: unknown };
  turma: { id: string; name: string };
  grades: StudentGrade[];
};
type GradeDraft = Record<string, { score: string; feedback: string }>;
type Props = { assessments: Assessment[]; turmas: Turma[] };

const inputClass = "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function buildGradeDraft(assignment: AssessmentAssignment): GradeDraft {
  return Object.fromEntries(assignment.grades.map((grade) => [grade.studentId, {
    score: grade.score === null ? "" : String(grade.score),
    feedback: grade.feedback,
  }]));
}

function dateLabel(date: string | null) {
  if (!date) return "Sem prazo";
  return new Date(date).toLocaleDateString("pt-AO", { timeZone: "UTC" });
}

export function AssessmentAssignmentManager({ assessments, turmas }: Props) {
  const [assignments, setAssignments] = useState<AssessmentAssignment[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [gradeDraft, setGradeDraft] = useState<GradeDraft>({});
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingGrades, setSavingGrades] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const [turmaId, setTurmaId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const selectedAssignment = assignments.find((assignment) => assignment.id === selectedId) ?? null;
  const selectedAssessment = assessments.find((assessment) => assessment.id === assessmentId) ?? null;
  const maxScore = selectedAssessment?.questions.reduce((total, question) => total + (Number(question.points) || 0), 0) ?? 0;
  const gradedCount = selectedAssignment?.grades.filter((grade) => grade.score !== null).length ?? 0;

  async function loadAssignments() {
    setLoading(true);
    try {
      const response = await fetch("/api/assessment-assignments", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar os trabalhos.");
      const loaded = (result.assignments ?? []) as AssessmentAssignment[];
      setAssignments(loaded);
      if (loaded.length) {
        setSelectedId(loaded[0].id);
        setGradeDraft(buildGradeDraft(loaded[0]));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar os trabalhos.");
    } finally { setLoading(false); }
  }

  useEffect(() => { Promise.resolve().then(() => loadAssignments()); }, []);

  async function createAssignment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    try {
      const response = await fetch("/api/assessment-assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assessmentId, turmaId, dueAt: dueAt || null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível atribuir a avaliação.");
      const created = result.assignment as AssessmentAssignment;
      setAssignments((current) => [created, ...current]);
      setSelectedId(created.id);
      setGradeDraft(buildGradeDraft(created));
      setDueAt("");
      toast.success("Avaliação atribuída à turma.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atribuir a avaliação.");
    } finally { setCreating(false); }
  }

  function selectAssignment(assignment: AssessmentAssignment) {
    setSelectedId(assignment.id);
    setGradeDraft(buildGradeDraft(assignment));
  }

  function updateGrade(studentId: string, patch: Partial<GradeDraft[string]>) {
    setGradeDraft((current) => ({
      ...current,
      [studentId]: { ...current[studentId], ...patch },
    }));
  }

  async function saveGrades(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAssignment) return;
    setSavingGrades(true);
    try {
      const grades = selectedAssignment.grades.map((grade) => ({
        studentId: grade.studentId,
        score: gradeDraft[grade.studentId]?.score === "" ? null : Number(gradeDraft[grade.studentId]?.score),
        feedback: gradeDraft[grade.studentId]?.feedback ?? "",
      }));
      const response = await fetch("/api/assessment-assignments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId: selectedAssignment.id, grades }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível guardar as notas.");
      setAssignments((current) => current.map((assignment) => assignment.id !== selectedAssignment.id ? assignment : {
        ...assignment,
        grades: assignment.grades.map((grade) => ({
          ...grade,
          score: gradeDraft[grade.studentId]?.score === "" ? null : Number(gradeDraft[grade.studentId]?.score),
          feedback: gradeDraft[grade.studentId]?.feedback ?? "",
        })),
      }));
      toast.success(`${result.gradedCount} nota(s) guardada(s).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar as notas.");
    } finally { setSavingGrades(false); }
  }

  async function deleteAssignment(assignment: AssessmentAssignment) {
    if (!window.confirm(`Remover “${assignment.assessment.title}” da turma ${assignment.turma.name}? As notas associadas também serão eliminadas.`)) return;
    setDeletingId(assignment.id);
    try {
      const response = await fetch("/api/assessment-assignments", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId: assignment.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível remover o trabalho.");
      const nextAssignments = assignments.filter((item) => item.id !== assignment.id);
      setAssignments(nextAssignments);
      if (selectedId === assignment.id) {
        setSelectedId(nextAssignments[0]?.id ?? "");
        setGradeDraft(nextAssignments[0] ? buildGradeDraft(nextAssignments[0]) : {});
      }
      toast.success("Trabalho removido.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível remover o trabalho.");
    } finally { setDeletingId(""); }
  }

  return <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(280px,.8fr)_minmax(0,1.2fr)]">
    <div className="grid min-w-0 gap-5">
      <Card className="shadow-sm"><CardHeader><CardTitle>Atribuir avaliação</CardTitle><CardDescription>Escolha uma avaliação guardada e uma turma. Os alunos ativos dessa turma serão adicionados à pauta de notas.</CardDescription></CardHeader><CardContent>
        <form className="grid gap-4" onSubmit={createAssignment}>
          <label className="grid gap-2"><span className="text-sm font-medium">Avaliação *</span><select className={inputClass} required value={assessmentId} onChange={(event) => setAssessmentId(event.target.value)}><option value="">Selecione uma avaliação</option>{assessments.map((assessment) => <option key={assessment.id} value={assessment.id}>{assessment.title} · {assessment.subject}</option>)}</select></label>
          <label className="grid gap-2"><span className="text-sm font-medium">Turma *</span><select className={inputClass} required value={turmaId} onChange={(event) => setTurmaId(event.target.value)}><option value="">Selecione uma turma</option>{turmas.map((turma) => <option key={turma.id} value={turma.id}>{turma.name}</option>)}</select></label>
          <label className="grid gap-2"><span className="text-sm font-medium">Data de entrega</span><input className={inputClass} type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
          {selectedAssessment && <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">Cotação total: <span className="font-semibold text-foreground">{maxScore} valores</span></p>}
          <Button type="submit" disabled={creating || loading || !assessments.length || !turmas.length}>{creating ? <LoaderCircle className="animate-spin" /> : <Plus />} {creating ? "A atribuir…" : "Atribuir à turma"}</Button>
          {!assessments.length && <p className="text-xs text-muted-foreground">Crie primeiro uma avaliação no separador Avaliações.</p>}
        </form>
      </CardContent></Card>

      <Card className="shadow-sm"><CardHeader><CardTitle>Trabalhos atribuídos</CardTitle><CardDescription>Selecione um trabalho para consultar e gerir as notas.</CardDescription></CardHeader><CardContent className="grid gap-2">
        {loading ? <p className="py-4 text-sm text-muted-foreground">A carregar trabalhos…</p> : assignments.length ? assignments.map((assignment) => {
          const totalStudents = assignment.grades.length;
          const graded = assignment.grades.filter((grade) => grade.score !== null).length;
          return <div key={assignment.id} className={`grid gap-2 rounded-xl border p-3 ${assignment.id === selectedId ? "border-primary/50 bg-primary/5" : "bg-card"}`}>
            <button type="button" className="grid gap-1 text-left" onClick={() => selectAssignment(assignment)}><span className="font-semibold">{assignment.assessment.title}</span><span className="text-xs text-muted-foreground">{assignment.turma.name} · {assignment.assessment.subject}</span><span className="text-xs text-muted-foreground">Entrega: {dateLabel(assignment.dueAt)} · Notas: {graded}/{totalStudents}</span></button>
            <div className="flex items-center justify-between gap-2"><Badge variant={graded === totalStudents ? "secondary" : "outline"}>{graded === totalStudents ? "Concluído" : "Por corrigir"}</Badge><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remover trabalho ${assignment.assessment.title}`} disabled={deletingId === assignment.id} onClick={() => void deleteAssignment(assignment)}>{deletingId === assignment.id ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}</Button></div>
          </div>;
        }) : <div className="grid min-h-32 place-content-center justify-items-center gap-2 rounded-xl border border-dashed p-5 text-center"><ClipboardCheck className="size-6 text-muted-foreground" /><p className="text-sm font-medium">Ainda não há trabalhos atribuídos.</p><p className="text-xs text-muted-foreground">Atribua uma avaliação a uma turma para começar.</p></div>}
      </CardContent></Card>
    </div>

    <Card className="min-w-0 shadow-sm"><CardHeader><CardTitle>{selectedAssignment ? `Notas · ${selectedAssignment.assessment.title}` : "Notas dos alunos"}</CardTitle><CardDescription>{selectedAssignment ? `${selectedAssignment.turma.name} · ${gradedCount}/${selectedAssignment.grades.length} alunos avaliados · máximo ${selectedAssignment.maxScore} valores` : "Selecione ou atribua um trabalho para gerir as notas dos alunos."}</CardDescription></CardHeader><CardContent>
      {!selectedAssignment ? <div className="grid min-h-48 place-content-center justify-items-center gap-2 rounded-xl border border-dashed p-6 text-center"><ClipboardCheck className="size-7 text-muted-foreground" /><p className="text-sm text-muted-foreground">As notas e observações dos alunos aparecerão aqui.</p></div> : <form className="grid gap-4" onSubmit={saveGrades}>
        {selectedAssignment.grades.length ? <div className="grid gap-3">{selectedAssignment.grades.map((grade, index) => <article key={grade.id} className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_8rem] sm:items-start sm:p-4">
          <div className="grid min-w-0 gap-1"><p className="truncate font-medium">{index + 1}. {grade.student.name}</p><label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Observação ao aluno (opcional)</span><input className={inputClass} maxLength={5000} placeholder="Comentário ou feedback" value={gradeDraft[grade.studentId]?.feedback ?? ""} onChange={(event) => updateGrade(grade.studentId, { feedback: event.target.value })} /></label></div>
          <label className="grid gap-1.5"><span className="text-xs text-muted-foreground">Nota / {selectedAssignment.maxScore}</span><input className={inputClass} type="number" min={0} max={selectedAssignment.maxScore} step="0.1" placeholder="Pendente" value={gradeDraft[grade.studentId]?.score ?? ""} onChange={(event) => updateGrade(grade.studentId, { score: event.target.value })} /></label>
        </article>)}</div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Esta turma não tinha alunos ativos quando a avaliação foi atribuída.</p>}
        {selectedAssignment.grades.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><p className="text-xs text-muted-foreground">As notas ficam associadas a esta avaliação e não alteram as classificações trimestrais.</p><Button type="submit" disabled={savingGrades}>{savingGrades ? <LoaderCircle className="animate-spin" /> : <Save />} {savingGrades ? "A guardar…" : "Guardar notas"}</Button></div>}
      </form>}
    </CardContent></Card>
  </div>;
}
