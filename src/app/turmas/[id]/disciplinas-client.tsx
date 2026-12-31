"use client";

import { useMemo, useState } from "react";
import { BookOpen, Check, CircleCheck, CirclePlus, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogCloseButton, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AssignedTeacher = { id: string; name: string };
export type SubjectEntry = { id: string; name: string; teachers: AssignedTeacher[] };
export type TeacherOption = AssignedTeacher;

type Props = {
  turmaId: string;
  turmaName: string;
  initialSubjects: SubjectEntry[];
  initialTeachers: TeacherOption[];
  isAdmin: boolean;
};

export function TurmaDisciplinasClient({ turmaId, turmaName, initialSubjects, initialTeachers, isAdmin }: Props) {
  const [subjects, setSubjects] = useState(initialSubjects);
  const [teachers, setTeachers] = useState(initialTeachers);
  const [newSubject, setNewSubject] = useState("");
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [draftSubject, setDraftSubject] = useState("");
  const [selectedSubject, setSelectedSubject] = useState<SubjectEntry | null>(null);
  const [teacherSearch, setTeacherSearch] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const normalizedSearch = teacherSearch.trim().toLocaleLowerCase("pt-AO");
  const filteredTeachers = useMemo(() => teachers.filter((teacher) => teacher.name.toLocaleLowerCase("pt-AO").includes(normalizedSearch)), [teachers, normalizedSearch]);

  async function refreshSubjects() {
    const response = await fetch(`/api/turmas/${turmaId}/subjects`, { cache: "no-store" });
    if (!response.ok) throw new Error("A alteração foi guardada, mas não foi possível actualizar os dados. Recarregue a página.");
    const data = await response.json();
    const nextSubjects = Array.isArray(data.subjects) ? data.subjects as SubjectEntry[] : [];
    setSubjects(nextSubjects);
    setTeachers(Array.isArray(data.teachers) ? data.teachers as TeacherOption[] : []);
    setSelectedSubject((current) => current ? nextSubjects.find((subject) => subject.id === current.id) ?? null : null);
  }

  async function runMutation(action: () => Promise<void>, successMessage: string) {
    setStatus("saving");
    setMessage("");
    try {
      await action();
      await refreshSubjects();
      setStatus("success");
      setMessage(successMessage);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Ocorreu um erro inesperado.");
    }
  }

  async function handleAddSubject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newSubject.trim();
    if (!name) return;
    await runMutation(async () => {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível criar a disciplina.");
      setNewSubject("");
    }, "Disciplina criada com sucesso.");
  }

  async function handleRemoveSubject(subject: SubjectEntry) {
    await runMutation(async () => {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: subject.name }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível remover a disciplina.");
      if (selectedSubject?.id === subject.id) setSelectedSubject(null);
    }, "Disciplina removida.");
  }

  async function handleEditSubject(subject: SubjectEntry) {
    const name = draftSubject.trim();
    if (!name) return;
    await runMutation(async () => {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ oldName: subject.name, newName: name }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível editar a disciplina.");
      setEditingSubjectId(null);
      setDraftSubject("");
    }, "Disciplina actualizada.");
  }

  async function toggleTeacher(teacher: TeacherOption) {
    if (!selectedSubject) return;
    const assigned = selectedSubject.teachers.some((item) => item.id === teacher.id);
    await runMutation(async () => {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: selectedSubject.id, teacherId: teacher.id, assigned: !assigned }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível actualizar a atribuição do docente.");
    }, assigned ? `Atribuição de ${teacher.name} removida.` : `${teacher.name} atribuído(a) à disciplina.`);
  }

  const hasAssignedTeachers = (subject: SubjectEntry) => subject.teachers.length > 0;

  return (
    <div className="grid gap-5">
      {isAdmin && <Card className="shadow-sm">
        <CardHeader><CardTitle className="text-base">Adicionar disciplina</CardTitle><CardDescription>Associe uma nova disciplina a {turmaName}.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={handleAddSubject} className="flex flex-col gap-2 sm:flex-row">
            <div className="min-w-0 flex-1"><Label htmlFor="new-subject" className="sr-only">Nome da nova disciplina</Label><Input id="new-subject" value={newSubject} onChange={(event) => setNewSubject(event.target.value)} placeholder="Nome da disciplina" maxLength={120} /></div>
            <Button type="submit" disabled={status === "saving" || !newSubject.trim()}><Plus /> Adicionar disciplina</Button>
          </form>
        </CardContent>
      </Card>}

      {subjects.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={`Disciplinas da turma ${turmaName}`}>
        {subjects.map((subject) => {
          const isEditing = editingSubjectId === subject.id;
          const assigned = hasAssignedTeachers(subject);
          return <Card key={subject.id} className="shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                {isEditing ? <form className="flex min-w-0 flex-1 gap-2" onSubmit={(event) => { event.preventDefault(); void handleEditSubject(subject); }}>
                  <Label htmlFor={`edit-subject-${subject.id}`} className="sr-only">Editar {subject.name}</Label>
                  <Input id={`edit-subject-${subject.id}`} value={draftSubject} onChange={(event) => setDraftSubject(event.target.value)} maxLength={120} autoFocus />
                  <Button type="submit" size="sm" disabled={status === "saving" || !draftSubject.trim()}>Guardar</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setEditingSubjectId(null); setDraftSubject(""); }}>Cancelar</Button>
                </form> : <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><BookOpen className="size-5" /></span>
                  <div className="min-w-0"><CardTitle className="break-words text-base">{subject.name}</CardTitle><CardDescription className="mt-1">{subject.teachers.length ? subject.teachers.map((teacher) => teacher.name).join(", ") : "Sem docente atribuído"}</CardDescription></div>
                </div>}
                <Button type="button" size="icon" variant={assigned ? "secondary" : "outline"} className={assigned ? "shrink-0 text-primary" : "shrink-0"} aria-label={`Atribuir docentes a ${subject.name}`} title={assigned ? "Docente(s) atribuído(s)" : "Sem docente atribuído"} onClick={() => { setSelectedSubject(subject); setTeacherSearch(""); setMessage(""); }}>
                  {assigned ? <CircleCheck className="size-5" /> : <CirclePlus className="size-5" />}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex items-center justify-between gap-2 border-t pt-3">
              <Badge variant={assigned ? "secondary" : "outline"} className="gap-1.5">{assigned ? <><Check className="size-3.5" /> Atribuída</> : "Sem atribuição"}</Badge>
              {isAdmin && <div className="flex gap-1">
                {!isEditing && <Button type="button" size="sm" variant="outline" onClick={() => { setEditingSubjectId(subject.id); setDraftSubject(subject.name); }} aria-label={`Editar ${subject.name}`}><Pencil /><span className="hidden sm:inline">Editar</span></Button>}
                <Button type="button" size="sm" variant="destructive" onClick={() => void handleRemoveSubject(subject)} disabled={status === "saving"} aria-label={`Remover ${subject.name}`}><Trash2 /><span className="hidden sm:inline">Remover</span></Button>
              </div>}
            </CardContent>
          </Card>;
        })}
      </div> : <Card className="border-dashed shadow-none"><CardContent className="flex flex-col items-center gap-2 py-12 text-center"><BookOpen className="size-8 text-muted-foreground" /><p className="font-medium">Nenhuma disciplina registada.</p><p className="text-sm text-muted-foreground">{isAdmin ? "Adicione disciplinas para começar a gerir esta turma." : "Ainda não foram associadas disciplinas a esta turma."}</p></CardContent></Card>}

      {message && <p className={`rounded-lg border p-3 text-sm ${status === "error" ? "border-destructive/20 bg-destructive/5 text-destructive" : "border-primary/20 bg-primary/5 text-primary"}`} role={status === "error" ? "alert" : "status"}>{message}</p>}

      <Dialog open={Boolean(selectedSubject)} onOpenChange={(open) => { if (!open && status !== "saving") setSelectedSubject(null); }}>
        <DialogContent className="max-h-[min(90dvh,48rem)] gap-4 overflow-hidden p-0 sm:max-w-xl">
          <DialogCloseButton aria-label="Fechar" />
          <DialogHeader className="border-b px-5 py-5 pr-14">
            <DialogTitle>Docentes de {selectedSubject?.name ?? "disciplina"}</DialogTitle>
            <DialogDescription>Pesquise pelo nome e marque os docentes que devem ter esta disciplina atribuída.</DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 gap-3 px-5 pb-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input autoFocus value={teacherSearch} onChange={(event) => setTeacherSearch(event.target.value)} placeholder="Pesquisar docentes..." className="pl-9" aria-label="Pesquisar docentes" />
            </div>
            {isAdmin ? <div className="max-h-80 overflow-y-auto rounded-xl border p-2" role="listbox" aria-label="Docentes disponíveis">
              {filteredTeachers.length ? filteredTeachers.map((teacher) => {
                const checked = Boolean(selectedSubject?.teachers.some((item) => item.id === teacher.id));
                const checkboxId = `assign-${selectedSubject?.id}-${teacher.id}`;
                return <label key={teacher.id} htmlFor={checkboxId} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-muted/60">
                  <Checkbox id={checkboxId} checked={checked} disabled={status === "saving"} onCheckedChange={() => { void toggleTeacher(teacher); }} />
                  <span className="min-w-0 flex-1 truncate">{teacher.name}</span>
                  {checked && <Badge variant="secondary">Atribuído</Badge>}
                </label>;
              }) : <p className="p-6 text-center text-sm text-muted-foreground">Nenhum docente encontrado.</p>}
            </div> : <div className="max-h-80 overflow-y-auto rounded-xl border p-2">
              {selectedSubject?.teachers.length ? selectedSubject.teachers.map((teacher) => <div key={teacher.id} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm"><Check className="size-4 text-primary" /><span>{teacher.name}</span></div>) : <p className="p-6 text-center text-sm text-muted-foreground">Nenhum docente atribuído.</p>}
            </div>}
            {message && <p className={`rounded-lg border p-3 text-sm ${status === "error" ? "border-destructive/20 bg-destructive/5 text-destructive" : "border-primary/20 bg-primary/5 text-primary"}`} role={status === "error" ? "alert" : "status"}>{message}</p>}
            <div className="flex items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><Users className="size-3.5" /> {selectedSubject?.teachers.length ?? 0} docente(s) atribuído(s)</span><span>{status === "saving" ? "A guardar…" : "As alterações são guardadas automaticamente."}</span></div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
