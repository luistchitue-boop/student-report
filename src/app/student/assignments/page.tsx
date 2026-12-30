import { ClipboardList, Sparkles } from "lucide-react";
import { StudentAssignmentsClient } from "./student-assignments-client";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";

export default function StudentAssignmentsPage() {
  return <main className="mx-auto grid w-full max-w-[1440px] gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 lg:py-8">
      <section className="relative isolate overflow-hidden rounded-3xl border bg-card shadow-sm">
        <div className="absolute inset-y-0 right-0 -z-10 w-2/3 bg-gradient-to-l from-primary/10 via-primary/5 to-transparent" />
        <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-8">
          <div className="grid gap-3"><div className="flex items-center gap-2 text-sm font-medium text-primary"><Sparkles className="size-4" /> O teu espaço de aprendizagem</div><div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Tarefas e avaliações</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Consulta os trabalhos da tua turma, responde ao teu ritmo e acompanha as classificações e o feedback dos professores.</p></div><span className="w-fit rounded-full border bg-background/80 px-3 py-1 text-xs text-muted-foreground">Ano letivo {DEFAULT_ACADEMIC_YEAR}</span></div>
          <div className="hidden size-24 items-center justify-center rounded-3xl border bg-background/70 text-primary shadow-sm sm:flex"><ClipboardList className="size-11" /></div>
        </div>
      </section>
      <div className="grid gap-2"><div className="flex items-center gap-2"><ClipboardList className="size-5 text-primary" /><h2 className="text-lg font-semibold tracking-tight">Os meus trabalhos</h2></div><p className="max-w-2xl text-sm text-muted-foreground">Avaliações atribuídas, prazos, classificações e comentários dos teus professores.</p></div>
      <StudentAssignmentsClient />
  </main>;
}
