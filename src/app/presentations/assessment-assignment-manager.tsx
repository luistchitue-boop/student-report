"use client";

import { useEffect, useState } from "react";
import { ArrowRight, ClipboardCheck, LoaderCircle, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

type AssessmentQuestion = { prompt: string; type: "OPEN" | "CHOICE"; points: number; options: string[] };
type Assessment = { id: string; title: string; subject: string; level: string; questions: AssessmentQuestion[] };
type Turma = { id: string; name: string; subjects: string[] };
type AssignmentStudent = { id: string; name: string; avatarUrl: string | null; active: boolean; rosterOrder: number | null };
type StudentGrade = { id: string; studentId: string; score: number | null; feedback: string; answers: string[]; questionScores: Array<number | null>; submittedAt: string | null; student: AssignmentStudent };
type AssessmentAssignment = {
  id: string;
  assessmentId: string;
  turmaId: string;
  maxScore: number;
  dueAt: string | null;
  assessment: { id: string; title: string; subject: string; level: string; questions: AssessmentQuestion[] };
  turma: { id: string; name: string };
  grades: StudentGrade[];
};
type StudentDraft = { answers: string[]; questionScores: string[]; feedback: string };
type Props = { assessments: Assessment[]; turmas: Turma[] };

const inputClass = "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function emptyStudentDraft(questionCount: number): StudentDraft {
  return { answers: Array.from({ length: questionCount }, () => ""), questionScores: Array.from({ length: questionCount }, () => ""), feedback: "" };
}

function buildGradeDraft(assignment: AssessmentAssignment): Record<string, StudentDraft> {
  return Object.fromEntries(assignment.grades.map((grade) => {
    const defaults = emptyStudentDraft(assignment.assessment.questions.length);
    return [grade.studentId, {
      answers: assignment.assessment.questions.map((_, index) => grade.answers?.[index] ?? defaults.answers[index]),
      questionScores: assignment.assessment.questions.map((_, index) => {
        const score = grade.questionScores?.[index];
        return score === null || score === undefined ? "" : String(score);
      }),
      feedback: grade.feedback ?? "",
    }];
  }));
}

function dateLabel(date: string | null) {
  if (!date) return "Sem prazo";
  return new Date(date).toLocaleDateString("pt-AO", { timeZone: "UTC" });
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

export function AssessmentAssignmentManager({ assessments, turmas }: Props) {
  const [assignments, setAssignments] = useState<AssessmentAssignment[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [gradeDraft, setGradeDraft] = useState<Record<string, StudentDraft>>({});
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingGrades, setSavingGrades] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const [turmaId, setTurmaId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const selectedAssignment = assignments.find((assignment) => assignment.id === selectedId) ?? null;
  const selectedAssessment = assessments.find((assessment) => assessment.id === assessmentId) ?? null;
  const selectedStudent = selectedAssignment?.grades.find((grade) => grade.studentId === selectedStudentId) ?? null;
  const currentStudentIndex = selectedAssignment?.grades.findIndex((grade) => grade.studentId === selectedStudentId) ?? -1;
  const currentDraft = selectedStudent ? gradeDraft[selectedStudent.studentId] ?? emptyStudentDraft(selectedAssignment?.assessment.questions.length ?? 0) : null;
  const maxScore = selectedAssessment?.questions.reduce((total, question) => total + (Number(question.points) || 0), 0) ?? 0;
  const gradedCount = selectedAssignment?.grades.filter((grade) => grade.score !== null).length ?? 0;
  const currentScore = currentDraft?.questionScores.reduce((total, value) => total + (value === "" ? 0 : Number(value) || 0), 0) ?? 0;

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
      setGradeDraft((current) => ({ ...current, ...buildGradeDraft(created) }));
      setDueAt("");
      toast.success("Avaliação atribuída à turma.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atribuir a avaliação.");
    } finally { setCreating(false); }
  }

  function selectAssignment(assignment: AssessmentAssignment) {
    setSelectedId(assignment.id);
    setSelectedStudentId("");
    setGradeDraft((current) => ({ ...current, ...buildGradeDraft(assignment) }));
  }

  function updateCurrentStudent(patch: Partial<StudentDraft>) {
    if (!selectedStudent) return;
    setGradeDraft((current) => ({
      ...current,
      [selectedStudent.studentId]: {
        ...(current[selectedStudent.studentId] ?? emptyStudentDraft(selectedAssignment?.assessment.questions.length ?? 0)),
        ...patch,
      },
    }));
  }

  async function saveCurrentGrade() {
    if (!selectedAssignment || !selectedStudent || !currentDraft) return false;
    setSavingGrades(true);
    try {
      const response = await fetch("/api/assessment-assignments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId: selectedAssignment.id, grades: [{
          studentId: selectedStudent.studentId,
          answers: currentDraft.answers,
          questionScores: currentDraft.questionScores.map((score) => score === "" ? null : Number(score)),
          feedback: currentDraft.feedback,
        }] }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível guardar a classificação.");
      const questionScores = currentDraft.questionScores.map((score) => score === "" ? null : Number(score));
      const score = questionScores.some((value) => value !== null) ? questionScores.reduce<number>((total, value) => total + (value ?? 0), 0) : null;
      setAssignments((current) => current.map((assignment) => assignment.id !== selectedAssignment.id ? assignment : {
        ...assignment,
        grades: assignment.grades.map((grade) => grade.studentId !== selectedStudent.studentId ? grade : {
          ...grade,
          answers: currentDraft.answers,
          questionScores,
          score,
          feedback: currentDraft.feedback,
        }),
      }));
      toast.success(`Classificação de ${selectedStudent.student.name} guardada.`);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível guardar a classificação.");
      return false;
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
        setSelectedStudentId("");
        setGradeDraft(nextAssignments[0] ? buildGradeDraft(nextAssignments[0]) : {});
      }
      toast.success("Trabalho removido.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível remover o trabalho.");
    } finally { setDeletingId(""); }
  }

  async function moveToNextStudent() {
    if (!selectedAssignment || currentStudentIndex < 0 || currentStudentIndex >= selectedAssignment.grades.length - 1) return;
    if (!await saveCurrentGrade()) return;
    setSelectedStudentId(selectedAssignment.grades[currentStudentIndex + 1].studentId);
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

      <Card className="shadow-sm"><CardHeader><CardTitle>Trabalhos atribuídos</CardTitle><CardDescription>Selecione um trabalho para consultar os alunos e gerir as classificações.</CardDescription></CardHeader><CardContent className="grid gap-2">
        {loading ? <p className="py-4 text-sm text-muted-foreground">A carregar trabalhos…</p> : assignments.length ? assignments.map((assignment) => {
          const totalStudents = assignment.grades.length;
          const graded = assignment.grades.filter((grade) => grade.score !== null).length;
          return <div key={assignment.id} className={`grid gap-2 rounded-xl border p-3 ${assignment.id === selectedId ? "border-primary/50 bg-primary/5" : "bg-card"}`}>
            <button type="button" className="grid gap-1 text-left" onClick={() => selectAssignment(assignment)}><span className="font-semibold">{assignment.assessment.title}</span><span className="text-xs text-muted-foreground">{assignment.turma.name} · {assignment.assessment.subject}</span><span className="text-xs text-muted-foreground">Entrega: {dateLabel(assignment.dueAt)} · Classificados: {graded}/{totalStudents}</span></button>
            <div className="flex items-center justify-between gap-2"><Badge variant={graded === totalStudents ? "secondary" : "outline"}>{graded === totalStudents ? "Concluído" : "Por corrigir"}</Badge><Button type="button" size="icon-sm" variant="ghost" aria-label={`Remover trabalho ${assignment.assessment.title}`} disabled={deletingId === assignment.id} onClick={() => void deleteAssignment(assignment)}>{deletingId === assignment.id ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}</Button></div>
          </div>;
        }) : <div className="grid min-h-32 place-content-center justify-items-center gap-2 rounded-xl border border-dashed p-5 text-center"><ClipboardCheck className="size-6 text-muted-foreground" /><p className="text-sm font-medium">Ainda não há trabalhos atribuídos.</p><p className="text-xs text-muted-foreground">Atribua uma avaliação a uma turma para começar.</p></div>}
      </CardContent></Card>
    </div>

    <Card className="min-w-0 shadow-sm"><CardHeader><CardTitle>{selectedAssignment ? `Alunos · ${selectedAssignment.assessment.title}` : "Alunos a classificar"}</CardTitle><CardDescription>{selectedAssignment ? `${selectedAssignment.turma.name} · ${gradedCount}/${selectedAssignment.grades.length} alunos classificados · entrega ${dateLabel(selectedAssignment.dueAt)}` : "Selecione ou atribua um trabalho para ver os alunos e registar classificações."}</CardDescription></CardHeader><CardContent>
      {!selectedAssignment ? <div className="grid min-h-48 place-content-center justify-items-center gap-2 rounded-xl border border-dashed p-6 text-center"><ClipboardCheck className="size-7 text-muted-foreground" /><p className="text-sm text-muted-foreground">Os alunos e as suas classificações aparecerão aqui.</p></div> : selectedAssignment.grades.length ? <ul className="grid gap-2" aria-label="Alunos atribuídos">
        {selectedAssignment.grades.map((grade) => <li key={grade.id} className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border bg-card p-3 sm:flex-nowrap">
          <Avatar className="size-11"><AvatarImage src={grade.student.avatarUrl ?? undefined} alt={grade.student.name} /><AvatarFallback className="bg-primary/10 font-semibold text-primary">{initials(grade.student.name)}</AvatarFallback></Avatar>
          <div className="min-w-0 flex-1"><p className="truncate font-medium">{grade.student.name}</p><p className="text-xs text-muted-foreground">{grade.submittedAt ? "Avaliação entregue" : "A aguardar entrega"}{grade.score !== null ? ` · ${grade.score} / ${selectedAssignment.maxScore} valores` : " · Por classificar"}</p></div>
          <Button type="button" size="sm" variant={grade.score === null ? "default" : "outline"} className="w-full sm:w-auto" onClick={() => setSelectedStudentId(grade.studentId)}>Classificar</Button>
        </li>)}
      </ul> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Esta turma não tinha alunos ativos quando a avaliação foi atribuída.</p>}
    </CardContent></Card>

    <Dialog open={Boolean(selectedStudent)} onOpenChange={(open) => { if (!open && !savingGrades) setSelectedStudentId(""); }}>
      <DialogContent className="max-h-[min(90dvh,56rem)] max-w-3xl overflow-y-auto">
        <DialogCloseButton aria-label="Fechar" />
        {selectedAssignment && selectedStudent && currentDraft && <>
          <DialogHeader className="pr-8">
            <div className="flex items-center gap-3">
              <Avatar className="size-12"><AvatarImage src={selectedStudent.student.avatarUrl ?? undefined} alt={selectedStudent.student.name} /><AvatarFallback className="bg-primary/10 font-semibold text-primary">{initials(selectedStudent.student.name)}</AvatarFallback></Avatar>
              <div className="min-w-0"><DialogTitle className="truncate">{selectedStudent.student.name}</DialogTitle><DialogDescription>{selectedAssignment.assessment.title} · {selectedAssignment.turma.name}</DialogDescription></div>
            </div>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void saveCurrentGrade(); }}>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3"><span className="text-sm text-muted-foreground">Classificação</span><span className="font-semibold tabular-nums">{currentScore} / {selectedAssignment.maxScore} valores</span></div>
            {selectedAssignment.assessment.questions.map((question, index) => <section key={index} className="grid gap-3 rounded-xl border bg-card p-3 sm:p-4">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Pergunta {index + 1} · {question.type === "CHOICE" ? "Escolha múltipla" : "Resposta aberta"}</p><p className="mt-1 whitespace-pre-wrap text-sm font-medium">{question.prompt}</p>{question.type === "CHOICE" && <ul className="mt-2 grid gap-1 text-xs text-muted-foreground">{question.options.map((option, optionIndex) => <li key={optionIndex}>{String.fromCharCode(65 + optionIndex)}. {option}</li>)}</ul>}</div><Badge variant="outline" className="shrink-0">{question.points} val.</Badge></div>
              {question.type === "CHOICE" ? <fieldset className="grid gap-2"><legend className="text-sm font-medium">Resposta do aluno</legend>{question.options.map((option, optionIndex) => <label key={optionIndex} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm"><input className="mt-0.5 accent-primary" type="radio" name={`answer-${selectedAssignment.id}-${selectedStudent.studentId}-${index}`} value={option} checked={currentDraft.answers[index] === option} onChange={() => updateCurrentStudent({ answers: currentDraft.answers.map((answer, answerIndex) => answerIndex === index ? option : answer) })} /><span>{String.fromCharCode(65 + optionIndex)}. {option}</span></label>)}</fieldset> : <label className="grid gap-2"><span className="text-sm font-medium">Resposta do aluno</span><Textarea rows={3} maxLength={10000} placeholder="Registe ou cole aqui a resposta do aluno…" value={currentDraft.answers[index] ?? ""} onChange={(event) => updateCurrentStudent({ answers: currentDraft.answers.map((answer, answerIndex) => answerIndex === index ? event.target.value : answer) })} /></label>}
              <label className="grid max-w-48 gap-2"><span className="text-sm font-medium">Cotação atribuída (máx. {question.points})</span><input className={inputClass} type="number" min={0} max={question.points} step="0.1" placeholder="Sem classificação" value={currentDraft.questionScores[index] ?? ""} onChange={(event) => updateCurrentStudent({ questionScores: currentDraft.questionScores.map((score, scoreIndex) => scoreIndex === index ? event.target.value : score) })} /></label>
            </section>)}
            <label className="grid gap-2"><span className="text-sm font-medium">Feedback geral (opcional)</span><Textarea rows={3} maxLength={5000} placeholder="Observações para este aluno…" value={currentDraft.feedback} onChange={(event) => updateCurrentStudent({ feedback: event.target.value })} /></label>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <Button type="button" variant="outline" disabled className="gap-2" title="A correção assistida por IA estará disponível numa atualização futura."><Sparkles /> Corrigir com IA <span className="text-xs text-muted-foreground">Em breve</span></Button>
              <div className="flex flex-wrap justify-end gap-2"><Button type="submit" disabled={savingGrades}>{savingGrades ? <LoaderCircle className="animate-spin" /> : <Save />} {savingGrades ? "A guardar…" : "Guardar classificação"}</Button><Button type="button" variant="secondary" disabled={savingGrades || currentStudentIndex < 0 || currentStudentIndex >= selectedAssignment.grades.length - 1} onClick={() => void moveToNextStudent()}>Próximo aluno <ArrowRight /></Button></div>
            </div>
            <p className="text-xs text-muted-foreground">Aluno {currentStudentIndex + 1} de {selectedAssignment.grades.length}. A classificação é guardada nesta avaliação e não altera as notas trimestrais.</p>
          </form>
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}
