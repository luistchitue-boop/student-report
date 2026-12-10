"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, CheckCircle2, ChevronRight, FileSpreadsheet, FileText, FolderOpen, Search, Upload, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { turmaDocuments, type TurmaDocumentType } from "@/lib/turma-documents";

type Turma = { id: string; name: string; studentCount: number; hasSavedOrder: boolean };
type RosterReview = { matched: Array<{ id: string; name: string }>; missing: Array<{ id: string; name: string }>; ignored: Array<{ id: string; name: string }>; ignoredLines: string[]; conflicts: string[]; unknown: string[] };

function normalized(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
}

export function DocumentsClient({ turmas, canSetRosterOrder }: { turmas: Turma[]; canSetRosterOrder: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Turma | null>(null);
  const [turmaQuery, setTurmaQuery] = useState("");
  const [documentQuery, setDocumentQuery] = useState("");
  const [preview, setPreview] = useState<{ url: string; type: TurmaDocumentType; title: string } | null>(null);
  const [loading, setLoading] = useState<TurmaDocumentType | null>(null);
  const [xlsxLoading, setXlsxLoading] = useState<TurmaDocumentType | null>(null);
  const [error, setError] = useState("");
  const [rosterReview, setRosterReview] = useState<RosterReview | null>(null);
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterStatus, setRosterStatus] = useState("");
  const pdfInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const matchingTurmas = turmas.filter((turma) => normalized(turma.name).includes(normalized(turmaQuery)));
  const matchingDocuments = turmaDocuments.filter((document) => normalized(`${document.title} ${document.description}`).includes(normalized(documentQuery)));

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  useEffect(() => () => request.current?.abort(), []);

  function closeDialog() {
    request.current?.abort();
    request.current = null;
    setSelected(null);
    setPreview(null);
    setLoading(null);
    setXlsxLoading(null);
    setError("");
    setDocumentQuery("");
    setRosterReview(null);
    setRosterBusy(false);
    setRosterStatus("");
  }

  async function uploadRoster(file?: File) {
    if (!canSetRosterOrder || !selected || !file) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRosterBusy(true);
    setRosterReview(null);
    setRosterStatus("");
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(`/api/turmas/${encodeURIComponent(selected.id)}/roster-order/pdf`, { method: "POST", body, signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível ler o PDF.");
      if (!controller.signal.aborted) setRosterReview(data as RosterReview);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível ler o PDF.");
    } finally {
      if (!controller.signal.aborted) { setRosterBusy(false); request.current = null; }
    }
  }

  async function saveRoster() {
    if (!canSetRosterOrder || !selected || !rosterReview || rosterReview.missing.length || rosterReview.conflicts.length || rosterReview.unknown.length) return;
    const controller = new AbortController();
    request.current = controller;
    setRosterBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/turmas/${encodeURIComponent(selected.id)}/roster-order`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ studentIds: rosterReview.matched.map((student) => student.id) }), signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível guardar a ordem.");
      if (!controller.signal.aborted) { setRosterStatus(`Ordem guardada para ${data.ordered} aluno(s). Gere novamente os documentos para a aplicar.`); setRosterReview(null); setPreview(null); router.refresh(); }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível guardar a ordem.");
    } finally {
      if (!controller.signal.aborted) { setRosterBusy(false); request.current = null; }
    }
  }

  async function openDocument(document: (typeof turmaDocuments)[number]) {
    if (!selected) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(document.id);
    setXlsxLoading(null);
    setError("");
    setPreview(null);
    try {
      const params = new URLSearchParams({ turmaId: selected.id, type: document.id });
      const response = await fetch(`/api/documentos?${params}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Não foi possível gerar o documento.");
      }
      const blob = await response.blob();
      if (!controller.signal.aborted) setPreview({ url: URL.createObjectURL(blob), type: document.id, title: document.title });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível gerar o documento.");
    } finally {
      if (!controller.signal.aborted) { setLoading(null); request.current = null; }
    }
  }

  async function downloadSpreadsheet(item: (typeof turmaDocuments)[number]) {
    if (!selected) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(null);
    setXlsxLoading(item.id);
    setError("");
    try {
      const params = new URLSearchParams({ turmaId: selected.id, type: item.id, format: "xlsx" });
      const response = await fetch(`/api/documentos?${params}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Não foi possível gerar a folha de cálculo.");
      }
      const blob = await response.blob();
      if (!controller.signal.aborted) {
        const url = URL.createObjectURL(blob);
        const anchor = window.document.createElement("a");
        anchor.href = url;
        anchor.download = `${item.id}.xlsx`;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível gerar a folha de cálculo.");
    } finally {
      if (!controller.signal.aborted) { setXlsxLoading(null); request.current = null; }
    }
  }

  return (
    <section className="space-y-5" aria-labelledby="documents-turmas-heading">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2"><h2 id="documents-turmas-heading" className="text-lg font-semibold">Escolha uma turma</h2><Badge variant="secondary">{matchingTurmas.length}</Badge></div>
          <p className="text-sm text-muted-foreground">Selecione uma turma para consultar os documentos disponíveis.</p>
        </div>
        <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" type="search" value={turmaQuery} onChange={(event) => setTurmaQuery(event.target.value)} placeholder="Pesquisar turma" aria-label="Pesquisar turma" /></div>
      </div>
      {matchingTurmas.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {matchingTurmas.map((turma) => <button key={turma.id} type="button" onClick={() => setSelected(turma)} className="group flex min-h-24 items-center gap-4 rounded-xl border bg-card p-4 text-left shadow-sm transition hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FolderOpen className="size-5" /></span>
          <span className="grid min-w-0 flex-1 gap-1"><span className="truncate font-semibold">{turma.name}</span><span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="size-3.5" /> {turma.studentCount} {turma.studentCount === 1 ? "aluno ativo" : "alunos ativos"}</span>{turma.hasSavedOrder && <span className="flex items-center gap-1.5 text-xs font-medium text-primary"><CheckCircle2 className="size-3.5" aria-hidden="true" /> Ordem guardada</span>}</span>
          <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-1 group-hover:text-primary" />
        </button>)}
      </div> : <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{turmas.length ? "Nenhuma turma corresponde à pesquisa." : "Ainda não existem turmas nesta escola."}</div>}

      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent className="flex max-h-[90svh] flex-col overflow-hidden sm:max-w-3xl">
          <DialogCloseButton />
          <DialogHeader className="pr-8"><DialogTitle>Documentos · {selected?.name}</DialogTitle><DialogDescription>Pesquise e selecione um documento para pré-visualizar e imprimir. Os alunos inactivos também aparecem na ordem da turma, identificados como inactivos.</DialogDescription></DialogHeader>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="pl-9" value={documentQuery} onChange={(event) => setDocumentQuery(event.target.value)} placeholder="Pesquisar documento" aria-label="Pesquisar documento" /></div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {canSetRosterOrder && <section className="grid gap-3 rounded-xl border bg-muted/20 p-4" aria-label="Ordem dos alunos nos documentos">
              <div><h3 className="text-sm font-semibold">Ordenar alunos por PDF</h3><p className="mt-1 text-xs text-muted-foreground">Carregue um PDF com texto selecionável e os nomes completos de todos os alunos ativos, um por linha. Confira a ordem antes de guardar. PDFs digitalizados não são suportados.</p></div>
              <input ref={pdfInput} className="sr-only" type="file" accept=".pdf,application/pdf" aria-label="Selecionar PDF com a lista de alunos" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void uploadRoster(file); }} />
              <Button type="button" variant="outline" className="w-fit" disabled={rosterBusy || loading !== null} onClick={() => pdfInput.current?.click()}><Upload /> {rosterBusy ? "A processar…" : "Carregar lista em PDF"}</Button>
              {rosterStatus && <p role="status" className="text-sm text-primary">{rosterStatus}</p>}
              {rosterReview && <div className="grid gap-3">
                <p className="text-sm font-medium">Ordem identificada ({rosterReview.matched.length} aluno(s))</p>
                <ol className="max-h-48 list-decimal space-y-1 overflow-y-auto rounded-lg border bg-background py-3 pl-10 pr-3 text-sm">{rosterReview.matched.map((student) => <li key={student.id}>{student.name}</li>)}</ol>
                {rosterReview.ignored.length > 0 && <p className="text-sm text-muted-foreground">Ignorados na ordem por não estarem matriculados no PDF ou estarem inativos: {rosterReview.ignored.map((student) => student.name).join(", ")}.</p>}
                {rosterReview.ignoredLines.length > 0 && <p className="text-sm text-muted-foreground">Linhas ignoradas por terem um estado diferente de MATRICULADO: {rosterReview.ignoredLines.join("; ")}.</p>}
                {rosterReview.missing.length > 0 && <p className="text-sm text-destructive">Não encontrados: {rosterReview.missing.map((student) => student.name).join(", ")}.</p>}
                {rosterReview.conflicts.length > 0 && <p className="text-sm text-destructive">Linhas repetidas ou ambíguas: {rosterReview.conflicts.join("; ")}.</p>}
                {rosterReview.unknown.length > 0 && <p className="text-sm text-destructive">Linhas numeradas sem correspondência: {rosterReview.unknown.join("; ")}.</p>}
                {(rosterReview.missing.length > 0 || rosterReview.conflicts.length > 0 || rosterReview.unknown.length > 0) && <p className="text-xs text-muted-foreground">Corrija a lista e volte a carregá-la. A ordem anterior não foi alterada.</p>}
                <Button type="button" className="w-fit" disabled={rosterBusy || !!(rosterReview.missing.length || rosterReview.conflicts.length || rosterReview.unknown.length)} onClick={() => void saveRoster()}>Confirmar e guardar ordem</Button>
              </div>}
            </section>}
            <div className="grid gap-2" aria-label="Documentos disponíveis">
              {matchingDocuments.map((document) => <div key={document.id} className="flex items-center gap-2 rounded-xl border bg-card p-3">
                <button type="button" onClick={() => void openDocument(document)} disabled={loading !== null || xlsxLoading !== null || rosterBusy} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left transition hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="size-5" /></span>
                  <span className="grid min-w-0 flex-1 gap-1"><span className="text-sm font-semibold">{document.title}</span><span className="text-xs text-muted-foreground">{document.description}</span></span>
                  <span className="text-xs text-muted-foreground">{loading === document.id ? "A gerar…" : "PDF"}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
                <Button type="button" size="sm" variant="outline" className="shrink-0" disabled={loading !== null || xlsxLoading !== null || rosterBusy} onClick={() => void downloadSpreadsheet(document)}><FileSpreadsheet className="size-4" />{xlsxLoading === document.id ? "A gerar…" : "XLSX"}</Button>
              </div>)}
              {!matchingDocuments.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum documento corresponde à pesquisa.</p>}
            </div>
            {loading && <p role="status" className="text-sm text-muted-foreground">A preparar o documento…</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {preview && <section className="space-y-3 border-t pt-4" aria-label="Pré-visualização do documento">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{preview.title}</h3><a href={preview.url} download={`${preview.type}.pdf`} className={buttonVariants({ variant: "outline", size: "sm" })}><ArrowDownToLine className="size-4" /> Descarregar PDF</a></div>
              <iframe title={`Pré-visualização: ${preview.title}`} src={preview.url} className="h-[55vh] min-h-80 w-full rounded-xl border bg-muted/20" />
              <p className="text-xs text-muted-foreground">Se a pré-visualização não estiver disponível, descarregue o PDF para o abrir e imprimir.</p>
            </section>}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}