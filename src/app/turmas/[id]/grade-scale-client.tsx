"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function GradeScaleClient({ turmaId, initialScale, initialEducationType, initialIsExamClass }: { turmaId: string; initialScale: number; initialEducationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null; initialIsExamClass: boolean }) {
  const [scale, setScale] = useState(initialScale === 10 ? 10 : 20);
  const [educationType, setEducationType] = useState(initialEducationType ?? "");
  const [isExamClass, setIsExamClass] = useState(initialIsExamClass);
  const [saved, setSaved] = useState({ scale: initialScale === 10 ? 10 : 20, educationType: initialEducationType ?? "", isExamClass: initialIsExamClass });
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  async function saveScale() {
    setSaving(true);
    setStatus("");
    try {
      const response = await fetch(`/api/turmas/${turmaId}/grade-scale`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gradeScale: scale, educationType: educationType || null, isExamClass }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível guardar a escala.");
      setSaved({ scale: result.gradeScale, educationType: result.educationType ?? "", isExamClass: result.isExamClass });
      setStatus("Classificação guardada.");
      setOpen(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Não foi possível guardar a escala.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => { setScale(saved.scale); setEducationType(saved.educationType); setIsExamClass(saved.isExamClass); setStatus(""); setOpen(true); }}>
        {saved.educationType === "ENSINO_GERAL" ? "Ensino geral" : saved.educationType === "ENSINO_TECNICO" ? "Ensino Técnico" : "Ensino não definido"} · 0-{saved.scale}{saved.isExamClass ? " · Classe de exame" : ""}
      </Button>
      {status && <Badge variant="secondary" role="status">{status}</Badge>}
      <Dialog open={open} onOpenChange={(nextOpen) => { if (!saving) setOpen(nextOpen); }}>
        <DialogContent className="sm:max-w-md">
          <DialogCloseButton />
          <DialogHeader>
            <DialogTitle>Classificação da turma</DialogTitle>
            <DialogDescription>Defina a escala de notas, o tipo de ensino e a categoria da turma.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="grade-scale">Escala</Label>
              <Select value={String(scale)} onValueChange={(value) => setScale(Number(value))}>
                <SelectTrigger id="grade-scale" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">0-10</SelectItem>
                  <SelectItem value="20">0-20</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="education-type">Tipo de ensino</Label>
              <Select value={educationType || null} onValueChange={(value) => setEducationType(value ?? "")}>
                <SelectTrigger id="education-type" className="w-full"><SelectValue placeholder="Não definido" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ENSINO_GERAL">Ensino geral</SelectItem>
                  <SelectItem value="ENSINO_TECNICO">Ensino técnico</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-start gap-3 rounded-lg border bg-muted/20 p-3">
              <Checkbox id="exam-class" checked={isExamClass} onCheckedChange={setIsExamClass} disabled={saving} aria-describedby="exam-class-description" />
              <div className="grid gap-1">
                <Label htmlFor="exam-class">Classe de exame</Label>
                <p id="exam-class-description" className="text-xs text-muted-foreground">Marque esta opção se a turma pertencer a uma classe de exame.</p>
              </div>
            </div>
          </div>
          {status && <p role="alert" className="text-sm text-destructive">{status}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={saveScale} disabled={saving}>{saving ? "A guardar..." : "Guardar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
