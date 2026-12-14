"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, FileSpreadsheet, FileText, RefreshCw, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ClassePauta, ComponenteCurricular, FaseAvaliacao, TipoExame } from "@/lib/pauta-calculator";

type TurmaOption = { id: string; name: string; educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null; isInternship: boolean };
type SubjectConfig = { id?: string; disciplina: string; componente: ComponenteCurricular; isNuclear: boolean; temExameFinal: boolean; tipoExame: TipoExame; pesoExameEscrito: number; pesoExamePratico: number; limiteFaltas: number | null };
type PautaSubject = SubjectConfig & { mac1: number | null; npp: number | null; npt1: number | null; mac2: number | null; npt2: number | null; mac3: number | null; npt3: number | null; mt1: number | null; mt2: number | null; mt3: number | null; mfd: number | null; admitidoExame: boolean; examePendente: boolean };
type PautaStudent = { id: string; name: string; active: boolean; subjects: PautaSubject[]; negativeCount: number; situation: string; cfc: number | null };
type PautaData = { matrix: { curso: string; classe: ClassePauta; disciplinas: SubjectConfig[]; pesoCurricular: number; pesoEstagio: number; pesoPAP: number; exameRecursoDirecto: boolean; limiteFaltasTotal: number | null } | null; students: PautaStudent[] };
type FinalKind = "MEDIA_GLOBAL_10_12" | "NEC" | "NPAP";
const gradeFields = ["mac1", "npt1", "mac2", "npt2", "mac3", "npt3"] as const;
const emptyConfig = (disciplina: string): SubjectConfig => ({ disciplina, componente: "SOCIOCULTURAL", isNuclear: false, temExameFinal: false, tipoExame: "NENHUM", pesoExameEscrito: 0.4, pesoExamePratico: 0.6, limiteFaltas: null });
const situationLabels: Record<string, string> = { TRANSITA: "Transita", ADMITIDO_EXAME: "Admitido a exame", RECURSO: "Recurso", NAO_TRANSITA: "Não transita", REPROVADO_FALTAS: "Reprovado por faltas", CONCLUIDO: "Concluído" };
const nullableNumber = (value: string) => value.trim() ? Number(value) : null;

export function PautasClient({ turmas, canEdit }: { turmas: TurmaOption[]; canEdit: boolean }) {
  const [turmaId, setTurmaId] = useState(turmas[0]?.id ?? "");
  const [data, setData] = useState<PautaData | null>(null);
  const [availableSubjects, setAvailableSubjects] = useState<string[]>([]);
  const [curso, setCurso] = useState("");
  const [classe, setClasse] = useState<ClassePauta>(10);
  const [subjects, setSubjects] = useState<SubjectConfig[]>([]);
  const [weights, setWeights] = useState({ pesoCurricular: "0.5", pesoEstagio: "0.2", pesoPAP: "0.3", limiteFaltasTotal: "", exameRecursoDirecto: false });
  const [fase, setFase] = useState<FaseAvaliacao>("ANTES_EXAMES");
  const [reportType, setReportType] = useState<"TRIMESTRAL" | "FINAL">("FINAL");
  const [trimester, setTrimester] = useState<"I" | "II" | "III">("I");
  const [paperSize, setPaperSize] = useState<"a2" | "a3" | "a4">("a3");
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState("");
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
  const turma = turmas.find((item) => item.id === turmaId);
  const activeStudents = data?.students.filter((student) => student.active) ?? [];
  const selectedConfig = subjects.find((subject) => subject.disciplina === selectedSubject);
  const selectedStudentData = activeStudents.find((student) => student.id === selectedStudent);
  const selectedStudentSubject = selectedStudentData?.subjects.find((subject) => subject.disciplina === selectedSubject);
  const matrixDisciplineNames = useMemo(() => new Set(availableSubjects), [availableSubjects]);
  const isInternshipTurma = turma?.isInternship ?? false;

  const load = useCallback(async (nextPhase = fase) => {
    if (!turmaId) { setData(null); return; }
    setError("");
    try {
      const response = await fetch(`/api/pautas?turmaId=${encodeURIComponent(turmaId)}&fase=${nextPhase}`, { cache: "no-store" });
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
        setClasse(isInternshipTurma ? 13 : 10);
        setWeights({ pesoCurricular: "0.5", pesoEstagio: "0.2", pesoPAP: "0.3", limiteFaltasTotal: "", exameRecursoDirecto: false });
      }
      setSelectedSubject((current) => current && result.subjects?.includes(current) ? current : result.subjects?.[0] ?? "");
      setSelectedStudent((current) => result.pauta?.students?.some((student: PautaStudent) => student.id === current && student.active) ? current : result.pauta?.students?.find((student: PautaStudent) => student.active)?.id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a pauta.");
    }
  }, [fase, isInternshipTurma, turmaId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  useEffect(() => () => { if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl); }, [pdfPreviewUrl]);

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
    if (!turmaId || !data?.matrix) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const params = new URLSearchParams({ turmaId, format, reportType, trimester, fase, paperSize });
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
      if (format === "pdf") {
        setPdfPreviewUrl(url);
      } else {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível exportar a pauta.");
    } finally { setBusy(false); }
  }

  const textFields = [["Peso curricular", "pesoCurricular"], ["Peso estágio", "pesoEstagio"], ["Peso PAP", "pesoPAP"], ["Limite total de faltas", "limiteFaltasTotal"]] as const;

  return <div className="grid gap-6">
    <Card><CardHeader><CardTitle>Selecionar turma</CardTitle><CardDescription>As pautas usam as avaliações trimesais e exames registados para cada turma.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="grid gap-2"><Label htmlFor="pauta-turma">Turma</Label><Select value={turmaId} onValueChange={(value) => setTurmaId(value ?? "")}><SelectTrigger id="pauta-turma"><SelectValue placeholder="Selecione uma turma" /></SelectTrigger><SelectContent>{turmas.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
      <Button variant="outline" onClick={() => void load()} disabled={busy || !turmaId}><RefreshCw /> Actualizar pauta</Button>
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
          <div className="grid gap-4 sm:grid-cols-3">{gradeFields.map((field) => <div key={field} className="grid gap-2"><Label htmlFor={`pauta-${field}`}>{field.toUpperCase()}</Label><Input id={`pauta-${field}`} type="number" min="0" max="20" step="0.01" value={quarterValues[field] ?? (selectedStudentSubject?.[field] == null ? "" : String(selectedStudentSubject[field]))} disabled={data.matrix?.classe === 12 && selectedConfig?.temExameFinal && field === "npt3"} onChange={(event) => setQuarterValues((values) => ({ ...values, [field]: event.target.value }))} /></div>)}</div>
          <Button className="w-fit" onClick={() => void saveTrimester()} disabled={busy}><Save /> Guardar avaliações trimestrais</Button>
        </div>}
        {data.matrix.classe === 13 && recordKind !== "EXAME" && <div className="grid gap-4 sm:grid-cols-[1fr_auto]"><div className="grid gap-2"><Label>{recordKind === "NEC" ? "Nota do estágio supervisionado" : recordKind === "NPAP" ? "Nota da PAP" : "Média global 10.ª–12.ª"}</Label><Input type="number" min="0" max="20" step="0.01" value={finalValue} onChange={(event) => setFinalValue(event.target.value)} /></div><Button className="w-fit self-end" onClick={() => void saveFinal()} disabled={busy}><Save /> Guardar classificação</Button></div>}
      </CardContent>
    </Card>}

    {!data?.matrix && turmaId && <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">{canEdit ? "Configure e guarde a matriz curricular para gerar a pauta desta turma." : "A pauta desta turma ainda não foi configurada pela Administração."}</CardContent></Card>}
    {data?.matrix && <>
      <Card><CardHeader><CardTitle>Preparar pauta para impressão ou exportação</CardTitle><CardDescription>Escolha uma pauta trimestral ou final, ajuste o formato do papel e exporte em PDF ou Excel.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="grid gap-2"><Label>Tipo de pauta</Label><Select value={reportType} onValueChange={(value) => setReportType(value as "TRIMESTRAL" | "FINAL")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="TRIMESTRAL">Pauta trimestral</SelectItem><SelectItem value="FINAL">Pauta final</SelectItem></SelectContent></Select></div>
        {reportType === "TRIMESTRAL" && <div className="grid gap-2"><Label>Trimestre</Label><Select value={trimester} onValueChange={(value) => setTrimester(value as "I" | "II" | "III")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["I", "II", "III"].map((value) => <SelectItem key={value} value={value}>{value} trimestre</SelectItem>)}</SelectContent></Select></div>}
        {reportType === "FINAL" && data.matrix.classe === 12 && <div className="grid gap-2"><Label>Fase de avaliação</Label><Select value={fase} onValueChange={(value) => setFase(value as FaseAvaliacao)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ANTES_EXAMES">Antes dos exames</SelectItem><SelectItem value="APOS_EXAMES_ORDINARIOS">Após exames ordinários</SelectItem><SelectItem value="APOS_EXAMES_RECURSO">Após exames de recurso</SelectItem></SelectContent></Select></div>}
        <div className="grid gap-2"><Label>Tamanho do papel</Label><Select value={paperSize} onValueChange={(value) => setPaperSize(value as "a2" | "a3" | "a4")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a4">A4 · 297 × 210 mm</SelectItem><SelectItem value="a3">A3 · 420 × 297 mm</SelectItem><SelectItem value="a2">A2 · 594 × 420 mm</SelectItem></SelectContent></Select></div>
        <div className="flex flex-wrap items-end gap-2"><Button variant="outline" onClick={() => void exportPauta("pdf")} disabled={busy}><FileText /> {busy ? "A gerar…" : `Exportar PDF ${paperSize.toUpperCase()}`}</Button><Button onClick={() => void exportPauta("xlsx")} disabled={busy}><FileSpreadsheet /> Exportar XLSX</Button></div>
      </CardContent></Card>

      <Card><CardHeader className="flex flex-row items-start justify-between gap-3"><div><CardTitle>{data.matrix.curso} · {data.matrix.classe}.ª classe · {reportType === "TRIMESTRAL" ? `Pauta do ${trimester}º trimestre` : "Pauta final"}</CardTitle><CardDescription>{reportType === "TRIMESTRAL" ? "Notas MAC, NPT e MT por disciplina, com os dados do trimestre selecionado." : "MFD por disciplina, negativas e situação final do aluno."}</CardDescription></div><Badge variant="secondary">{data.students.length} alunos</Badge></CardHeader><CardContent>
        <div className="overflow-x-auto rounded-lg border"><table className="min-w-[1100px] w-full text-sm"><thead className="bg-muted/50">
          {reportType === "TRIMESTRAL" ? <>
            <tr><th rowSpan={2} className="sticky left-0 z-10 bg-muted/50 px-3 py-2 text-left">N.º ord.</th><th rowSpan={2} className="sticky left-10 z-10 bg-muted/50 px-3 py-2 text-left">Nome do(a) aluno(a)</th>{data.matrix.disciplinas.map((subject) => <th key={subject.disciplina} colSpan={4} className="px-3 py-2 text-center">{subject.disciplina}</th>)}<th rowSpan={2} className="px-3 py-2">Comport.</th><th rowSpan={2} className="px-3 py-2">N.º ord.</th></tr>
            <tr>{data.matrix.disciplinas.flatMap((subject) => [<th key={`${subject.disciplina}-mac`} className="px-2 py-2">MAC</th>, <th key={`${subject.disciplina}-npp`} className="px-2 py-2">NPP</th>, <th key={`${subject.disciplina}-npt`} className="px-2 py-2">NPT</th>, <th key={`${subject.disciplina}-mt`} className="px-2 py-2">MT{trimester}</th>])}</tr>
          </> : <tr><th className="sticky left-0 z-10 bg-muted/50 px-3 py-2 text-left">N.º</th><th className="sticky left-10 z-10 bg-muted/50 px-3 py-2 text-left">Aluno</th>{data.matrix.disciplinas.map((subject) => <th key={subject.disciplina} className="px-3 py-2 text-center">{subject.disciplina}<br />MFD</th>)}<th className="px-3 py-2">Negativas</th><th className="px-3 py-2">Situação</th>{data.matrix.classe === 13 && <th className="px-3 py-2">CFC</th>}</tr>}
        </thead><tbody>{data.students.map((student, studentIndex) => <tr key={student.id} className={`border-t ${!student.active ? "text-muted-foreground" : ""}`}>
          <td className="sticky left-0 bg-background px-3 py-2 tabular-nums">{studentIndex + 1}</td><td className="sticky left-10 bg-background px-3 py-2 font-medium">{student.name}{!student.active && <Badge className="ml-2" variant="outline">Inactivo</Badge>}</td>
          {reportType === "TRIMESTRAL" ? <>{student.subjects.flatMap((subject) => { const suffix = trimester === "I" ? "1" : trimester === "II" ? "2" : "3"; const grade = subject as PautaSubject & Record<string, number | null>; return [<td key={`${subject.disciplina}-mac`} className="px-3 py-2 text-center">{grade[`mac${suffix}`] ?? "—"}</td>, <td key={`${subject.disciplina}-npp`} className="px-3 py-2 text-center">{subject.npp ?? "—"}</td>, <td key={`${subject.disciplina}-npt`} className="px-3 py-2 text-center">{grade[`npt${suffix}`] ?? "—"}</td>, <td key={`${subject.disciplina}-mt`} className="px-3 py-2 text-center font-semibold">{grade[`mt${suffix}`] ?? "—"}</td>]; })}<td className="px-3 py-2 text-center">{student.subjects.every((subject) => { const grade = subject as PautaSubject & Record<string, number | null>; return grade[`mac${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}`] == null && grade[`npt${trimester === "I" ? "1" : trimester === "II" ? "2" : "3"}`] == null; }) ? "S.E.A." : ""}</td><td className="px-3 py-2 text-center">{studentIndex + 1}</td></> : <>{student.subjects.map((subject) => <td key={subject.disciplina} className="px-3 py-2 text-center font-semibold">{subject.mfd ?? "—"}{subject.admitidoExame && <div className="text-[10px] font-normal text-primary">{subject.examePendente ? "Exame pendente" : "Admitido a exame"}</div>}</td>)}<td className="px-3 py-2 text-center">{student.negativeCount}</td><td className="px-3 py-2 text-center"><Badge variant={student.situation === "TRANSITA" || student.situation === "CONCLUIDO" ? "default" : "secondary"}>{situationLabels[student.situation] ?? student.situation}</Badge></td>{data.matrix!.classe === 13 && <td className="px-3 py-2 text-center font-semibold">{student.cfc ?? "—"}</td>}</>}
        </tr>)}</tbody></table></div>
        <p className="mt-3 text-xs text-muted-foreground">Os alunos inactivos são mantidos na ordem oficial, identificados como inactivos. Os valores intermédios usam duas casas decimais; MFD e CFC são arredondadas à unidade.</p>
      </CardContent></Card>
      {pdfPreviewUrl && <Card><CardHeader className="flex flex-row items-center justify-between gap-3"><div><CardTitle>Pré-visualização PDF</CardTitle><CardDescription>Pré-visualização do documento com o estilo de impressão da secção Documentos.</CardDescription></div><a href={pdfPreviewUrl} download={`pauta-${reportType.toLowerCase()}-${turma?.name.replace(/[^\\p{L}\\p{N}-]+/gu, "-") ?? "turma"}.pdf`} className="inline-flex h-9 items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted"><ArrowDownToLine className="size-4" /> Descarregar PDF</a></CardHeader><CardContent><iframe title="Pré-visualização da pauta" src={pdfPreviewUrl} className="h-[65vh] min-h-96 w-full rounded-lg border bg-muted/20" /></CardContent></Card>}
    </>}
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
  </div>;
}
