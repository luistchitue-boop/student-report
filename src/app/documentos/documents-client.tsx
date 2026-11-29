"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ChevronRight, FileText, FolderOpen, Search, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { turmaDocuments, type TurmaDocumentType } from "@/lib/turma-documents";

type Turma = { id: string; name: string; studentCount: number };

function normalized(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
}

export function DocumentsClient({ turmas }: { turmas: Turma[] }) {
  const [selected, setSelected] = useState<Turma | null>(null);
  const [turmaQuery, setTurmaQuery] = useState("");
  const [documentQuery, setDocumentQuery] = useState("");
  const [preview, setPreview] = useState<{ url: string; type: TurmaDocumentType; title: string } | null>(null);
  const [loading, setLoading] = useState<TurmaDocumentType | null>(null);
  const [error, setError] = useState("");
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
    setError("");
    setDocumentQuery("");
  }

  async function openDocument(document: (typeof turmaDocuments)[number]) {
    if (!selected) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(document.id);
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
          <span className="grid min-w-0 flex-1 gap-1"><span className="truncate font-semibold">{turma.name}</span><span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="size-3.5" /> {turma.studentCount} {turma.studentCount === 1 ? "aluno ativo" : "alunos ativos"}</span></span>
          <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-1 group-hover:text-primary" />
        </button>)}
      </div> : <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{turmas.length ? "Nenhuma turma corresponde à pesquisa." : "Ainda não existem turmas nesta escola."}</div>}

      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent className="flex max-h-[90svh] flex-col overflow-hidden sm:max-w-3xl">
          <DialogCloseButton />
          <DialogHeader className="pr-8"><DialogTitle>Documentos · {selected?.name}</DialogTitle><DialogDescription>Pesquise e selecione um documento para pré-visualizar e imprimir. Os documentos usam os alunos ativos da turma.</DialogDescription></DialogHeader>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="pl-9" value={documentQuery} onChange={(event) => setDocumentQuery(event.target.value)} placeholder="Pesquisar documento" aria-label="Pesquisar documento" /></div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            <div className="grid gap-2" aria-label="Documentos disponíveis">
              {matchingDocuments.map((document) => <button key={document.id} type="button" onClick={() => void openDocument(document)} disabled={loading !== null} className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left transition hover:border-primary/40 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FileText className="size-5" /></span>
                <span className="grid min-w-0 flex-1 gap-1"><span className="text-sm font-semibold">{document.title}</span><span className="text-xs text-muted-foreground">{document.description}</span></span>
                <span className="text-xs text-muted-foreground">{loading === document.id ? "A gerar…" : "PDF"}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>)}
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