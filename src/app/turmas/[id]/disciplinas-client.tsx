"use client";

import { useState } from "react";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type SubjectEntry = { id: string; name: string; teachers: Array<{ id: string; name: string }> };
type TeacherOption = { id: string; name: string };

export function TurmaDisciplinasClient({
  turmaId,
  initialSubjects,
  isAdmin,
}: {
  turmaId: string;
  initialSubjects: string[];
  isAdmin: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [subjects, setSubjects] = useState<string[]>(initialSubjects);
  const [subjectEntries, setSubjectEntries] = useState<SubjectEntry[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [newSubject, setNewSubject] = useState("");
  const [editingSubject, setEditingSubject] = useState<string | null>(null);
  const [draftSubject, setDraftSubject] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  async function refreshSubjects() {
    const response = await fetch(`/api/turmas/${turmaId}/subjects`, { cache: "no-store" });
    if (!response.ok) {
      throw new Error("A alteração foi guardada, mas não foi possível atualizar a lista de disciplinas. Recarregue a página.");
    }

    const data = await response.json();
    const entries = Array.isArray(data.subjects) ? data.subjects as SubjectEntry[] : [];
    setSubjectEntries(entries);
    setSubjects(entries.map((subject) => subject.name));
    setTeachers(Array.isArray(data.teachers) ? data.teachers as TeacherOption[] : []);
  }

  async function handleDialogChange(open: boolean) {
    setIsOpen(open);
    if (!open) return;
    try {
      await refreshSubjects();
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível carregar as disciplinas.");
    }
  }

  async function handleTeacherAssignment(subject: SubjectEntry, teacher: TeacherOption, assigned: boolean) {
    setStatus("saving");
    setMessage("");
    try {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: subject.id, teacherId: teacher.id, assigned }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível actualizar a atribuição do docente.");
      await refreshSubjects();
      setStatus("success");
      setMessage(assigned ? `${teacher.name} atribuído(a) a ${subject.name}.` : `Atribuição de ${teacher.name} removida de ${subject.name}.`);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  async function handleAddSubject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = newSubject.trim();

    if (!value) {
      setStatus("error");
      setMessage("Digite o nome da disciplina.");
      return;
    }

    setStatus("saving");
    setMessage("");

    try {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: value }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível criar a disciplina.");
      }

      setNewSubject("");
      await refreshSubjects();
      setStatus("success");
      setMessage("Disciplina criada com sucesso.");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  async function handleRemoveSubject(subjectName: string) {
    setStatus("saving");
    setMessage("");

    try {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: subjectName }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível remover a disciplina.");
      }

      await refreshSubjects();
      setStatus("success");
      setMessage("Disciplina removida.");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  async function handleEditSubject(subjectName: string) {
    const value = draftSubject.trim();

    if (!value) {
      setStatus("error");
      setMessage("Digite o novo nome da disciplina.");
      return;
    }

    setStatus("saving");
    setMessage("");

    try {
      const response = await fetch(`/api/turmas/${turmaId}/subjects`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldName: subjectName, newName: value }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Não foi possível editar a disciplina.");
      }

      setEditingSubject(null);
      setDraftSubject("");
      await refreshSubjects();
      setStatus("success");
      setMessage("Disciplina atualizada.");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Erro inesperado.");
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { void handleDialogChange(open); }}>
      <DialogTrigger render={<Button type="button" variant="outline"><BookOpen /> Disciplinas <Badge variant="secondary" className="ml-1">{subjects.length}</Badge></Button>} />
      <DialogContent className="max-h-[calc(100dvh-1rem)] gap-3 overflow-y-auto p-4 sm:max-w-xl">
        <DialogCloseButton aria-label="Fechar" />
        <DialogHeader className="pr-8">
          <DialogTitle>Disciplinas da turma</DialogTitle>
          <DialogDescription>{isAdmin ? "Adicione, edite ou remova as disciplinas associadas a esta turma." : "Consulte as disciplinas associadas a esta turma."}</DialogDescription>
        </DialogHeader>

        {isAdmin && <form onSubmit={handleAddSubject} className="flex flex-col gap-2 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Label htmlFor="new-subject" className="sr-only">Nome da nova disciplina</Label>
            <Input id="new-subject" type="text" value={newSubject} onChange={(event) => setNewSubject(event.target.value)} placeholder="Nome da disciplina" maxLength={120} />
          </div>
          <Button type="submit" disabled={status === "saving" || !newSubject.trim()}><Plus /> Adicionar</Button>
        </form>}

        <div className="grid content-start gap-3 sm:grid-cols-2" aria-label="Lista de disciplinas">
          {subjects.length === 0 ? (
            <Card size="sm" className="shadow-none"><CardContent className="py-2 text-center text-sm text-muted-foreground">Nenhuma disciplina registada.</CardContent></Card>
          ) : subjects.map((subject) => {
            const entry = subjectEntries.find((item) => item.name === subject);
            return <Card key={subject} size="sm" className="py-3 shadow-none">
              <CardContent className="grid min-w-0 gap-3">
                {editingSubject === subject ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                    onSubmit={(event) => { event.preventDefault(); void handleEditSubject(subject); }}
                  >
                    <div className="min-w-32 flex-1">
                      <Label htmlFor={`edit-subject-${subject}`} className="sr-only">Editar {subject}</Label>
                      <Input id={`edit-subject-${subject}`} value={draftSubject} onChange={(event) => setDraftSubject(event.target.value)} maxLength={120} autoFocus />
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={status === "saving" || !draftSubject.trim()}>Guardar</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => { setEditingSubject(null); setDraftSubject(""); }}>Cancelar</Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><BookOpen className="size-4" /></span>
                      <span className="min-w-0 break-words text-sm font-medium">{subject}</span>
                    </div>
                    {isAdmin && <div className="flex shrink-0 gap-1">
                      <Button type="button" size="sm" variant="outline" onClick={() => { setEditingSubject(subject); setDraftSubject(subject); }} aria-label={`Editar ${subject}`}><Pencil /><span className="hidden sm:inline">Editar</span></Button>
                      <Button type="button" size="sm" variant="destructive" onClick={() => void handleRemoveSubject(subject)} disabled={status === "saving"} aria-label={`Remover ${subject}`}><Trash2 /><span className="hidden sm:inline">Remover</span></Button>
                    </div>}
                  </>
                )}
                {isAdmin && entry && <section className="grid gap-2 border-t pt-3" aria-label={`Docentes de ${subject}`}>
                  <h3 className="text-xs font-semibold text-muted-foreground">Docentes atribuídos</h3>
                  {teachers.length ? <div className="grid gap-2">
                    {teachers.map((teacher) => {
                      const checkboxId = `subject-${entry.id}-teacher-${teacher.id}`;
                      const checked = entry.teachers.some((assignedTeacher) => assignedTeacher.id === teacher.id);
                      return <label key={teacher.id} htmlFor={checkboxId} className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox id={checkboxId} checked={checked} disabled={status === "saving"} onCheckedChange={(value) => { void handleTeacherAssignment(entry, teacher, value === true); }} />
                        <span className="min-w-0 truncate">{teacher.name}</span>
                      </label>;
                    })}
                  </div> : <p className="text-xs text-muted-foreground">Não há docentes disponíveis nesta escola.</p>}
                </section>}
              </CardContent>
            </Card>;
          })}
        </div>

        {message && <p className={`rounded-lg border p-2 text-sm ${status === "error" ? "border-destructive/20 bg-destructive/5 text-destructive" : "border-primary/20 bg-primary/5 text-primary"}`} role={status === "error" ? "alert" : "status"}>{message}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setIsOpen(false)}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
