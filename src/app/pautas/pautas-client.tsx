"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpenCheck, FileSpreadsheet, FileText, RefreshCw, Save, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { councilPeriodTrimester } from "@/lib/council-period";
import { formatCouncilGrade } from "@/lib/council-grade-format";
import { monthlyGradeCssColor } from "@/lib/monthly-grade-color";
import type { ClassePauta, ComponenteCurricular, FaseAvaliacao, TipoExame } from "@/lib/pauta-calculator";

type TurmaOption = { id: string; name: string; educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null; isInternship: boolean; gradeScale: number };
type SubjectConfig = { id?: string; disciplina: string; componente: ComponenteCurricular; isNuclear: boolean; temExameFinal: boolean; tipoExame: TipoExame; pesoExameEscrito: number; pesoExamePratico: number; limiteFaltas: number | null };
type PautaSubject = SubjectConfig & { mac1: number | null; npp: number | null; ac1?: number | null; ac2?: number | null; npt1: number | null; mac2: number | null; npt2: number | null; mac3: number | null; npt3: number | null; mt1: number | null; mt2: number | null; mt3: number | null; mfd: number | null; admitidoExame: boolean; examePendente: boolean };
type PautaStudent = { id: string; name: string; active: boolean; avatarUrl?: string | null; subjects: PautaSubject[]; negativeCount: number; situation: string; cfc: number | null };
type PautaData = { matrix: { curso: string; classe: ClassePauta; disciplinas: SubjectConfig[]; pesoCurricular: number; pesoEstagio: number; pesoPAP: number; exameRecursoDirecto: boolean; limiteFaltasTotal: number | null } | null; students: PautaStudent[] };
type ConselhoDeliberacao = { studentId: string; situacaoCalculada: string; decisao: string; observacao: string; comportamento?: string | null; student?: { name: string; active: boolean; avatarUrl?: string | null } };
type ConselhoData = { id: string; tipo: "TRIMESTRAL" | "FINAL"; periodKey: string; meetingDate: string; participantes: string; ata: string; deliberacoes: ConselhoDeliberacao[] } | null;
type ConselhoStudentContext = { student: { id: string; name: string; avatarUrl: string | null }; weeklySummary: string; behavior: string | null };
type FinalKind = "MEDIA_GLOBAL_10_12" | "NEC" | "NPAP";
type CouncilGradeType = "NPT";
type CouncilGradeJob = { turmaId: string; studentId: string; subject: string; trimester: "I" | "II" | "III"; assessmentType: CouncilGradeType; value: string; max: number; revision: number; busy: boolean; timer?: ReturnType<typeof setTimeout> };
const gradeFields = ["mac1", "npt1", "mac2", "npt2", "mac3", "npt3"] as const;
const emptyConfig = (disciplina: string): SubjectConfig => ({ disciplina, componente: "SOCIOCULTURAL", isNuclear: false, temExameFinal: false, tipoExame: "NENHUM", pesoExameEscrito: 0.4, pesoExamePratico: 0.6, limiteFaltas: null });
const nullableNumber = (value: string) => value.trim() ? Number(value) : null;
const emptyCouncilDecision = { decisao: "PENDENTE", observacao: "", comportamento: "" };

function studentDisplayName(name: string) {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : parts[0];
}

export function PautasClient({ turmas, canEdit, initialTurmaId, initialReportType, initialTrimester }: { turmas: TurmaOption[]; canEdit: boolean; initialTurmaId: string; initialReportType: "" | "TRIMESTRAL"; initialTrimester: "" | "I" | "II" | "III" }) {
  const [turmaId, setTurmaId] = useState(initialTurmaId);
  const [data, setData] = useState<PautaData | null>(null);
  const [availableSubjects, setAvailableSubjects] = useState<string[]>([]);
  const [curso, setCurso] = useState("");
  const [classe, setClasse] = useState<ClassePauta>(10);
  const [subjects, setSubjects] = useState<SubjectConfig[]>([]);
  const [weights, setWeights] = useState({ pesoCurricular: "0.5", pesoEstagio: "0.2", pesoPAP: "0.3", limiteFaltasTotal: "", exameRecursoDirecto: false });
  const [fase, setFase] = useState<FaseAvaliacao>("ANTES_EXAMES");
  const [reportType, setReportType] = useState<"" | "TRIMESTRAL" | "FINAL">(initialReportType);
  const [trimester, setTrimester] = useState<"" | "I" | "II" | "III">(initialTrimester);
  const [paperSize, setPaperSize] = useState<"a2" | "a3" | "a4">("a3");
  const [selectedSubject, setSelectedSubject] = useState("");
  const [selectedStudent, setSelectedStudent] = useState("");
  const [recordKind, setRecordKind] = useState<"AVALIACOES" | "EXAME" | FinalKind>("AVALIACOES");
  const [epoca, setEpoca] = useState<"ORDINARIA" | "RECURSO">("ORDINARIA");
  const [examValues, setExamValues] = useState({ nota: "", notaEscrita: "", notaPratica: "" });
  const [finalValue, setFinalValue] = useState("");
  const [quarterValues, setQuarterValues] = useState<Record<(typeof gradeFields)[number], string | null>>({ mac1: null, npt1: null, mac2: null, npt2: null, mac3: null, npt3: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conselhoOpen, setConselhoOpen] = useState(false);
  const [conselhoLoading, setConselhoLoading] = useState(false);
  const [conselhoSaving, setConselhoSaving] = useState(false);
  const [conselhoData, setConselhoData] = useState<ConselhoData>(null);
  const [conselhoPeriodKey, setConselhoPeriodKey] = useState("");
  const [conselhoMeetingDate, setConselhoMeetingDate] = useState("");
  const [conselhoParticipants, setConselhoParticipants] = useState("");
  const [conselhoAta, setConselhoAta] = useState("");
  const [conselhoStudentIndex, setConselhoStudentIndex] = useState(0);
  const [conselhoStudentContext, setConselhoStudentContext] = useState<ConselhoStudentContext | null>(null);
  const [weeklySummaryLoading, setWeeklySummaryLoading] = useState(false);
  const [conselhoDecisions, setConselhoDecisions] = useState<Record<string, { decisao: string; observacao: string; comportamento: string }>>({});
  const [councilGradeDrafts, setCouncilGradeDrafts] = useState<Record<string, string>>({});
  const [focusedCouncilGrade, setFocusedCouncilGrade] = useState<string | null>(null);
  const [councilGradeStatus, setCouncilGradeStatus] = useState<Record<string, string>>({});
  const councilGradeJobs = useRef(new Map<string, CouncilGradeJob>());
  const councilRefreshSequence = useRef(0);
  const turma = turmas.find((item) => item.id === turmaId);
  const gradeScale = turma?.gradeScale ?? 20;
  const activeStudents = data?.students.filter((student) => student.active) ?? [];
  const selectedConfig = subjects.find((subject) => subject.disciplina === selectedSubject);
  const selectedStudentData = activeStudents.find((student) => student.id === selectedStudent);
  const selectedStudentSubject = selectedStudentData?.subjects.find((subject) => subject.disciplina === selectedSubject);
  const councilSelectionReady = Boolean(data?.matrix && (reportType === "FINAL" || reportType === "TRIMESTRAL" && trimester));
  const councilStudent = activeStudents[conselhoStudentIndex] ?? null;
  const savedCouncilDecision = councilStudent ? conselhoDecisions[councilStudent.id] : undefined;
  const councilDecision = councilStudent ? { ...emptyCouncilDecision, ...savedCouncilDecision, comportamento: savedCouncilDecision?.comportamento || conselhoStudentContext?.behavior || "" } : emptyCouncilDecision;
  const councilTrimester = councilPeriodTrimester(conselhoPeriodKey);
  const councilTrimesterNumber = councilTrimester === "I" ? "1" : councilTrimester === "II" ? "2" : "3";
  const councilSubjectGrades = councilStudent?.subjects ?? [];
  const matrixDisciplineNames = useMemo(() => new Set(availableSubjects), [availableSubjects]);
  const currentPautaQuery = useRef({ turmaId, fase, trimester: reportType === "TRIMESTRAL" ? trimester || "III" : "III" });

  useEffect(() => {
    currentPautaQuery.current = { turmaId, fase, trimester: reportType === "TRIMESTRAL" ? trimester || "III" : "III" };
  }, [turmaId, fase, reportType, trimester]);

  const load = useCallback(async (nextPhase = fase) => {
    if (!turmaId) { setData(null); return; }
    councilRefreshSequence.current++;
    setError("");
    try {
      const response = await fetch(`/api/pautas?turmaId=${encodeURIComponent(turmaId)}&fase=${nextPhase}&trimester=${reportType === "TRIMESTRAL" ? trimester || "III" : "III"}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar a pauta.");
      setData(result.pauta);
      setAvailableSubjects(result.subjects ?? []);
      setRecordKind(result.pauta?.matrix?.classe === 13 ? "MEDIA_GLOBAL_10_12" : "AVALIACOES");
      const existing = result.pauta?.matrix?.disciplinas ?? [];
      setSubjects((result.subjects ?? []).map((name: string) => existing.find((item: SubjectConfig) => item.disciplina === name) ?? emptyConfig(name)));
      if (result.pauta?.matrix) {
        setCurso(result.pauta.matrix.curso);
        setClasse(result.pauta.matrix.classe);
        setWeights({ pesoCurricular: String(result.pauta.matrix.pesoCurricular), pesoEstagio: String(result.pauta.matrix.pesoEstagio), pesoPAP: String(result.pauta.matrix.pesoPAP), limiteFaltasTotal: result.pauta.matrix.limiteFaltasTotal == null ? "" : String(result.pauta.matrix.limiteFaltasTotal), exameRecursoDirecto: result.pauta.matrix.exameRecursoDirecto });
      } else {
        setCurso("");
        setClasse(turmas.find((item) => item.id === turmaId)?.isInternship ? 13 : 10);
        setWeights({ pesoCurricular: "0.5", pesoEstagio: "0.2", pesoPAP: "0.3", limiteFaltasTotal: "", exameRecursoDirecto: false });
      }
      setSelectedSubject((current) => current && result.subjects?.includes(current) ? current : result.subjects?.[0] ?? "");
      setSelectedStudent((current) => result.pauta?.students?.some((student: PautaStudent) => student.id === current && student.active) ? current : result.pauta?.students?.find((student: PautaStudent) => student.active)?.id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a pauta.");
    }
  }, [fase, reportType, trimester, turmaId, turmas]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);


  async function send(body: Record<string, unknown>) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/pautas", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turmaId, ...body }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar.");
      setNotice("Alterações guardadas.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível guardar.");
    } finally { setBusy(false); }
  }

  function updateSubject(index: number, patch: Partial<SubjectConfig>) {
    setSubjects((current) => current.map((subject, position) => position === index ? { ...subject, ...patch } : subject));
  }

  async function saveMatrix() {
    if (!curso.trim() || !subjects.length) { setError("Informe o curso e configure as disciplinas da turma."); return; }
    await send({ action: "save-matrix", curso, classe, disciplinas: subjects, ...weights, pesoCurricular: Number(weights.pesoCurricular), pesoEstagio: Number(weights.pesoEstagio), pesoPAP: Number(weights.pesoPAP), limiteFaltasTotal: nullableNumber(weights.limiteFaltasTotal) });
  }

  async function saveTrimester() {
    if (!selectedStudent || !selectedSubject) { setError("Selecione o aluno e a disciplina."); return; }
    const assessment = Object.fromEntries(gradeFields.map((field) => [field, quarterValues[field] === null ? selectedStudentSubject?.[field] ?? null : nullableNumber(quarterValues[field])]));
    await send({ action: "save-trimester", studentId: selectedStudent, subject: selectedSubject, assessment });
  }

  async function saveExam() {
    if (!selectedStudent || !selectedSubject) { setError("Selecione o aluno e a disciplina."); return; }
    await send({ action: "save-exam", studentId: selectedStudent, subject: selectedSubject, epoca, exam: { nota: nullableNumber(examValues.nota), notaEscrita: nullableNumber(examValues.notaEscrita), notaPratica: nullableNumber(examValues.notaPratica) } });
  }

  async function saveFinal() {
    if (!selectedStudent) { setError("Selecione o aluno."); return; }
    await send({ action: "save-final", studentId: selectedStudent, tipo: recordKind as FinalKind, valor: nullableNumber(finalValue) });
  }

  async function exportPauta(format: "pdf" | "xlsx") {
    if (!turmaId || !data?.matrix || !reportType || reportType === "TRIMESTRAL" && !trimester) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const params = new URLSearchParams({ turmaId, format, reportType, trimester: trimester || "III", fase, paperSize });
      const response = await fetch(`/api/pautas?${params}`, { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Não foi possível exportar a pauta.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = `pauta-${reportType.toLowerCase()}-${turma?.name.replace(/[^\p{L}\p{N}-]+/gu, "-") ?? "turma"}${reportType === "TRIMESTRAL" ? `-${trimester.toLowerCase()}` : ""}.${format}`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível exportar a pauta.");
    } finally { setBusy(false); }
  }

  async function exportBoletimTrimestral() {
    if (!turmaId || !data?.matrix || !trimester) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const params = new URLSearchParams({ turmaId, format: "boletim", trimester, paperSize });
      const response = await fetch(`/api/pautas?${params}`, { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Não foi possível exportar o boletim trimestral.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = `boletim-trimestral-${trimester.toLowerCase()}-${turma?.name.replace(/[^\p{L}\p{N}-]+/gu, "-") ?? "turma"}.pdf`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível exportar o boletim trimestral.");
    } finally { setBusy(false); }
  }

  const councilPeriodKey = reportType === "TRIMESTRAL" ? `TRIMESTRAL-${trimester}` : `FINAL-${fase}`;

  function councilGradeKey(studentId: string, subject: string, trimester: string, assessmentType: CouncilGradeType) {
    return JSON.stringify([turmaId, studentId, subject, trimester, assessmentType]);
  }

  async function saveCouncilGrade(key: string) {
    const job = councilGradeJobs.current.get(key);
    if (!job || job.busy) return;
    if (job.timer) clearTimeout(job.timer);
    job.timer = undefined;
    const value = job.value.trim() === "" ? null : Number(job.value);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > job.max)) {
      const message = `Nota inválida: use 0 a ${job.max}.`;
      setCouncilGradeStatus((current) => ({ ...current, [key]: message }));
      setError(`${job.assessmentType} · ${job.subject}: ${message}`);
      return;
    }
    const revision = job.revision;
    job.busy = true;
    setCouncilGradeStatus((current) => ({ ...current, [key]: "A guardar…" }));
    try {
      const response = await fetch("/api/pautas/conselho/grades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turmaId: job.turmaId, studentId: job.studentId, subject: job.subject, trimester: job.trimester, assessmentType: job.assessmentType, value }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar a nota.");
      try {
        if (typeof BroadcastChannel !== "undefined") {
          const channel = new BroadcastChannel("mini-pauta-grades");
          channel.postMessage({ turmaId: job.turmaId, studentId: job.studentId, subject: job.subject, trimester: job.trimester, assessmentType: job.assessmentType, value });
          channel.close();
        }
      } catch { /* The grade is already saved; other tabs will refresh from the server. */ }
      const sequence = ++councilRefreshSequence.current;
      const params = new URLSearchParams({ turmaId: job.turmaId, fase, trimester: job.trimester });
      const updatedResponse = await fetch(`/api/pautas?${params}`, { cache: "no-store" });
      if (!updatedResponse.ok) throw new Error("Nota guardada, mas não foi possível actualizar a pauta.");
      const updated = await updatedResponse.json() as { pauta: PautaData | null };
      const current = currentPautaQuery.current;
      if (sequence === councilRefreshSequence.current && current.turmaId === job.turmaId && current.trimester === job.trimester && current.fase === fase) setData(updated.pauta);
      if (job.revision === revision) {
        setCouncilGradeDrafts((current) => { const next = { ...current }; delete next[key]; return next; });
        setCouncilGradeStatus((current) => ({ ...current, [key]: "Guardada" }));
        setError((current) => current.startsWith(`${job.assessmentType} · ${job.subject}: `) ? "" : current);
      }
    } catch (cause) {
      if (job.revision === revision) {
        const message = cause instanceof Error ? cause.message : "Não foi possível guardar a nota.";
        setCouncilGradeStatus((current) => ({ ...current, [key]: message }));
        setError(`${job.assessmentType} · ${job.subject}: ${message}`);
      }
    } finally {
      job.busy = false;
      if (job.revision !== revision) void saveCouncilGrade(key);
    }
  }

  function changeCouncilGrade(subject: string, assessmentType: CouncilGradeType, value: string) {
    if (!councilStudent || !turma) return;
    const key = councilGradeKey(councilStudent.id, subject, councilTrimester, assessmentType);
    const previous = councilGradeJobs.current.get(key);
    if (previous?.timer) clearTimeout(previous.timer);
    const job: CouncilGradeJob = previous ?? { turmaId, studentId: councilStudent.id, subject, trimester: councilTrimester, assessmentType, value, max: Math.min(turma.gradeScale, 20), revision: 0, busy: false };
    job.value = value;
    job.revision++;
    job.timer = setTimeout(() => void saveCouncilGrade(key), 700);
    councilGradeJobs.current.set(key, job);
    setCouncilGradeDrafts((current) => ({ ...current, [key]: value }));
    setCouncilGradeStatus((current) => ({ ...current, [key]: "Por guardar…" }));
  }

  function flushCouncilGrades() {
    for (const [key, job] of councilGradeJobs.current) {
      if (job.timer) void saveCouncilGrade(key);
    }
  }

  function councilGradeInput(subject: PautaSubject, assessmentType: CouncilGradeType) {
    if (!councilStudent || !turma) return null;
    const key = councilGradeKey(councilStudent.id, subject.disciplina, councilTrimester, assessmentType);
    const grade = subject[`npt${councilTrimesterNumber}` as "npt1" | "npt2" | "npt3"];
    const displayedGrade = councilGradeDrafts[key] ?? (grade == null ? "" : String(grade));
    const disabled = data?.matrix?.classe === 13 || (assessmentType === "NPT" && turma?.educationType === "ENSINO_TECNICO" && data?.matrix?.classe === 12 && councilTrimester === "III" && subject.temExameFinal);
    return <div className="relative mx-auto max-w-32">
      <Input type="number" inputMode="decimal" min="0" max={Math.min(turma.gradeScale, 20)} step="0.01" placeholder="—"
        className="h-12 w-full border-0 bg-background text-center text-2xl font-extrabold tabular-nums [appearance:textfield] md:text-2xl [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        aria-label={`${assessmentType} · ${subject.disciplina} · ${councilTrimester} trimestre`}
        value={focusedCouncilGrade === key ? displayedGrade : formatCouncilGrade(displayedGrade)} style={{ color: monthlyGradeCssColor(displayedGrade, turma.gradeScale) }} disabled={disabled}
        onFocus={() => setFocusedCouncilGrade(key)}
        onChange={(event) => changeCouncilGrade(subject.disciplina, assessmentType, event.target.value)}
        onBlur={() => { setFocusedCouncilGrade(null); if (councilGradeJobs.current.get(key)?.timer) void saveCouncilGrade(key); }} />
      {councilGradeStatus[key] && <div className="absolute inset-x-0 top-full text-center">{councilGradeStatus[key] === "A guardar…" || councilGradeStatus[key] === "Por guardar…" ?
        <span role="status" className="mx-auto block w-16"><span className="sr-only">{councilGradeStatus[key]}</span><span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-primary/15"><span className="block h-full w-1/2 rounded-full bg-primary motion-safe:animate-[council-grade-saving_1s_ease-in-out_infinite_alternate]" /></span></span> :
        <span role="status" title={councilGradeStatus[key]} className={`block truncate text-xs ${councilGradeStatus[key] === "Guardada" ? "text-muted-foreground" : "text-destructive"}`}>{councilGradeStatus[key]}</span>}</div>}
    </div>;
  }

  async function loadCouncilStudentContext(studentId: string, periodKey = councilPeriodKey) {
    if (!turmaId || !studentId) { setConselhoStudentContext(null); return; }
    setWeeklySummaryLoading(true);
    try {
      const periodTrimester = councilPeriodTrimester(periodKey);
      const params = new URLSearchParams({ turmaId, periodKey, studentId, trimester: periodTrimester });
      const response = await fetch(`/api/pautas/conselho?${params}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar o resumo semanal.");
      setConselhoStudentContext({ student: result.student, weeklySummary: result.weeklySummary, behavior: result.behavior });
    } catch (cause) {
      const currentStudent = activeStudents.find((student) => student.id === studentId);
      setConselhoStudentContext({ student: { id: studentId, name: currentStudent?.name ?? "Aluno", avatarUrl: currentStudent?.avatarUrl ?? null }, weeklySummary: cause instanceof Error ? cause.message : "Não foi possível gerar o resumo semanal.", behavior: null });
    } finally { setWeeklySummaryLoading(false); }
  }

  async function openConselho() {
    if (!turmaId || !data?.matrix || !councilSelectionReady) return;
    setConselhoOpen(true);
    setConselhoLoading(true);
    setError("");
    setConselhoPeriodKey(councilPeriodKey);
    setConselhoStudentIndex(0);
    setConselhoStudentContext(null);
    try {
      const params = new URLSearchParams({ turmaId, periodKey: councilPeriodKey });
      const response = await fetch(`/api/pautas/conselho?${params}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar o conselho de notas.");
      const conselho = result.conselho as ConselhoData;
      setConselhoData(conselho);
      setConselhoMeetingDate(conselho?.meetingDate ? conselho.meetingDate.slice(0, 10) : new Date().toISOString().slice(0, 10));
      setConselhoParticipants(conselho?.participantes ?? "");
      setConselhoAta(conselho?.ata ?? "");
      setConselhoDecisions(Object.fromEntries((conselho?.deliberacoes ?? []).map((entry) => [entry.studentId, { decisao: entry.decisao, observacao: entry.observacao, comportamento: entry.comportamento ?? "" }])));
      if (activeStudents[0]) await loadCouncilStudentContext(activeStudents[0].id, councilPeriodKey);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar o conselho de notas.");
    } finally { setConselhoLoading(false); }
  }

  async function moveCouncilStudent(direction: -1 | 1) {
    flushCouncilGrades();
    const nextIndex = Math.max(0, Math.min(activeStudents.length - 1, conselhoStudentIndex + direction));
    setConselhoStudentIndex(nextIndex);
    const nextStudent = activeStudents[nextIndex];
    if (nextStudent) await loadCouncilStudentContext(nextStudent.id, conselhoPeriodKey);
  }

  async function finishCouncilStudents() {
    flushCouncilGrades();
    if (councilStudent) {
      setConselhoDecisions((current) => ({
        ...current,
        [councilStudent.id]: { ...councilDecision },
      }));
    }
    setConselhoStudentIndex(activeStudents.length);
    setConselhoStudentContext(null);
    setWeeklySummaryLoading(false);
  }

  async function saveConselho() {
    if (!turmaId || !data?.matrix || !conselhoMeetingDate) return;
    setConselhoSaving(true);
    setError("");
    setNotice("");
    try {
      const trimestreCouncil = conselhoPeriodKey.startsWith("TRIMESTRAL-");
      const conselhoTrimester = trimestreCouncil ? conselhoPeriodKey.slice("TRIMESTRAL-".length) as "I" | "II" | "III" : null;
      const conselhoFase = !trimestreCouncil ? conselhoPeriodKey.slice("FINAL-".length) as FaseAvaliacao : null;
      const currentDecision = councilStudent ? conselhoDecisions[councilStudent.id] ?? emptyCouncilDecision : null;
      const deliberations: Array<{ studentId: string; situacaoCalculada: string; decisao: string; observacao: string; comportamento: string | null }> = activeStudents.map((student) => ({
        studentId: student.id,
        situacaoCalculada: student.situation,
        decisao: conselhoDecisions[student.id]?.decisao ?? "PENDENTE",
        observacao: conselhoDecisions[student.id]?.observacao ?? "",
        comportamento: conselhoDecisions[student.id]?.comportamento || null,
      }));
      if (currentDecision && councilStudent && !deliberations.some((entry) => entry.studentId === councilStudent.id)) deliberations.push({
        studentId: councilStudent.id,
        situacaoCalculada: councilStudent.situation,
        decisao: currentDecision.decisao,
        observacao: currentDecision.observacao,
        comportamento: currentDecision.comportamento || null,
      });
      const response = await fetch("/api/pautas/conselho", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          turmaId,
          tipo: trimestreCouncil ? "TRIMESTRAL" : "FINAL",
          periodKey: conselhoPeriodKey,
          trimester: conselhoTrimester,
          fase: conselhoFase,
          meetingDate: conselhoMeetingDate,
          participantes: conselhoParticipants,
          ata: conselhoAta,
          deliberacoes: deliberations,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar o conselho.");
      setConselhoData(result.conselho);
      setNotice("Conselho de notas guardado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível guardar o conselho.");
    } finally { setConselhoSaving(false); }
  }

  const textFields = [["Peso curricular", "pesoCurricular"], ["Peso estágio", "pesoEstagio"], ["Peso PAP", "pesoPAP"], ["Limite total de faltas", "limiteFaltasTotal"]] as const;
  const trimesterCouncilDecisions = [
    ["PENDENTE", "Pendente"],
    ["MANTER_RESULTADO", "Manter resultado"],
    ["ACOMPANHAMENTO", "Acompanhamento"],
    ["PLANO_APOIO", "Plano de apoio"],
    ["REAVALIAR", "Reavaliar"],
  ];
  const finalCouncilDecisions = [
    ["PENDENTE", "Pendente"],
    ["MANTER_RESULTADO", "Manter resultado"],
    ["TRANSITA", "Transita"],
    ["ADMITIDO_EXAME", "Admitido a exame"],
    ["RECURSO", "Recurso"],
    ["NAO_TRANSITA", "Não transita"],
    ["REPROVADO_FALTAS", "Reprovado por faltas"],
    ["CONCLUIDO", "Concluído"],
  ];

  return <div className="grid gap-6">
    <Card><CardHeader><CardTitle>Selecionar turma</CardTitle><CardDescription>As pautas usam as avaliações trimesais e exames registados para cada turma.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="grid gap-2"><Label htmlFor="pauta-turma">Turma</Label><Select value={turmaId} onValueChange={(value) => setTurmaId(value ?? "")}><SelectTrigger id="pauta-turma"><SelectValue placeholder="Selecione uma turma" /></SelectTrigger><SelectContent>{turmas.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void load()} disabled={busy || !turmaId}><RefreshCw /> Actualizar pauta</Button><Button variant="secondary" onClick={() => void openConselho()} disabled={busy || conselhoLoading || !councilSelectionReady}><BookOpenCheck /> Conselho de notas</Button></div>
    </CardContent></Card>

    {canEdit && turmaId && <Card><CardHeader><CardTitle>Matriz curricular</CardTitle><CardDescription>Configure o curso, a classe e as regras por disciplina para esta turma e ano lectivo.</CardDescription></CardHeader><CardContent className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2"><div className="grid gap-2"><Label htmlFor="pauta-curso">Curso</Label><Input id="pauta-curso" value={curso} onChange={(event) => setCurso(event.target.value)} placeholder="Ex.: Informática" /></div><div className="grid gap-2"><Label htmlFor="pauta-classe">Classe</Label><Select value={String(classe)} onValueChange={(value) => setClasse(Number(value) as ClassePauta)}><SelectTrigger id="pauta-classe"><SelectValue /></SelectTrigger><SelectContent>{[10, 11, 12, 13].map((value) => <SelectItem key={value} value={String(value)}>{value}.ª classe</SelectItem>)}</SelectContent></Select></div></div>
      {!matrixDisciplineNames.size && <p className="text-sm text-muted-foreground">Esta turma ainda não tem disciplinas configuradas.</p>}
      <div className="overflow-x-auto rounded-lg border"><table className="min-w-[1050px] w-full text-sm"><thead className="bg-muted/50"><tr>{["Disciplina", "Componente", "Nuclear", "Exame", "Tipo", "Peso escrito", "Peso prático", "Limite faltas"].map((heading) => <th key={heading} className="px-3 py-2 text-left font-semibold">{heading}</th>)}</tr></thead><tbody>{availableSubjects.map((name) => { const index = subjects.findIndex((subject) => subject.disciplina === name); const config = subjects[index] ?? emptyConfig(name); return <tr key={name} className="border-t"><td className="px-3 py-2 font-medium">{name}</td><td className="px-3 py-2"><Select value={config.componente} onValueChange={(value) => updateSubject(index, { componente: value as ComponenteCurricular })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["SOCIOCULTURAL", "CIENTIFICA", "TECNICA_PRATICA"].map((value) => <SelectItem key={value} value={value}>{value.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select></td><td className="px-3 py-2"><input aria-label={`${name} nuclear`} type="checkbox" checked={config.isNuclear} onChange={(event) => updateSubject(index, { isNuclear: event.target.checked })} /></td><td className="px-3 py-2"><input aria-label={`${name} tem exame`} type="checkbox" checked={config.temExameFinal} onChange={(event) => updateSubject(index, { temExameFinal: event.target.checked, tipoExame: event.target.checked ? (config.tipoExame === "NENHUM" ? "ESCRITO" : config.tipoExame) : "NENHUM" })} /></td><td className="px-3 py-2"><Select value={config.tipoExame} onValueChange={(value) => updateSubject(index, { tipoExame: value as TipoExame })} disabled={!config.temExameFinal}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["NENHUM", "ESCRITO", "PRATICO", "COMBINADO"].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></td><td className="px-3 py-2"><Input aria-label={`${name} peso escrito`} type="number" min="0" max="1" step="0.01" value={config.pesoExameEscrito} disabled={config.tipoExame !== "COMBINADO"} onChange={(event) => updateSubject(index, { pesoExameEscrito: Number(event.target.value), pesoExamePratico: 1 - Number(event.target.value) })} /></td><td className="px-3 py-2"><Input aria-label={`${name} peso prático`} type="number" min="0" max="1" step="0.01" value={config.pesoExamePratico} disabled={config.tipoExame !== "COMBINADO"} onChange={(event) => updateSubject(index, { pesoExamePratico: Number(event.target.value) })} /></td><td className="px-3 py-2"><Input aria-label={`${name} limite de faltas`} type="number" min="0" value={config.limiteFaltas ?? ""} onChange={(event) => updateSubject(index, { limiteFaltas: nullableNumber(event.target.value) })} /></td></tr>; })}</tbody></table></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">{textFields.map(([label, key]) => <div key={key} className="grid gap-2"><Label>{label}</Label><Input type="number" min="0" max={key === "limiteFaltasTotal" ? undefined : "1"} step={key === "limiteFaltasTotal" ? "1" : "0.01"} value={weights[key]} onChange={(event) => setWeights((value) => ({ ...value, [key]: event.target.value }))} /></div>)}<label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={weights.exameRecursoDirecto} onChange={(event) => setWeights((value) => ({ ...value, exameRecursoDirecto: event.target.checked }))} /> Recurso directo</label></div>
      <Button className="w-fit" onClick={() => void saveMatrix()} disabled={busy}><Save /> Guardar matriz</Button>
    </CardContent></Card>}

    {data?.matrix && canEdit && <Card>
      <CardHeader><CardTitle>Registar avaliações, exames e classificações</CardTitle><CardDescription>Notas intermédias são armazenadas com duas casas decimais. Os cálculos finais são actualizados automaticamente.</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-2"><Label>Aluno</Label><Select value={selectedStudent} onValueChange={(value) => { setSelectedStudent(value ?? ""); setQuarterValues({ mac1: null, npt1: null, mac2: null, npt2: null, mac3: null, npt3: null }); }}><SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger><SelectContent>{activeStudents.map((student) => <SelectItem key={student.id} value={student.id}>{student.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-2"><Label>Disciplina</Label><Select value={selectedSubject} onValueChange={(value) => { setSelectedSubject(value ?? ""); setQuarterValues({ mac1: null, npt1: null, mac2: null, npt2: null, mac3: null, npt3: null }); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{data.matrix.disciplinas.map((subject) => <SelectItem key={subject.disciplina} value={subject.disciplina}>{subject.disciplina}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-2"><Label>Tipo de registo</Label><Select value={recordKind} onValueChange={(value) => setRecordKind(value as typeof recordKind)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>
            {data.matrix.classe !== 13 && <SelectItem value="AVALIACOES">Avaliações trimestrais</SelectItem>}
            {data.matrix.classe === 12 && selectedConfig?.temExameFinal && <SelectItem value="EXAME">Exame</SelectItem>}
            {data.matrix.classe === 13 && <><SelectItem value="MEDIA_GLOBAL_10_12">Média global 10.ª–12.ª</SelectItem><SelectItem value="NEC">NEC · Estágio</SelectItem><SelectItem value="NPAP">NPAP · PAP</SelectItem></>}
          </SelectContent></Select></div>
          {recordKind === "EXAME" && <div className="grid gap-2"><Label>Época</Label><Select value={epoca} onValueChange={(value) => setEpoca(value as "ORDINARIA" | "RECURSO")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ORDINARIA">Ordinária</SelectItem><SelectItem value="RECURSO">Recurso</SelectItem></SelectContent></Select></div>}
        </div>
        {recordKind === "EXAME" && <div className="grid gap-4 sm:grid-cols-3">
          {selectedConfig?.tipoExame === "COMBINADO" ? <><div className="grid gap-2"><Label>Nota escrita</Label><Input type="number" min="0" max="20" step="0.01" value={examValues.notaEscrita} onChange={(event) => setExamValues((value) => ({ ...value, notaEscrita: event.target.value }))} /></div><div className="grid gap-2"><Label>Nota prática</Label><Input type="number" min="0" max="20" step="0.01" value={examValues.notaPratica} onChange={(event) => setExamValues((value) => ({ ...value, notaPratica: event.target.value }))} /></div></> : <div className="grid gap-2"><Label>Nota do exame</Label><Input type="number" min="0" max="20" step="0.01" value={examValues.nota} onChange={(event) => setExamValues((value) => ({ ...value, nota: event.target.value }))} /></div>}
          <Button className="w-fit self-end" onClick={() => void saveExam()} disabled={busy || !selectedConfig?.temExameFinal || data.matrix.classe !== 12}><Save /> Guardar exame</Button>
        </div>}
        {recordKind === "AVALIACOES" && data.matrix.classe !== 13 && <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">{gradeFields.map((field) => <div key={field} className="grid gap-2"><Label htmlFor={`pauta-${field}`}>{data.matrix && turma?.educationType === "ENSINO_GERAL" && field.startsWith("mac") ? field.replace("mac", "ac1").toUpperCase() : field.toUpperCase()}</Label><Input id={`pauta-${field}`} type="number" min="0" max="20" step="0.01" value={quarterValues[field] ?? (selectedStudentSubject?.[field] == null ? "" : String(selectedStudentSubject[field]))} disabled={turma?.educationType === "ENSINO_TECNICO" && data.matrix?.classe === 12 && selectedConfig?.temExameFinal && field === "npt3"} onChange={(event) => setQuarterValues((values) => ({ ...values, [field]: event.target.value }))} /></div>)}</div>
          <Button className="w-fit" onClick={() => void saveTrimester()} disabled={busy}><Save /> Guardar avaliações trimestrais</Button>
        </div>}
        {data.matrix.classe === 13 && recordKind !== "EXAME" && <div className="grid gap-4 sm:grid-cols-[1fr_auto]"><div className="grid gap-2"><Label>{recordKind === "NEC" ? "Nota do estágio supervisionado" : recordKind === "NPAP" ? "Nota da PAP" : "Média global 10.ª–12.ª"}</Label><Input type="number" min="0" max="20" step="0.01" value={finalValue} onChange={(event) => setFinalValue(event.target.value)} /></div><Button className="w-fit self-end" onClick={() => void saveFinal()} disabled={busy}><Save /> Guardar classificação</Button></div>}
      </CardContent>
    </Card>}

    {!data?.matrix && turmaId && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">{canEdit ? "Configure e guarde a matriz curricular para gerar a pauta desta turma." : "A pauta desta turma ainda não foi configurada pela Administração."}</CardContent></Card>}
    {data?.matrix && <>
      <Card><CardHeader><CardTitle>Preparar pauta para impressão ou exportação</CardTitle><CardDescription>Escolha uma pauta trimestral ou final, ajuste o formato do papel e exporte em PDF ou Excel. {turma?.educationType === "ENSINO_GERAL" ? "No Ensino Geral, a MAC é a média entre o AC1 acumulado do trimestre e o AC2; o MT é a média entre MAC e NPT." : "No Ensino Técnico, a MAC corresponde ao AC1 acumulado mais recente do relatório mensal: Novembro no I trimestre, Março no II e Junho no III."} O Boletim Trimestral inclui ainda o resumo mensal e o detalhe das faltas dos três meses.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="grid gap-2"><Label>Tipo de pauta</Label><Select value={reportType} onValueChange={(value) => { setReportType(value as "" | "TRIMESTRAL" | "FINAL"); if (value === "TRIMESTRAL") setTrimester(""); }}><SelectTrigger><SelectValue placeholder="Selecione o tipo de pauta" /></SelectTrigger><SelectContent><SelectItem value="TRIMESTRAL">Pauta trimestral</SelectItem><SelectItem value="FINAL">Pauta final</SelectItem></SelectContent></Select></div>
        {reportType === "TRIMESTRAL" && <div className="grid gap-2"><Label>Trimestre</Label><Select value={trimester} onValueChange={(value) => setTrimester(value as "I" | "II" | "III")}><SelectTrigger><SelectValue placeholder="Selecione o trimestre" /></SelectTrigger><SelectContent>{["I", "II", "III"].map((value) => <SelectItem key={value} value={value}>{value} trimestre</SelectItem>)}</SelectContent></Select></div>}
        {reportType === "FINAL" && data.matrix.classe === 12 && <div className="grid gap-2"><Label>Fase de avaliação</Label><Select value={fase} onValueChange={(value) => setFase(value as FaseAvaliacao)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ANTES_EXAMES">Antes dos exames</SelectItem><SelectItem value="APOS_EXAMES_ORDINARIOS">Após exames ordinários</SelectItem><SelectItem value="APOS_EXAMES_RECURSO">Após exames de recurso</SelectItem></SelectContent></Select></div>}
        <div className="grid gap-2"><Label>Tamanho do papel</Label><Select value={paperSize} onValueChange={(value) => setPaperSize(value as "a2" | "a3" | "a4")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a4">A4 · 297 × 210 mm</SelectItem><SelectItem value="a3">A3 · 420 × 297 mm</SelectItem><SelectItem value="a2">A2 · 594 × 420 mm</SelectItem></SelectContent></Select></div>
        <div className="flex flex-wrap items-end gap-2"><Button variant="outline" onClick={() => void exportPauta("pdf")} disabled={busy || !reportType || reportType === "TRIMESTRAL" && !trimester}><FileText /> {busy ? "A gerar…" : `Exportar PDF ${paperSize.toUpperCase()}`}</Button><Button onClick={() => void exportPauta("xlsx")} disabled={busy || !reportType || reportType === "TRIMESTRAL" && !trimester}><FileSpreadsheet /> Exportar XLSX</Button>{reportType === "TRIMESTRAL" && data.matrix.classe !== 13 && <Button variant="secondary" onClick={() => void exportBoletimTrimestral()} disabled={busy || !trimester}><FileText /> Boletim trimestral PDF</Button>}</div>
      </CardContent></Card>

    </>}
    <Dialog open={conselhoOpen} onOpenChange={(open) => { if (!open) flushCouncilGrades(); setConselhoOpen(open); }}>
      <DialogContent className="flex h-[94svh] max-h-[94svh] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <DialogCloseButton className="z-40" />
        <DialogHeader className="sr-only">
          <DialogTitle>Conselho de notas · {turma?.name}</DialogTitle>
          <DialogDescription>{conselhoPeriodKey.startsWith("TRIMESTRAL-") ? `Deliberações do ${councilTrimester}º trimestre` : `Deliberações finais · ${fase}`}. Reveja cada aluno em modo de apresentação; a acta e os participantes surgem depois do último aluno.</DialogDescription>
        </DialogHeader>
        <div aria-hidden="true" className="h-10 shrink-0 bg-background" />
        {conselhoLoading ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">A carregar conselho de notas…</p> : <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pb-6 pr-5">
          {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
          {councilStudent ? <div className="flex flex-col gap-6 rounded-xl border bg-muted/10 p-5 sm:p-8">
            <div className="sticky top-0 z-30 -mx-5 -mt-5 flex min-h-64 flex-wrap items-center justify-between gap-5 border-b bg-background px-5 pt-5 pb-4 shadow-sm sm:-mx-8 sm:px-8 sm:pt-8">
              <div className="flex items-center gap-5">
                <Avatar className="size-32 border-4 border-background shadow-lg sm:size-44"><AvatarImage src={conselhoStudentContext?.student.avatarUrl ?? councilStudent.avatarUrl ?? undefined} alt={`Fotografia de ${studentDisplayName(councilStudent.name)}`} /><AvatarFallback><UserRound className="size-12" /></AvatarFallback></Avatar>
                <div className="grid gap-2"><p className="text-base text-muted-foreground">Aluno {conselhoStudentIndex + 1} de {activeStudents.length}</p><h3 className="text-3xl font-semibold sm:text-4xl">{studentDisplayName(councilStudent.name)}</h3>{!conselhoPeriodKey.startsWith("TRIMESTRAL-") && <p className="text-xl text-muted-foreground">Situação calculada: {councilStudent.situation.replaceAll("_", " ")}</p>}</div>
              </div>
              <div className="flex gap-3"><Button type="button" size="lg" variant="outline" onClick={() => void moveCouncilStudent(-1)} disabled={conselhoStudentIndex === 0 || weeklySummaryLoading}><ArrowLeft /> Anterior</Button>{conselhoStudentIndex < activeStudents.length - 1 ? <Button type="button" size="lg" onClick={() => void moveCouncilStudent(1)} disabled={weeklySummaryLoading}>Próximo <ArrowRight /></Button> : <Button type="button" size="lg" onClick={() => void finishCouncilStudents()} disabled={weeklySummaryLoading}>Acta da reunião <ArrowRight /></Button>}</div>
            </div>
            <p className="text-sm text-muted-foreground">NPT · {councilTrimester} trimestre. As alterações são guardadas automaticamente na mini pauta; as restantes notas são apenas de consulta.</p>
            <div className="overflow-x-clip overflow-y-visible rounded-lg border bg-background"><table className="w-full border-separate border-spacing-0 text-xl [&_td]:align-middle"><thead><tr><th className="sticky top-64 z-20 border-b bg-muted px-5 py-5 text-left text-lg font-bold shadow-sm">Disciplina</th><th className="sticky top-64 z-20 border-b bg-muted px-5 py-5 text-center text-lg font-bold shadow-sm">MAC</th><th className="sticky top-64 z-20 border-b bg-muted px-5 py-5 text-center text-lg font-bold shadow-sm">{turma?.educationType === "ENSINO_TECNICO" ? "NPP" : "AC2"}</th><th className="sticky top-64 z-20 border-b bg-muted px-5 py-5 text-center text-lg font-bold shadow-sm">NPT</th><th className="sticky top-64 z-20 border-b bg-muted px-5 py-5 text-center text-lg font-bold shadow-sm">MT</th></tr></thead><tbody>{councilSubjectGrades.map((subject) => { const grade = subject as PautaSubject & Record<string, number | null>; const mac = grade[`mac${councilTrimesterNumber}`]; const mt = grade[`mt${councilTrimesterNumber}`]; const continuousGrade = turma?.educationType === "ENSINO_TECNICO" ? subject.npp : subject.ac2; return <tr key={subject.disciplina} className="border-t"><td className="px-5 py-5 text-lg font-semibold">{subject.disciplina}</td><td className="px-5 py-5 text-center text-2xl font-extrabold tabular-nums" style={{ color: monthlyGradeCssColor(mac, gradeScale) }}>{formatCouncilGrade(mac) || "—"}</td><td className="px-5 py-5 text-center text-2xl font-extrabold tabular-nums" style={{ color: monthlyGradeCssColor(continuousGrade, gradeScale) }}>{formatCouncilGrade(continuousGrade) || "—"}</td><td className="px-5 py-5 text-center">{councilGradeInput(subject, "NPT")}</td><td className="px-5 py-5 text-center text-2xl font-black tabular-nums" style={{ color: monthlyGradeCssColor(mt, gradeScale) }}>{formatCouncilGrade(mt) || "—"}</td></tr>; })}</tbody></table></div>
            <Card className="bg-background shadow-none"><CardHeader className="pb-2"><CardTitle className="text-xl">Resumo AI das notas semanais</CardTitle><CardDescription className="text-base">Síntese das observações semanais no trimestre do conselho.</CardDescription></CardHeader><CardContent><p className="whitespace-pre-wrap text-lg leading-relaxed">{weeklySummaryLoading ? "A preparar resumo…" : conselhoStudentContext?.weeklySummary || "Não há notas semanais registadas para este período."}</p></CardContent></Card>
            <div className="grid gap-5 sm:grid-cols-2"><div className="grid gap-2"><Label className="text-base">Comportamento</Label><Select value={councilDecision.comportamento} onValueChange={(value) => setConselhoDecisions((current) => ({ ...current, [councilStudent.id]: { ...councilDecision, comportamento: value ?? "" } }))} disabled={!canEdit || conselhoSaving}><SelectTrigger className="h-12 text-lg"><SelectValue placeholder="Selecione o comportamento" /></SelectTrigger><SelectContent>{[{ value: "Muito bom", label: "Muito bom" }, { value: "Bom", label: "Bom" }, { value: "Razoavel", label: "Razoável" }, { value: "Mau", label: "Mau" }].map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div><div className="grid gap-2"><Label className="text-base">Deliberação</Label><Select value={councilDecision.decisao} onValueChange={(value) => setConselhoDecisions((current) => ({ ...current, [councilStudent.id]: { ...councilDecision, decisao: value ?? "PENDENTE" } }))} disabled={!canEdit || conselhoSaving}><SelectTrigger className="h-12 text-lg"><SelectValue /></SelectTrigger><SelectContent>{(conselhoPeriodKey.startsWith("TRIMESTRAL-") ? trimesterCouncilDecisions : finalCouncilDecisions).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div></div>
            <div className="grid gap-2"><Label className="text-base">Observação individual</Label><Textarea value={councilDecision.observacao} maxLength={2000} onChange={(event) => setConselhoDecisions((current) => ({ ...current, [councilStudent.id]: { ...councilDecision, observacao: event.target.value } }))} placeholder="Registe a fundamentação ou o acompanhamento acordado." className="min-h-28 text-lg" disabled={!canEdit || conselhoSaving} /></div>
          </div> : <p className="rounded-lg border border-dashed p-6 text-center text-lg text-muted-foreground">Não há alunos ativos nesta turma para o conselho.</p>}
          {conselhoStudentIndex >= activeStudents.length && <div className="grid gap-5 rounded-xl border bg-muted/10 p-5 sm:p-8"><div><h3 className="text-2xl font-semibold">Acta do conselho</h3><p className="text-base text-muted-foreground">Registo final da reunião após deliberação de todos os alunos.</p></div><div className="grid gap-5 sm:grid-cols-2"><div className="grid gap-2"><Label className="text-base" htmlFor="conselho-date">Data da reunião</Label><Input className="h-12 text-lg" id="conselho-date" type="date" value={conselhoMeetingDate} onChange={(event) => setConselhoMeetingDate(event.target.value)} disabled={!canEdit || conselhoSaving} /></div><div className="grid gap-2"><Label className="text-base" htmlFor="conselho-participants">Participantes</Label><Input className="h-12 text-lg" id="conselho-participants" value={conselhoParticipants} onChange={(event) => setConselhoParticipants(event.target.value)} placeholder="Nomes dos membros do conselho" disabled={!canEdit || conselhoSaving} /></div></div><div className="grid gap-2"><Label className="text-base" htmlFor="conselho-ata">Acta / observações gerais</Label><Textarea id="conselho-ata" value={conselhoAta} onChange={(event) => setConselhoAta(event.target.value)} placeholder="Registe os principais assuntos, decisões gerais e encaminhamentos da reunião." className="min-h-48 text-lg leading-relaxed" disabled={!canEdit || conselhoSaving} /></div><Button type="button" variant="outline" size="lg" className="w-fit" onClick={() => { setConselhoStudentIndex(Math.max(0, activeStudents.length - 1)); if (activeStudents.length) void loadCouncilStudentContext(activeStudents[activeStudents.length - 1].id, conselhoPeriodKey); }}> <ArrowLeft /> Voltar ao último aluno</Button></div>}
          {conselhoData && <p className="text-xs text-muted-foreground">Conselho guardado em {new Date(conselhoData.meetingDate).toLocaleDateString("pt-AO")}.</p>}
          {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
        </div>}
        {!canEdit && <p className="text-sm text-muted-foreground">A Direção pode consultar as deliberações. Apenas administradores podem registar ou alterar decisões.</p>}
        {canEdit && conselhoStudentIndex >= activeStudents.length && <DialogFooter><Button type="button" size="lg" onClick={() => void saveConselho()} disabled={conselhoLoading || conselhoSaving || !conselhoMeetingDate}><Save /> {conselhoSaving ? "A guardar…" : "Guardar acta e conselho"}</Button></DialogFooter>}
      </DialogContent>
    </Dialog>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
  </div>;
}
