"use client";

import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, ClipboardCheck, ClipboardList, Eye, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Plan = {
  id: string;
  subject: string;
  turma: string;
  classe: number | null;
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
  createdAt: string;
  updatedAt: string;
};
type Teacher = { id: string; name: string; email: string; plans: Plan[] };
type PublishedAssessment = { subject: string; title: string; turma: string; correctedCount: number; studentCount: number; publishedAt: string };
type AssessmentTeacher = { id: string; name: string; email: string; subjectCount: number; publishedSubjectCount: number; assessments: PublishedAssessment[] };
type ExamType = "AC2" | "NPP" | "NPT";
type ExamSubject = { id: string; name: string; turmaId: string; turma: string; educationType: string | null; studentCount: number; recordedCounts: Record<string, number> };
type ExamTeacher = { id: string; name: string; email: string; subjects: ExamSubject[] };
type Props = { coordination: ReactNode; teachers: Teacher[]; assessmentTeachers: AssessmentTeacher[]; examTeachers: ExamTeacher[]; academicYear: string };
type PlanningFilter = "ALL" | "WITH_PLAN" | "WITHOUT_PLAN";
const TEACHERS_PER_PAGE = 10;

const analysisLabels: Record<string, string> = {
  RENDIMENTO_GERAL: "Nível de rendimento geral da turma",
  BAIXO_DESEMPENHO: "Alunos com baixo desempenho ou dificuldades de aprendizagem",
  NECESSIDADES_ESPECIAIS: "Alunos com necessidade educativa especial",
};

function formatDate(value: string | null) {
  if (!value) return "Não definida";
  return new Intl.DateTimeFormat("pt-AO", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
}

function PlanSection({ title, summary, objective, methodology, homework }: { title: string; summary: string; objective: string; methodology: string; homework: string }) {
  return (
    <section className="grid gap-3 rounded-xl border p-4">
      <h3 className="font-semibold">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid content-start gap-1"><span className="text-xs font-medium text-muted-foreground">Sumário (tema e subtemas)</span><p className="whitespace-pre-wrap text-sm">{summary || "—"}</p></div>
        <div className="grid content-start gap-1"><span className="text-xs font-medium text-muted-foreground">Objectivo da aula</span><p className="whitespace-pre-wrap text-sm">{objective || "—"}</p></div>
        <div className="grid content-start gap-1"><span className="text-xs font-medium text-muted-foreground">Metodologia</span><p className="whitespace-pre-wrap text-sm">{methodology || "—"}</p></div>
        <div className="grid content-start gap-1"><span className="text-xs font-medium text-muted-foreground">Tarefa para casa</span><p className="whitespace-pre-wrap text-sm">{homework || "—"}</p></div>
      </div>
    </section>
  );
}

export function ControloTabs({ coordination, teachers, assessmentTeachers, examTeachers, academicYear }: Props) {
  const [activeTab, setActiveTab] = useState<"coordination" | "planning" | "assessments" | "exams">("coordination");
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [selectedAssessmentTeacher, setSelectedAssessmentTeacher] = useState<AssessmentTeacher | null>(null);
  const [planningFilter, setPlanningFilter] = useState<PlanningFilter>("ALL");
  const [teacherSearch, setTeacherSearch] = useState("");
  const [teacherPage, setTeacherPage] = useState(1);
  const [assessmentFilter, setAssessmentFilter] = useState<PlanningFilter>("ALL");
  const [assessmentSearch, setAssessmentSearch] = useState("");
  const [assessmentPage, setAssessmentPage] = useState(1);
  const [examType, setExamType] = useState<ExamType>("AC2");
  const [examTrimester, setExamTrimester] = useState<"I" | "II" | "III">("I");
  const [examSearch, setExamSearch] = useState("");
  const [selectedExamTeacher, setSelectedExamTeacher] = useState<ExamTeacher | null>(null);
  const registeredTeachers = teachers.filter((teacher) => teacher.plans.length > 0).length;
  const normalizedSearch = teacherSearch.trim().toLocaleLowerCase("pt-AO");
  const filteredTeachers = teachers.filter((teacher) => {
    const matchesStatus = planningFilter === "ALL" || (planningFilter === "WITH_PLAN" ? teacher.plans.length > 0 : teacher.plans.length === 0);
    const matchesSearch = !normalizedSearch || `${teacher.name} ${teacher.email}`.toLocaleLowerCase("pt-AO").includes(normalizedSearch);
    return matchesStatus && matchesSearch;
  });
  const totalTeacherPages = Math.max(1, Math.ceil(filteredTeachers.length / TEACHERS_PER_PAGE));
  const currentTeacherPage = Math.min(teacherPage, totalTeacherPages);
  const visibleTeachers = filteredTeachers.slice((currentTeacherPage - 1) * TEACHERS_PER_PAGE, currentTeacherPage * TEACHERS_PER_PAGE);
  const teachersWithAssessments = assessmentTeachers.filter((teacher) => teacher.publishedSubjectCount > 0).length;
  const normalizedAssessmentSearch = assessmentSearch.trim().toLocaleLowerCase("pt-AO");
  const filteredAssessmentTeachers = assessmentTeachers.filter((teacher) => {
    const hasPublished = teacher.publishedSubjectCount > 0;
    const matchesStatus = assessmentFilter === "ALL" || (assessmentFilter === "WITH_PLAN" ? hasPublished : !hasPublished);
    const matchesSearch = !normalizedAssessmentSearch || `${teacher.name} ${teacher.email}`.toLocaleLowerCase("pt-AO").includes(normalizedAssessmentSearch);
    return matchesStatus && matchesSearch;
  });
  const totalAssessmentPages = Math.max(1, Math.ceil(filteredAssessmentTeachers.length / TEACHERS_PER_PAGE));
  const currentAssessmentPage = Math.min(assessmentPage, totalAssessmentPages);
  const visibleAssessmentTeachers = filteredAssessmentTeachers.slice((currentAssessmentPage - 1) * TEACHERS_PER_PAGE, currentAssessmentPage * TEACHERS_PER_PAGE);
  const applicableExamTeachers = examTeachers.map((teacher) => ({
    ...teacher,
    subjects: teacher.subjects.filter((subject) => examType === "NPT" || (examType === "AC2" && subject.educationType === "ENSINO_GERAL") || (examType === "NPP" && subject.educationType === "ENSINO_TECNICO")),
  })).filter((teacher) => teacher.subjects.length > 0);
  const normalizedExamSearch = examSearch.trim().toLocaleLowerCase("pt-AO");
  const visibleExamTeachers = applicableExamTeachers.filter((teacher) => `${teacher.name} ${teacher.email}`.toLocaleLowerCase("pt-AO").includes(normalizedExamSearch));

  function getExamCount(subject: ExamSubject) {
    return subject.recordedCounts[`${examType}:${examTrimester}`] ?? 0;
  }

  function changePlanningFilter(filter: PlanningFilter) {
    setPlanningFilter(filter);
    setTeacherPage(1);
  }

  function changeAssessmentFilter(filter: PlanningFilter) {
    setAssessmentFilter(filter);
    setAssessmentPage(1);
  }

  return (
    <div className="grid gap-5">
      <div role="tablist" aria-label="Secções do controlo" className="flex w-fit max-w-full flex-wrap gap-2 rounded-2xl border bg-card p-3 shadow-sm">
        <button type="button" role="tab" aria-selected={activeTab === "coordination"} onClick={() => setActiveTab("coordination")} className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors ${activeTab === "coordination" ? "border-border bg-muted/70 text-foreground shadow-sm" : "border-border/70 bg-background text-foreground hover:bg-muted/40"}`}>
          <ClipboardCheck className="size-4" /> Coordenação
        </button>
        <button type="button" role="tab" aria-selected={activeTab === "planning"} onClick={() => setActiveTab("planning")} className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors ${activeTab === "planning" ? "border-border bg-muted/70 text-foreground shadow-sm" : "border-border/70 bg-background text-foreground hover:bg-muted/40"}`}>
          <CalendarDays className="size-4" /> Planificação
        </button>
        <button type="button" role="tab" aria-selected={activeTab === "assessments"} onClick={() => setActiveTab("assessments")} className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors ${activeTab === "assessments" ? "border-border bg-muted/70 text-foreground shadow-sm" : "border-border/70 bg-background text-foreground hover:bg-muted/40"}`}>
          <ClipboardList className="size-4" /> Avaliações
        </button>
        <button type="button" role="tab" aria-selected={activeTab === "exams"} onClick={() => setActiveTab("exams")} className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors ${activeTab === "exams" ? "border-border bg-muted/70 text-foreground shadow-sm" : "border-border/70 bg-background text-foreground hover:bg-muted/40"}`}>
          <ClipboardCheck className="size-4" /> Provas
        </button>
      </div>

      {activeTab === "coordination" ? <div role="tabpanel">{coordination}</div> : activeTab === "planning" ? (
        <div role="tabpanel" className="grid gap-4">
          <Card className="shadow-sm">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><CardTitle>Planificação quinzenal dos docentes</CardTitle><CardDescription className="mt-1">Consulte quem registou a planificação no ano lectivo {academicYear} e abra os registos para ver o conteúdo.</CardDescription></div>
                <Badge variant="secondary">{registeredTeachers} de {teachers.length} com registo</Badge>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="grid gap-1">
                  <span className="text-sm font-medium">Filtrar docentes</span>
                  <span className="text-xs text-muted-foreground">Escolha quem tem ou ainda não tem planificação registada.</span>
                </div>
                <div role="group" aria-label="Filtrar docentes por planificação quinzenal" className="flex w-fit max-w-full flex-wrap gap-2 rounded-2xl border bg-card p-3 shadow-sm">
                  {([
                    ["ALL", `Todos (${teachers.length})`],
                    ["WITH_PLAN", `Com planificação (${registeredTeachers})`],
                    ["WITHOUT_PLAN", `Sem planificação (${teachers.length - registeredTeachers})`],
                  ] as const).map(([filter, label]) => (
                    <button key={filter} type="button" aria-pressed={planningFilter === filter} onClick={() => changePlanningFilter(filter)} className={`inline-flex min-h-10 items-center rounded-xl border px-3.5 text-sm font-medium transition-colors ${planningFilter === filter ? "border-border bg-muted/70 text-foreground shadow-sm" : "border-border/70 bg-background text-foreground hover:bg-muted/40"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-2">
                <label htmlFor="controlo-teacher-search" className="text-sm font-medium">Pesquisar docente</label>
                <div className="relative">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="controlo-teacher-search"
                    type="search"
                    list="controlo-teacher-suggestions"
                    autoComplete="off"
                    value={teacherSearch}
                    onChange={(event) => { setTeacherSearch(event.target.value); setTeacherPage(1); }}
                    placeholder="Comece a escrever o nome ou e-mail..."
                    className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                  <datalist id="controlo-teacher-suggestions">
                    {teachers.map((teacher) => <option key={teacher.id} value={teacher.name} label={teacher.email} />)}
                  </datalist>
                </div>
                <p className="text-xs text-muted-foreground">As sugestões aparecem enquanto escreve; também pode pesquisar pelo e-mail.</p>
              </div>
              {visibleTeachers.length ? <div className="grid gap-2">{visibleTeachers.map((teacher) => {
                const hasPlans = teacher.plans.length > 0;
                return (
                  <button key={teacher.id} type="button" disabled={!hasPlans} onClick={() => setSelectedTeacher(teacher)} className="flex w-full flex-col gap-3 rounded-xl border bg-card p-4 text-left transition-colors enabled:hover:border-primary/40 enabled:hover:bg-muted/30 disabled:cursor-default sm:flex-row sm:items-center sm:justify-between">
                    <div className="grid min-w-0 gap-1">
                      <strong className="truncate text-sm font-semibold">{teacher.name}</strong>
                      <span className="truncate text-xs text-muted-foreground">{teacher.email}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={hasPlans ? "secondary" : "outline"}>{hasPlans ? `${teacher.plans.length} planificação(ões) registada(s)` : "Sem planificação registada"}</Badge>
                      {hasPlans && <span className="inline-flex items-center gap-2 text-sm font-medium text-primary"><Eye /> Ver planificação</span>}
                    </div>
                  </button>
                );
              })}</div> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{teachers.length ? "Não há docentes que correspondam a este filtro." : "Não existem docentes disponíveis para este âmbito de controlo."}</p>}
              {filteredTeachers.length > 0 && <nav aria-label="Paginação dos docentes" className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <span className="text-sm text-muted-foreground">A mostrar {(currentTeacherPage - 1) * TEACHERS_PER_PAGE + 1}–{Math.min(currentTeacherPage * TEACHERS_PER_PAGE, filteredTeachers.length)} de {filteredTeachers.length}</span>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Página anterior" onClick={() => setTeacherPage((page) => Math.max(1, page - 1))} disabled={currentTeacherPage === 1} className="inline-flex size-9 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40"><ArrowLeft className="size-4" /></button>
                  <span aria-live="polite" className="min-w-20 text-center text-sm font-medium">Página {currentTeacherPage} de {totalTeacherPages}</span>
                  <button type="button" aria-label="Próxima página" onClick={() => setTeacherPage((page) => Math.min(totalTeacherPages, page + 1))} disabled={currentTeacherPage === totalTeacherPages} className="inline-flex size-9 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40"><ArrowRight className="size-4" /></button>
                </div>
              </nav>}
            </CardContent>
          </Card>
        </div>
      ) : activeTab === "assessments" ? (
        <div role="tabpanel" className="grid gap-4">
          <Card className="shadow-sm">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><CardTitle>Avaliações publicadas pelos docentes</CardTitle><CardDescription className="mt-1">Acompanhe as disciplinas com avaliação atribuída às turmas e o progresso das correcções no ano lectivo {academicYear}.</CardDescription></div>
                <Badge variant="secondary">{teachersWithAssessments} de {assessmentTeachers.length} com avaliações</Badge>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="grid gap-1">
                  <span className="text-sm font-medium">Filtrar docentes</span>
                  <span className="text-xs text-muted-foreground">O indicador mostra disciplinas com avaliação publicada sobre disciplinas atribuídas.</span>
                </div>
                <div role="group" aria-label="Filtrar docentes por avaliação publicada" className="flex w-fit max-w-full flex-wrap gap-2 rounded-2xl border bg-card p-3 shadow-sm">
                  {([
                    ["ALL", `Todos (${assessmentTeachers.length})`],
                    ["WITH_PLAN", `Com avaliações (${teachersWithAssessments})`],
                    ["WITHOUT_PLAN", `Sem avaliações (${assessmentTeachers.length - teachersWithAssessments})`],
                  ] as const).map(([filter, label]) => (
                    <button key={filter} type="button" aria-pressed={assessmentFilter === filter} onClick={() => changeAssessmentFilter(filter)} className={`inline-flex min-h-10 items-center rounded-xl border px-3.5 text-sm font-medium transition-colors ${assessmentFilter === filter ? "border-border bg-muted/70 text-foreground shadow-sm" : "border-border/70 bg-background text-foreground hover:bg-muted/40"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-2">
                <label htmlFor="controlo-assessment-teacher-search" className="text-sm font-medium">Pesquisar docente</label>
                <div className="relative">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input id="controlo-assessment-teacher-search" type="search" list="controlo-assessment-teacher-suggestions" autoComplete="off" value={assessmentSearch} onChange={(event) => { setAssessmentSearch(event.target.value); setAssessmentPage(1); }} placeholder="Nome ou e-mail do docente..." className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
                  <datalist id="controlo-assessment-teacher-suggestions">{assessmentTeachers.map((teacher) => <option key={teacher.id} value={teacher.name} label={teacher.email} />)}</datalist>
                </div>
              </div>
              {visibleAssessmentTeachers.length ? <div className="grid gap-2">{visibleAssessmentTeachers.map((teacher) => {
                const hasAssessments = teacher.publishedSubjectCount > 0;
                return (
                  <button key={teacher.id} type="button" onClick={() => setSelectedAssessmentTeacher(teacher)} className="flex w-full flex-col gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between">
                    <div className="grid min-w-0 gap-1"><strong className="truncate text-sm font-semibold">{teacher.name}</strong><span className="truncate text-xs text-muted-foreground">{teacher.email}</span></div>
                    <div className="flex flex-wrap items-center gap-2"><Badge variant={hasAssessments ? "secondary" : "outline"}>{teacher.publishedSubjectCount}/{teacher.subjectCount} disciplinas com avaliação</Badge><span className="inline-flex items-center gap-2 text-sm font-medium text-primary"><Eye /> Ver detalhes</span></div>
                  </button>
                );
              })}</div> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{assessmentTeachers.length ? "Não há docentes que correspondam a este filtro." : "Não existem docentes com disciplinas atribuídas neste âmbito de controlo."}</p>}
              {filteredAssessmentTeachers.length > 0 && <nav aria-label="Paginação dos docentes de avaliações" className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <span className="text-sm text-muted-foreground">A mostrar {(currentAssessmentPage - 1) * TEACHERS_PER_PAGE + 1}–{Math.min(currentAssessmentPage * TEACHERS_PER_PAGE, filteredAssessmentTeachers.length)} de {filteredAssessmentTeachers.length}</span>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Página anterior de avaliações" onClick={() => setAssessmentPage((page) => Math.max(1, page - 1))} disabled={currentAssessmentPage === 1} className="inline-flex size-9 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40"><ArrowLeft className="size-4" /></button>
                  <span aria-live="polite" className="min-w-20 text-center text-sm font-medium">Página {currentAssessmentPage} de {totalAssessmentPages}</span>
                  <button type="button" aria-label="Próxima página de avaliações" onClick={() => setAssessmentPage((page) => Math.min(totalAssessmentPages, page + 1))} disabled={currentAssessmentPage === totalAssessmentPages} className="inline-flex size-9 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40"><ArrowRight className="size-4" /></button>
                </div>
              </nav>}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div role="tabpanel" className="grid gap-4">
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle>Registo de notas das provas</CardTitle>
              <CardDescription>Seleccione o tipo de prova e o trimestre para verificar em que disciplinas os docentes já registaram notas no ano lectivo {academicYear}.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-2 text-sm font-medium" htmlFor="controlo-exam-type">Tipo de prova
                  <select id="controlo-exam-type" value={examType} onChange={(event) => setExamType(event.target.value as ExamType)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
                    <option value="AC2">AC2 · Ensino Geral</option>
                    <option value="NPP">NPP · Ensino Técnico</option>
                    <option value="NPT">NPT · Todos os ensinos</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-medium" htmlFor="controlo-exam-trimester">Trimestre
                  <select id="controlo-exam-trimester" value={examTrimester} onChange={(event) => setExamTrimester(event.target.value as "I" | "II" | "III")} className="h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
                    <option value="I">I Trimestre</option>
                    <option value="II">II Trimestre</option>
                    <option value="III">III Trimestre</option>
                  </select>
                </label>
              </div>
              <div className="grid gap-2">
                <label htmlFor="controlo-exam-teacher-search" className="text-sm font-medium">Pesquisar docente</label>
                <div className="relative">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input id="controlo-exam-teacher-search" type="search" list="controlo-exam-teacher-suggestions" autoComplete="off" value={examSearch} onChange={(event) => setExamSearch(event.target.value)} placeholder="Nome ou e-mail do docente..." className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
                  <datalist id="controlo-exam-teacher-suggestions">{applicableExamTeachers.map((teacher) => <option key={teacher.id} value={teacher.name} label={teacher.email} />)}</datalist>
                </div>
              </div>
              {visibleExamTeachers.length ? <div className="grid gap-2">{visibleExamTeachers.map((teacher) => {
                const recordedCount = teacher.subjects.filter((subject) => getExamCount(subject) > 0).length;
                return (
                  <button key={teacher.id} type="button" onClick={() => setSelectedExamTeacher(teacher)} className="flex w-full flex-col gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between">
                    <div className="grid min-w-0 gap-1"><strong className="truncate text-sm font-semibold">{teacher.name}</strong><span className="truncate text-xs text-muted-foreground">{teacher.email}</span></div>
                    <div className="flex flex-wrap items-center gap-2"><Badge variant={recordedCount ? "secondary" : "outline"}>{recordedCount}/{teacher.subjects.length} disciplinas com notas registadas</Badge><span className="inline-flex items-center gap-2 text-sm font-medium text-primary"><Eye /> Ver disciplinas</span></div>
                  </button>
                );
              })}</div> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Não existem docentes com disciplinas atribuídas para este tipo de prova neste âmbito.</p>}
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog open={Boolean(selectedTeacher)} onOpenChange={(open) => { if (!open) setSelectedTeacher(null); }}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] gap-4 overflow-y-auto p-4 sm:max-w-3xl sm:p-6">
          <DialogCloseButton aria-label="Fechar" />
          <DialogHeader className="pr-8">
            <DialogTitle>Planificação quinzenal</DialogTitle>
            <DialogDescription>{selectedTeacher ? `${selectedTeacher.name} · ${selectedTeacher.email}` : "Detalhes da planificação"}</DialogDescription>
          </DialogHeader>
          {selectedTeacher && <div className="grid gap-5">
            {selectedTeacher.plans.map((plan) => (
              <article key={plan.id} className="grid gap-4 rounded-2xl border bg-muted/20 p-4 sm:p-5">
                <header className="grid gap-2 border-b pb-3 sm:flex sm:items-start sm:justify-between">
                  <div><h2 className="font-semibold">{plan.subject}</h2><p className="text-sm text-muted-foreground">{plan.turma}{plan.classe ? ` · ${plan.classe}.ª classe` : ""}</p></div>
                  <div className="grid gap-1 text-xs text-muted-foreground sm:text-right"><span>Próxima planificação: {formatDate(plan.nextPlanningDate)}</span><span>Actualizada: {formatDate(plan.updatedAt)}</span></div>
                </header>
                <section className="grid gap-2"><h3 className="text-sm font-semibold">Aspectos analisados</h3>{plan.analysisItems.length ? <ul className="grid gap-1 pl-5 text-sm text-muted-foreground">{plan.analysisItems.map((item) => <li key={item} className="list-disc">{analysisLabels[item] ?? item}</li>)}</ul> : <p className="text-sm text-muted-foreground">Nenhum aspecto assinalado.</p>}</section>
                <PlanSection title="1.ª Semana" summary={plan.week1Summary} objective={plan.week1Objective} methodology={plan.week1Methodology} homework={plan.week1Homework} />
                <PlanSection title="2.ª Semana" summary={plan.week2Summary} objective={plan.week2Objective} methodology={plan.week2Methodology} homework={plan.week2Homework} />
                <p className="text-right text-xs text-muted-foreground">Registada em {formatDate(plan.createdAt)}</p>
              </article>
            ))}
          </div>}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selectedAssessmentTeacher)} onOpenChange={(open) => { if (!open) setSelectedAssessmentTeacher(null); }}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] gap-4 overflow-y-auto p-4 sm:max-w-3xl sm:p-6">
          <DialogCloseButton aria-label="Fechar" />
          <DialogHeader className="pr-8">
            <DialogTitle>Avaliações publicadas</DialogTitle>
            <DialogDescription>{selectedAssessmentTeacher ? `${selectedAssessmentTeacher.name} · ${selectedAssessmentTeacher.publishedSubjectCount}/${selectedAssessmentTeacher.subjectCount} disciplinas com avaliação publicada` : "Detalhes das avaliações"}</DialogDescription>
          </DialogHeader>
          {selectedAssessmentTeacher && (selectedAssessmentTeacher.assessments.length ? <div className="grid gap-3">
            {selectedAssessmentTeacher.assessments.map((assessment, index) => (
              <article key={`${assessment.subject}-${assessment.turma}-${assessment.title}-${index}`} className="grid gap-3 rounded-xl border bg-muted/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid gap-1"><h2 className="font-semibold">{assessment.subject}</h2><p className="text-sm text-muted-foreground">{assessment.title} · {assessment.turma}</p></div>
                  <Badge variant="outline">Publicada em {formatDate(assessment.publishedAt)}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-3 py-2"><ClipboardCheck className="size-4 text-primary" /><span className="text-sm">Correcções concluídas</span><strong className="ml-auto tabular-nums">{assessment.correctedCount}/{assessment.studentCount}</strong></div>
              </article>
            ))}
          </div> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Este docente ainda não publicou avaliações para as disciplinas atribuídas.</p>)}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selectedExamTeacher)} onOpenChange={(open) => { if (!open) setSelectedExamTeacher(null); }}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] gap-4 overflow-y-auto p-4 sm:max-w-2xl sm:p-6">
          <DialogCloseButton aria-label="Fechar" />
          <DialogHeader className="pr-8">
            <DialogTitle>Registo das notas de prova</DialogTitle>
            <DialogDescription>{selectedExamTeacher ? `${selectedExamTeacher.name} · ${examType} · ${examTrimester} Trimestre` : "Detalhes das notas"}</DialogDescription>
          </DialogHeader>
          {selectedExamTeacher && <div className="grid gap-2">
            {selectedExamTeacher.subjects.map((subject) => {
              const count = getExamCount(subject);
              const recorded = count > 0;
              return <article key={subject.id} className="flex flex-col gap-2 rounded-xl border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="grid gap-1"><strong className="text-sm">{subject.name}</strong><span className="text-xs text-muted-foreground">{subject.turma}</span></div>
                <div className="flex flex-wrap items-center gap-2"><Badge variant={recorded ? "secondary" : "outline"}>{recorded ? "Notas registadas" : "Sem notas registadas"}</Badge><span className="text-sm tabular-nums text-muted-foreground">{count}/{subject.studentCount} alunos</span></div>
              </article>;
            })}
          </div>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
