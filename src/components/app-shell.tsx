"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { AppSidebar } from "@/components/app-sidebar";
import { SiteHeader } from "@/components/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

const sectionTitles = {
  inicio: "Início",
  turmas: "Turmas e alunos",
  documentos: "Documentos",
  settings: "Definições da conta",
  admin: "Administração",
  direccao: "Gestão da direção",
  biometrico: "Coordenação semanal",
  controlo: "Controlo",
  relatorios: "Relatórios escolares",
  pautas: "Pautas escolares",
  estatisticas: "Estatísticas trimestrais",
  logs: "Registo de atividade",
  internships: "Relatórios de estágio",
  presentations: "Apresentações",
  planificacao: "Planificação quinzenal",
  root: "Administração global",
} as const;

export function AppShell({ children, active }: { children: ReactNode; active: keyof typeof sectionTitles }) {
  const router = useRouter();
  const { data: session } = useSession();
  const [schoolMemberships, setSchoolMemberships] = useState<Array<{ schoolId: string; role: string; school: { id: string; name: string } }>>([]);
  const [activeSchoolId, setActiveSchoolId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [academicYear, setAcademicYear] = useState("2026/2027");
  const [academicYears, setAcademicYears] = useState<string[]>([]);
  const [changingAcademicYear, setChangingAcademicYear] = useState(false);
  const [academicYearError, setAcademicYearError] = useState("");
  const [canUsePresentations, setCanUsePresentations] = useState(false);
  const [isRoot, setIsRoot] = useState(false);
  const [switchingSchool, setSwitchingSchool] = useState(false);
  const [schoolSwitchError, setSchoolSwitchError] = useState("");

  useEffect(() => {
    let activeRequest = true;
    fetch("/api/schools/active", { cache: "no-store" })
      .then(async (response) => response.ok ? response.json() : null)
      .then((result) => {
        if (!activeRequest || !result) return;
        setSchoolMemberships(result.memberships ?? []);
        setActiveSchoolId(result.activeSchoolId ?? null);
        setRole(result.role ?? null);
        setAcademicYear(result.academicYear ?? "2026/2027");
        setAcademicYears(result.academicYears ?? []);
        setCanUsePresentations(result.canUsePresentations === true);
        setIsRoot(result.isRoot === true);
      })
      .catch(() => {
        if (activeRequest) setRole(null);
      });
    return () => { activeRequest = false; };
  }, []);

  useEffect(() => {
    function updateSchoolProfile(event: Event) {
      const detail = (event as CustomEvent<{ schoolId: string; schoolName: string }>).detail;
      if (!detail?.schoolId) return;
      setSchoolMemberships((current) => current.map((membership) => membership.schoolId === detail.schoolId
        ? { ...membership, school: { ...membership.school, name: detail.schoolName } }
        : membership));
    }
    window.addEventListener("active-school-profile-updated", updateSchoolProfile);
    return () => window.removeEventListener("active-school-profile-updated", updateSchoolProfile);
  }, []);

  async function changeSchool(schoolId: string): Promise<boolean> {
    if (!schoolId || switchingSchool) return false;
    if (schoolId === activeSchoolId) return true;
    setSwitchingSchool(true);
    setSchoolSwitchError("");
    try {
      const response = await fetch("/api/schools/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Não foi possível mudar de escola.");
      setActiveSchoolId(result.activeSchoolId ?? schoolId);
      setRole(result.role ?? null);
      setAcademicYear(result.academicYear ?? "2026/2027");
      setAcademicYears(result.academicYears ?? []);
      setCanUsePresentations(result.canUsePresentations === true);
      setSwitchingSchool(false);
      router.replace("/");
      return true;
    } catch (error) {
      setSchoolSwitchError(error instanceof Error ? error.message : "Não foi possível mudar de escola.");
      setSwitchingSchool(false);
      return false;
    }
  }

  async function changeAcademicYear(nextYear: string) {
    if (changingAcademicYear || nextYear === academicYear || !academicYears.includes(nextYear)) return;
    setChangingAcademicYear(true);
    setAcademicYearError("");
    try {
      const response = await fetch("/api/schools/academic-year", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ academicYear: nextYear }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Não foi possível mudar o ano lectivo.");
      setAcademicYear(result.academicYear);
      router.replace("/");
    } catch (error) {
      setAcademicYearError(error instanceof Error ? error.message : "Não foi possível mudar o ano lectivo.");
    } finally {
      setChangingAcademicYear(false);
    }
  }

  return (
    <SidebarProvider
        style={{ "--sidebar-width": "16rem", "--sidebar-width-icon": "3.25rem", "--header-height": "3.75rem" } as React.CSSProperties}
      >
        <AppSidebar
          appRole={role}
          canUsePresentations={canUsePresentations}
          isRoot={isRoot}
          memberships={schoolMemberships}
          activeSchoolId={activeSchoolId}
          switchingSchool={switchingSchool}
          switchError={schoolSwitchError}
          onSwitchSchool={changeSchool}
          user={{
            name: session?.user?.name?.trim() || "Utilizador",
            email: session?.user?.email || "",
            image: session?.user?.image,
          }}
        />
        <SidebarInset className="min-h-svh bg-muted/30">
          <div className="relative">
            <SiteHeader title={sectionTitles[active]} academicYear={role === "ADMIN" || role === "DIRECCAO" ? academicYear : undefined} academicYears={academicYears} changingAcademicYear={changingAcademicYear} onChangeAcademicYear={(year) => void changeAcademicYear(year)} />
            {academicYearError && <p role="alert" className="absolute right-4 top-full z-50 mt-1 rounded-md border bg-background px-3 py-2 text-xs text-destructive shadow-sm">{academicYearError}</p>}
          </div>
          {children}
        </SidebarInset>
    </SidebarProvider>
  );
}
