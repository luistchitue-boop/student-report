import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { AcademicYearToggle } from "@/components/academic-year-toggle";

export function SiteHeader({ title = "Painel escolar", academicYear, academicYears = [], changingAcademicYear = false, onChangeAcademicYear }: { title?: string; academicYear?: string; academicYears?: readonly string[]; changingAcademicYear?: boolean; onChangeAcademicYear?: (year: string) => void }) {
  return (
    <header className="app-site-header">
      <div className="flex min-w-0 flex-1 items-center gap-3 px-4 lg:px-7">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="h-5" />
        <div className="min-w-0">
          <p className="app-site-kicker">AEPH · RELATÓRIOS</p>
          <h1 className="truncate text-sm font-semibold tracking-tight text-foreground">{title}</h1>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {academicYear && onChangeAcademicYear && <AcademicYearToggle value={academicYear} options={academicYears} onChange={onChangeAcademicYear} disabled={changingAcademicYear} />}
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}
