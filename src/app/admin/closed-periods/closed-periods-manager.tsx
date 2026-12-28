"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Clock3, LockKeyhole, LockOpen, RotateCcw, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getMonthlyCoordinationPeriods, getWeeklyCoordinationPeriods, formatPeriodDate, getPeriodLabel } from "@/lib/weekly-coordination";

type ClosedPeriod = {
  id: string;
  weekStart: string;
  weekEnd: string;
  closedAt: string;
  closedBy: { id: string; name: string | null; email: string };
  reason: string | null;
};

type WeeklyPeriodWithStatus = {
  start: Date;
  end: Date;
  key: string;
  isClosed: boolean;
  closedInfo?: ClosedPeriod;
};

type Turma = { id: string; name: string; educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null };
type GradeClosure = { id: string; turmaId: string; periodType: "MONTHLY" | "TRIMESTER"; periodKey: string; assessmentType: "AC1" | "AC2" | "NPP" | "NPT"; closedAt: string; reason: string | null };
type MonthlyClosure = {
  id: string;
  turmaId: string;
  periodStart: string;
  periodEnd: string;
  closedAt: string;
  reason: string | null;
  turma: Turma;
  closedBy: { id: string; name: string | null; email: string };
};
type AcademicYearClosure = { closedAt: string; closedBy: { name: string | null; email: string }; reason: string | null };

function getAvailableMonthlyPeriods(academicYear: string) {
  const startYear = Number(academicYear.slice(0, 4));
  return [startYear, startYear + 1]
    .flatMap((year) => getMonthlyCoordinationPeriods(year))
    .filter((period) => period.start <= new Date())
    .sort((a, b) => b.start.getTime() - a.start.getTime());
}

export function ClosedPeriodsManager({ academicYear }: { academicYear: string }) {
  const [weeklyPeriods, setWeeklyPeriods] = useState<WeeklyPeriodWithStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [expandedPeriod, setExpandedPeriod] = useState<string | null>(null);
  const [closeReason, setCloseReason] = useState("");
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [monthlyClosures, setMonthlyClosures] = useState<MonthlyClosure[]>([]);
  const [gradeClosures, setGradeClosures] = useState<GradeClosure[]>([]);
  const monthlyPeriods = getAvailableMonthlyPeriods(academicYear);
  const [selectedMonthKey, setSelectedMonthKey] = useState(() => monthlyPeriods[0]?.key ?? "");
  const [selectedTurmaId, setSelectedTurmaId] = useState("");
  const [monthlyCloseReason, setMonthlyCloseReason] = useState("");
  const [gradeClosurePeriodType, setGradeClosurePeriodType] = useState<"MONTHLY" | "TRIMESTER">("MONTHLY");
  const [gradeClosurePeriodKeys, setGradeClosurePeriodKeys] = useState<string[]>(() => monthlyPeriods[0] ? [formatPeriodDate(monthlyPeriods[0].start).slice(0, 7)] : []);
  const [gradeClosureTurmaIds, setGradeClosureTurmaIds] = useState<string[]>([]);
  const [gradeClosureAssessmentTypes, setGradeClosureAssessmentTypes] = useState<Array<"AC1" | "AC2" | "NPP" | "NPT">>(["AC1"]);
  const [gradeClosureReason, setGradeClosureReason] = useState("");
  const [academicYearClosure, setAcademicYearClosure] = useState<AcademicYearClosure | null>(null);
  const [confirmYearChange, setConfirmYearChange] = useState(false);

  const loadPeriods = useCallback(async (preserveMessage = false) => {
    setLoading(true);
    if (!preserveMessage) setMessage("");
    try {
      const response = await fetch("/api/admin/closed-periods");
      if (!response.ok) throw new Error("Não foi possível carregar os períodos.");
      const data = await response.json();
      setTurmas(data.turmas ?? []);
      setMonthlyClosures(data.monthlyClosures ?? []);
      setGradeClosures(data.gradeClosures ?? []);
      setAcademicYearClosure(data.academicYearClosure ?? null);
      
      const closedPeriodsMap = new Map<string, ClosedPeriod>(
        data.closedPeriods.map((p: ClosedPeriod) => [
          `${formatPeriodDate(new Date(p.weekStart))}|${formatPeriodDate(new Date(p.weekEnd))}`,
          p,
        ])
      );

      const allPeriods = getWeeklyCoordinationPeriods(Number(academicYear.slice(0, 4))).map((period) => {
        const key = `${formatPeriodDate(period.start)}|${formatPeriodDate(period.end)}`;
        const closedInfo = closedPeriodsMap.get(key);
        return {
          ...period,
          isClosed: !!closedInfo,
          closedInfo,
        };
      });

      setWeeklyPeriods(allPeriods);
      setAction("idle");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erro ao carregar períodos.");
      setAction("error");
    } finally {
      setLoading(false);
    }
  }, [academicYear]);

  useEffect(() => {
    Promise.resolve().then(() => loadPeriods());
  }, [loadPeriods]);

  async function handleTogglePeriod(period: WeeklyPeriodWithStatus) {
    if (period.isClosed) {
      await handleOpenPeriod(period);
    } else {
      setExpandedPeriod(formatPeriodDate(period.start));
      setCloseReason("");
    }
  }

  async function handleClosePeriod(period: WeeklyPeriodWithStatus) {
    setAction("saving");
    setMessage("");

    try {
      const response = await fetch("/api/admin/closed-periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "close",
          weekStart: period.start.toISOString(),
          weekEnd: period.end.toISOString(),
          reason: closeReason || null,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível fechar o período.");
      }

      setAction("success");
      setMessage(`Período de ${formatPeriodDate(period.start)} fechado com sucesso.`);
      setExpandedPeriod(null);
      setCloseReason("");
      void loadPeriods(true);
    } catch (error) {
      setAction("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  async function handleOpenPeriod(period: WeeklyPeriodWithStatus) {
    setAction("saving");
    setMessage("");

    try {
      const response = await fetch("/api/admin/closed-periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "open",
          weekStart: period.start.toISOString(),
          weekEnd: period.end.toISOString(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível reabrir o período.");
      }

      setAction("success");
      setMessage(`Período de ${formatPeriodDate(period.start)} reaberto com sucesso.`);
      void loadPeriods(true);
    } catch (error) {
      setAction("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  async function toggleMonthlyClosure(closure?: MonthlyClosure) {
    const turmaId = closure?.turmaId ?? selectedTurmaId;
    const periodKey = closure
      ? `${formatPeriodDate(new Date(closure.periodStart))}|${formatPeriodDate(new Date(closure.periodEnd))}`
      : selectedMonthKey;
    if (!turmaId || !periodKey) return;
    setAction("saving");
    setMessage("");
    try {
      const response = await fetch("/api/admin/closed-periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: closure ? "openTurmaMonth" : "closeTurmaMonth",
          turmaId,
          periodKey,
          reason: closure ? undefined : monthlyCloseReason || null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o fecho mensal.");
      const month = monthlyPeriods.find((period) => period.key === periodKey);
      const turmaName = turmas.find((turma) => turma.id === turmaId)?.name ?? closure?.turma.name ?? "turma";
      setAction("success");
      setMessage(closure ? `Período mensal reaberto para ${turmaName}.` : `Período mensal fechado para ${turmaName}.`);
      setMonthlyCloseReason("");
      await loadPeriods(true);
      if (!month) setSelectedMonthKey(periodKey);
    } catch (error) {
      setAction("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  async function toggleAcademicYearClosure() {
    setAction("saving");
    setMessage("");
    try {
      const response = await fetch("/api/admin/closed-periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: academicYearClosure ? "openAcademicYear" : "closeAcademicYear" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o estado do ano lectivo.");
      setAcademicYearClosure(data.academicYearClosure ?? null);
      setConfirmYearChange(false);
      setAction("success");
      setMessage(academicYearClosure
        ? `O ano lectivo ${academicYear} foi reaberto.`
        : `O ano lectivo ${academicYear} foi fechado. Não será possível registar ou alterar dados nas suas turmas.`);
      await loadPeriods(true);
    } catch (error) {
      setAction("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  if (loading) {
    return (
      <div className="grid gap-6" role="status" aria-label="A carregar períodos">
        <Card>
          <CardHeader className="gap-3">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-7 w-64 max-w-full" />
            <Skeleton className="h-4 w-full max-w-xl" />
          </CardHeader>
          <CardContent className="grid gap-2">
            {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-16 w-full" />)}
          </CardContent>
        </Card>
        <Card><CardHeader><Skeleton className="h-7 w-56" /><Skeleton className="h-4 w-full max-w-2xl" /></CardHeader><CardContent><Skeleton className="h-28 w-full" /></CardContent></Card>
      </div>
    );
  }

  const today = new Date();
  const closedCount = weeklyPeriods.filter((period) => period.isClosed).length;
  const openCount = weeklyPeriods.length - closedCount;
  const selectedMonthlyClosures = monthlyClosures.filter((closure) =>
    `${formatPeriodDate(new Date(closure.periodStart))}|${formatPeriodDate(new Date(closure.periodEnd))}` === selectedMonthKey
  );
  const selectedMonthIsClosed = selectedMonthlyClosures.some((closure) => closure.turmaId === selectedTurmaId);
  const availableGradeClosureTypes: Array<"AC1" | "AC2" | "NPP" | "NPT"> = gradeClosurePeriodType === "MONTHLY"
    ? ["AC1"]
    : gradeClosureTurmaIds.length
      ? (["AC2", "NPP", "NPT"] as const).filter((assessmentType) => {
        const selectedTurmas = turmas.filter((turma) => gradeClosureTurmaIds.includes(turma.id));
        return selectedTurmas.length === gradeClosureTurmaIds.length && selectedTurmas.every((turma) =>
          assessmentType === "NPT" || assessmentType === "AC2" && turma.educationType === "ENSINO_GERAL" || assessmentType === "NPP" && turma.educationType === "ENSINO_TECNICO");
      })
      : [];
  const effectiveGradeClosureAssessmentTypes = gradeClosureAssessmentTypes.filter((value) => availableGradeClosureTypes.includes(value));
  const selectedGradeClosureRecords = gradeClosures.filter((closure) => closure.periodType === gradeClosurePeriodType && gradeClosurePeriodKeys.includes(closure.periodKey));

  function toggleSelection<T extends string>(current: T[], value: T): T[] {
    return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  }

  async function changeGradeClosures(actionName: "closeGradePeriods" | "openGradePeriods", closure?: GradeClosure) {
    const turmaIds = closure ? [closure.turmaId] : gradeClosureTurmaIds;
    const periodKeys = closure ? [closure.periodKey] : gradeClosurePeriodKeys;
    const assessmentTypes = closure ? [closure.assessmentType] : effectiveGradeClosureAssessmentTypes;
    if (!turmaIds.length || !periodKeys.length || !assessmentTypes.length) return;
    setAction("saving"); setMessage("");
    try {
      const response = await fetch("/api/admin/closed-periods", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: actionName, turmaIds, periodType: closure?.periodType ?? gradeClosurePeriodType, periodKeys, assessmentTypes, reason: actionName === "closeGradePeriods" ? gradeClosureReason || null : undefined }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível actualizar os fechos das notas.");
      setAction("success");
      setMessage(actionName === "closeGradePeriods" ? `${result.changed} fecho(s) de notas criado(s).` : `${result.changed} fecho(s) de notas reaberto(s).`);
      setGradeClosureReason("");
      await loadPeriods(true);
    } catch (error) {
      setAction("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível actualizar os fechos das notas.");
    }
  }

  return (
    <div className="grid gap-6">
      <Card className={academicYearClosure ? "border-destructive/30 bg-destructive/5" : "border-primary/20 bg-primary/5"}>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className={`mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg ${academicYearClosure ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}><LockKeyhole className="size-5" /></span>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">Ano lectivo {academicYear}</h2><Badge variant={academicYearClosure ? "destructive" : "secondary"}>{academicYearClosure ? "Fechado" : "Aberto"}</Badge></div>
              <p className="text-sm text-muted-foreground">{academicYearClosure ? `Fechado por ${academicYearClosure.closedBy.name || academicYearClosure.closedBy.email}. As operações de escrita nas turmas estão bloqueadas.` : "Fechar o ano bloqueia a criação, edição e eliminação de dados nas turmas deste ano."}</p>
            </div>
          </div>
          <Button type="button" variant={academicYearClosure ? "outline" : "destructive"} className="w-full sm:w-auto" onClick={() => setConfirmYearChange(true)} disabled={action === "saving"}>
            {academicYearClosure ? <LockOpen /> : <LockKeyhole />}{academicYearClosure ? "Reabrir ano lectivo" : "Fechar ano lectivo"}
          </Button>
        </CardContent>
      </Card>

      {message && (
        <Card className={action === "error" ? "border-destructive/30 bg-destructive/5" : "border-primary/20 bg-primary/5"} role={action === "error" ? "alert" : "status"}>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className={action === "error" ? "text-sm text-destructive" : "text-sm text-primary"}>{message}</p>
            {action === "error" && <Button variant="outline" size="sm" onClick={() => void loadPeriods()}><RotateCcw /> Tentar novamente</Button>}
          </CardContent>
        </Card>
      )}

      <Card className="gap-0 border-primary/20 bg-gradient-to-br from-muted/70 via-muted/40 to-card py-0 shadow-sm">
        <CardHeader className="gap-4 border-b bg-transparent py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid gap-1">
            <Badge variant="outline" className="w-fit gap-1.5"><CalendarDays /> Períodos semanais</Badge>
            <CardTitle className="pt-1 text-xl">Gestão dos períodos semanais</CardTitle>
            <CardDescription>Feche períodos para impedir alterações e reabra-os quando necessário.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="h-7 gap-1.5 px-2.5"><Clock3 /> {openCount} abertos</Badge>
            <Badge variant="destructive" className="h-7 gap-1.5 px-2.5"><ShieldCheck /> {closedCount} fechados</Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-2 pt-3 pb-3">
          {weeklyPeriods.length ? weeklyPeriods.map((period) => {
            const startStr = formatPeriodDate(period.start);
            const endStr = formatPeriodDate(period.end);
            const isExpanded = expandedPeriod === startStr;
            const isPast = period.end < today;
            const closedBy = period.closedInfo?.closedBy.name || period.closedInfo?.closedBy.email;

            return (
              <Card key={startStr} className="gap-0 overflow-hidden py-0 shadow-none">
                <CardContent className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg ${period.isClosed ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`} aria-hidden="true">
                      {period.isClosed ? <LockKeyhole className="size-4" /> : <CalendarDays className="size-4" />}
                    </span>
                    <div className="grid min-w-0 gap-1">
                      <p className="font-medium">{startStr} até {endStr}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={period.isClosed ? "destructive" : isPast ? "outline" : "secondary"}>
                          {period.isClosed ? "Fechado" : isPast ? "Passado · aberto" : "Aberto"}
                        </Badge>
                        {closedBy && <span className="text-xs text-muted-foreground">Fechado por {closedBy}</span>}
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant={period.isClosed ? "outline" : "destructive"}
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={() => void handleTogglePeriod(period)}
                    disabled={action === "saving"}
                  >
                    {action === "saving" ? <Spinner /> : period.isClosed ? <LockOpen /> : <LockKeyhole />}
                    {period.isClosed ? "Reabrir período" : "Fechar período"}
                  </Button>
                </CardContent>

                {isExpanded && !period.isClosed && (
                  <div className="grid gap-2 border-t bg-muted/30 p-3">
                    <div className="grid gap-2">
                      <Label htmlFor={`weekly-close-reason-${startStr}`}>Motivo do encerramento <span className="font-normal text-muted-foreground">(opcional)</span></Label>
                      <Textarea
                        id={`weekly-close-reason-${startStr}`}
                        value={closeReason}
                        onChange={(event) => setCloseReason(event.target.value)}
                        placeholder="Ex.: Fim do período letivo"
                        rows={3}
                      />
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                      <Button type="button" variant="outline" onClick={() => { setExpandedPeriod(null); setCloseReason(""); }} disabled={action === "saving"}>
                        Cancelar
                      </Button>
                      <Button type="button" variant="destructive" onClick={() => void handleClosePeriod(period)} disabled={action === "saving"}>
                        {action === "saving" && <Spinner />}
                        Confirmar encerramento
                      </Button>
                    </div>
                  </div>
                )}

                {period.isClosed && period.closedInfo?.reason && (
                  <CardContent className="border-t bg-muted/20 pt-3 pb-4">
                    <p className="break-words text-sm text-muted-foreground"><span className="font-medium text-foreground">Motivo:</span> {period.closedInfo.reason}</p>
                  </CardContent>
                )}
              </Card>
            );
          }) : (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Não existem períodos semanais para apresentar.</p>
          )}
        </CardContent>
      </Card>

      <Card className="gap-0 border-primary/20 bg-gradient-to-br from-muted/70 via-muted/40 to-card py-0 shadow-sm">
        <CardHeader className="gap-3 border-b bg-transparent py-4">
          <Badge variant="outline" className="w-fit gap-1.5"><CalendarDays /> Gestão mensal</Badge>
          <CardTitle className="text-xl">Fecho mensal por turma</CardTitle>
          <CardDescription>Quando fecha um mês, os professores deixam de poder alterar faltas, justificações, notas, observações ou relatórios semanais dos períodos inteiramente incluídos nesse mês.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 pt-5 pb-5">
          <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div className="grid gap-2">
              <Label htmlFor="closed-period-month">Mês</Label>
              <Select value={selectedMonthKey || null} onValueChange={(value) => setSelectedMonthKey(value ?? "")}>
                <SelectTrigger id="closed-period-month" className="h-10 w-full"><SelectValue placeholder="Selecione um mês" /></SelectTrigger>
                <SelectContent>
                  {monthlyPeriods.map((period) => <SelectItem key={period.key} value={period.key}>{getPeriodLabel(period)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="closed-period-turma">Turma</Label>
              <Select value={selectedTurmaId || null} onValueChange={(value) => setSelectedTurmaId(value ?? "")}>
                <SelectTrigger id="closed-period-turma" className="h-10 w-full"><SelectValue placeholder="Selecione uma turma" /></SelectTrigger>
                <SelectContent>
                  {turmas.map((turma) => <SelectItem key={turma.id} value={turma.id}>{turma.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="destructive"
              className="h-10 sm:col-span-2 lg:col-span-1"
              onClick={() => void toggleMonthlyClosure()}
              disabled={action === "saving" || !selectedTurmaId || !selectedMonthKey || selectedMonthIsClosed}
            >
              {action === "saving" ? <Spinner /> : <LockKeyhole />}
              Fechar mês para turma
            </Button>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="monthly-close-reason">Motivo do fecho <span className="font-normal text-muted-foreground">(opcional)</span></Label>
            <Textarea
              id="monthly-close-reason"
              value={monthlyCloseReason}
              onChange={(event) => setMonthlyCloseReason(event.target.value)}
              placeholder="Ex.: Relatórios mensais enviados"
              rows={2}
            />
          </div>

          <div className="grid gap-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Turmas fechadas no mês selecionado</h3>
              <Badge variant="secondary">{selectedMonthlyClosures.length} turma(s)</Badge>
            </div>
            {selectedMonthlyClosures.length ? (
              <div className="grid gap-2">
                {selectedMonthlyClosures.map((closure) => (
                  <Card key={closure.id} className="gap-0 border-destructive/20 bg-destructive/[0.03] py-0 shadow-none">
                    <CardContent className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive" aria-hidden="true"><LockKeyhole className="size-4" /></span>
                        <div className="grid min-w-0 gap-1">
                          <p className="font-medium">{closure.turma.name}</p>
                          <p className="break-words text-xs text-muted-foreground">
                            Fechado por {closure.closedBy.name || closure.closedBy.email}{closure.reason ? ` · ${closure.reason}` : ""}
                          </p>
                        </div>
                      </div>
                      <Button type="button" variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => void toggleMonthlyClosure(closure)} disabled={action === "saving"}>
                        {action === "saving" ? <Spinner /> : <LockOpen />} Reabrir turma
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">Ainda não há turmas fechadas para este mês.</p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="gap-0 border-destructive/20 bg-gradient-to-br from-destructive/[0.04] via-muted/40 to-card py-0 shadow-sm">
        <CardHeader className="gap-3 border-b bg-transparent py-4">
          <Badge variant="outline" className="w-fit gap-1.5"><LockKeyhole /> Fecho de avaliações</Badge>
          <CardTitle className="text-xl">Fechar tipos de notas por período</CardTitle>
          <CardDescription>Selecione uma ou mais turmas, períodos e tipos de avaliação. O fecho mensal afecta AC1 nos períodos semanais daquele mês; AC2, NPP e NPT são fechados por trimestre.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 pt-5 pb-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 rounded-lg border p-3 text-sm"><input type="radio" name="grade-closure-period-type" checked={gradeClosurePeriodType === "MONTHLY"} disabled={action === "saving" || Boolean(academicYearClosure)} onChange={() => { setGradeClosurePeriodType("MONTHLY"); setGradeClosurePeriodKeys(monthlyPeriods[0] ? [formatPeriodDate(monthlyPeriods[0].start).slice(0, 7)] : []); setGradeClosureAssessmentTypes(["AC1"]); }} />Fecho mensal · notas AC1 semanais</label>
            <label className="flex items-center gap-2 rounded-lg border p-3 text-sm"><input type="radio" name="grade-closure-period-type" checked={gradeClosurePeriodType === "TRIMESTER"} disabled={action === "saving" || Boolean(academicYearClosure)} onChange={() => { setGradeClosurePeriodType("TRIMESTER"); setGradeClosurePeriodKeys(["I"]); setGradeClosureAssessmentTypes(["AC2", "NPP", "NPT"]); }} />Fecho trimestral · AC2, NPP ou NPT</label>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <fieldset className="grid content-start gap-2 rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">{gradeClosurePeriodType === "MONTHLY" ? "Meses" : "Trimestres"}</legend>
              <div className="grid max-h-56 gap-2 overflow-y-auto">
                {gradeClosurePeriodType === "MONTHLY" ? monthlyPeriods.map((period) => {
                  const key = formatPeriodDate(period.start).slice(0, 7);
                  const selected = gradeClosurePeriodKeys.includes(key);
                  return <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected} disabled={action === "saving" || Boolean(academicYearClosure)} onChange={() => setGradeClosurePeriodKeys((current) => toggleSelection(current, key))} />{getPeriodLabel(period)}</label>;
                }) : (["I", "II", "III"] as const).map((value) => <label key={value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={gradeClosurePeriodKeys.includes(value)} disabled={action === "saving" || Boolean(academicYearClosure)} onChange={() => setGradeClosurePeriodKeys((current) => toggleSelection(current, value))} />{value} trimestre</label>)}
              </div>
            </fieldset>

            <fieldset className="grid content-start gap-2 rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">Turmas</legend>
              <div className="mb-1 flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={action === "saving" || Boolean(academicYearClosure) || !turmas.length} onClick={() => setGradeClosureTurmaIds(turmas.map(({ id }) => id))}>Seleccionar todas</Button><Button type="button" size="sm" variant="ghost" disabled={action === "saving" || Boolean(academicYearClosure)} onClick={() => setGradeClosureTurmaIds([])}>Limpar</Button></div>
              <div className="grid max-h-56 gap-2 overflow-y-auto">
                {turmas.map((turma) => <label key={turma.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={gradeClosureTurmaIds.includes(turma.id)} disabled={action === "saving" || Boolean(academicYearClosure)} onChange={() => setGradeClosureTurmaIds((current) => toggleSelection(current, turma.id))} /><span>{turma.name}</span><span className="text-xs text-muted-foreground">{turma.educationType === "ENSINO_GERAL" ? "Geral" : turma.educationType === "ENSINO_TECNICO" ? "Técnico" : "Sem tipo"}</span></label>)}
              </div>
            </fieldset>

            <fieldset className="grid content-start gap-2 rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">Tipos de notas</legend>
              {gradeClosurePeriodType === "MONTHLY" ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={effectiveGradeClosureAssessmentTypes.includes("AC1")} disabled /><span><strong>AC1</strong><span className="block text-xs text-muted-foreground">Avaliações semanais dentro dos meses seleccionados</span></span></label> : availableGradeClosureTypes.length ? availableGradeClosureTypes.map((assessment) => <label key={assessment} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={effectiveGradeClosureAssessmentTypes.includes(assessment)} disabled={action === "saving" || Boolean(academicYearClosure)} onChange={() => setGradeClosureAssessmentTypes((current) => toggleSelection(current, assessment))} /><span><strong>{assessment}</strong>{assessment === "AC2" && <span className="block text-xs text-muted-foreground">Ensino Geral</span>}{assessment === "NPP" && <span className="block text-xs text-muted-foreground">Ensino Técnico</span>}{assessment === "NPT" && <span className="block text-xs text-muted-foreground">Ensino Geral e Técnico</span>}</span></label>) : <p className="text-sm text-muted-foreground">Seleccione uma ou mais turmas para ver os tipos de nota compatíveis. AC2 aplica-se ao Ensino Geral, NPP ao Ensino Técnico e NPT a ambos.</p>}
            </fieldset>
          </div>

          <div className="grid gap-2"><Label htmlFor="grade-closure-reason">Motivo do fecho <span className="font-normal text-muted-foreground">(opcional)</span></Label><Textarea id="grade-closure-reason" value={gradeClosureReason} disabled={Boolean(academicYearClosure)} onChange={(event) => setGradeClosureReason(event.target.value)} placeholder="Ex.: Classificações confirmadas pelo conselho" rows={2} /></div>
          <Button type="button" variant="destructive" className="w-fit" disabled={action === "saving" || Boolean(academicYearClosure) || !gradeClosureTurmaIds.length || !gradeClosurePeriodKeys.length || !effectiveGradeClosureAssessmentTypes.length} onClick={() => void changeGradeClosures("closeGradePeriods")}><LockKeyhole /> Fechar avaliações seleccionadas ({gradeClosureTurmaIds.length * gradeClosurePeriodKeys.length * effectiveGradeClosureAssessmentTypes.length})</Button>

          <div className="grid gap-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Fechos de avaliações seleccionados</h3><Badge variant="secondary">{selectedGradeClosureRecords.length} fecho(s)</Badge></div>
            {selectedGradeClosureRecords.length ? <div className="grid gap-2">{selectedGradeClosureRecords.map((closure) => <Card key={closure.id} className="gap-0 border-destructive/20 bg-destructive/[0.03] py-0 shadow-none"><CardContent className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"><div className="grid gap-1"><p className="font-medium">{turmas.find((turma) => turma.id === closure.turmaId)?.name ?? closure.turmaId} · {closure.periodType === "MONTHLY" ? closure.periodKey : `${closure.periodKey} trimestre`} · {closure.assessmentType}</p>{closure.reason && <p className="text-xs text-muted-foreground">{closure.reason}</p>}</div><Button type="button" size="sm" variant="outline" disabled={action === "saving" || Boolean(academicYearClosure)} onClick={() => void changeGradeClosures("openGradePeriods", closure)}><LockOpen /> Reabrir</Button></CardContent></Card>)}</div> : <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">Não existem fechos para a selecção actual.</p>}
          </div>
        </CardContent>
      </Card>

      <Dialog open={confirmYearChange} onOpenChange={setConfirmYearChange}>
        <DialogContent>
          <DialogCloseButton />
          <DialogHeader>
            <DialogTitle>{academicYearClosure ? "Reabrir ano lectivo?" : "Fechar ano lectivo?"}</DialogTitle>
            <DialogDescription>{academicYearClosure
              ? `Reabrir ${academicYear} permitirá novamente registar e alterar dados nas turmas deste ano.`
              : `Fechar ${academicYear} bloqueará a criação, edição e eliminação de dados em todas as turmas deste ano. Os dados existentes serão preservados e continuarão disponíveis para consulta.`}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmYearChange(false)} disabled={action === "saving"}>Cancelar</Button>
            <Button type="button" variant={academicYearClosure ? "default" : "destructive"} onClick={() => void toggleAcademicYearClosure()} disabled={action === "saving"}>
              {action === "saving" && <Spinner />}{academicYearClosure ? "Reabrir ano" : "Fechar ano"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
