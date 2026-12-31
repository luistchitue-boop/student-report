"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BookOpenText, ClipboardList, GraduationCap, School, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StudentProfileMenu } from "./assignments/student-profile-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";

const navigation = [
  { label: "Tarefas", href: "/student/assignments", icon: ClipboardList },
  { label: "Aulas", href: "/student/explanation", icon: BookOpenText },
  { label: "Notas", href: "/student/grades", icon: GraduationCap },
  { label: "IA", href: "/student/ai", icon: Sparkles, comingSoon: true },
];

function StudentNavigation({ schoolName, schoolLogoUrl, name, username, avatarUrl }: { schoolName: string; schoolLogoUrl: string | null; name: string; username: string; avatarUrl: string | null }) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader className="px-3 pb-3 pt-4">
        <div className="flex w-full min-w-0 items-center gap-3 px-1 group-data-[collapsible=icon]:justify-center! group-data-[collapsible=icon]:px-0!">
          <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-background p-1.5">
            {schoolLogoUrl ? <Image src={schoolLogoUrl} alt={`Logótipo de ${schoolName}`} width={36} height={36} unoptimized className="size-full object-contain" /> : <School className="size-5 text-primary" />}
          </span>
          <span className="grid min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Área do aluno</span>
            <span className="truncate text-xs text-muted-foreground" title={schoolName}>{schoolName}</span>
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent className="px-2">
        <SidebarGroup>
          <SidebarGroupLabel>Aprendizagem</SidebarGroupLabel>
          <SidebarMenu>
            {navigation.map(({ label, href, icon: Icon, comingSoon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return <SidebarMenuItem key={href}>
                <SidebarMenuButton
                  {...(comingSoon ? { disabled: true } : { render: <Link href={href} onClick={() => { if (isMobile) setOpenMobile(false); }} /> })}
                  isActive={!comingSoon && active}
                  tooltip={comingSoon ? `${label} · Em breve` : label}
                  className="group-data-[collapsible=icon]:mx-auto! group-data-[collapsible=icon]:justify-center!"
                >
                  <Icon /><span className="group-data-[collapsible=icon]:hidden">{label}</span>{comingSoon && <Badge variant="secondary" className="ml-auto h-5 px-1.5 text-[10px] group-data-[collapsible=icon]:hidden">Em breve</Badge>}
                </SidebarMenuButton>
              </SidebarMenuItem>;
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-2">
        <StudentProfileMenu name={name} username={username} avatarUrl={avatarUrl} />
      </SidebarFooter>
    </Sidebar>
  );
}

export function StudentAppShell({ children, name, username, avatarUrl, schoolName, schoolLogoUrl }: {
  children: ReactNode;
  name: string;
  username: string;
  avatarUrl: string | null;
  schoolName: string;
  schoolLogoUrl: string | null;
}) {
  const pathname = usePathname();
  const title = navigation.find(({ href }) => href === pathname)?.label ?? "Área do aluno";

  return (
    <SidebarProvider style={{ "--sidebar-width": "16rem", "--sidebar-width-icon": "3.25rem", "--header-height": "3.75rem" } as React.CSSProperties}>
      <StudentNavigation schoolName={schoolName} schoolLogoUrl={schoolLogoUrl} name={name} username={username} avatarUrl={avatarUrl} />
      <SidebarInset className="min-h-svh bg-muted/30">
        <header className="sticky top-0 z-30 flex h-15 items-center gap-3 border-b bg-background/85 px-4 shadow-sm backdrop-blur-xl supports-backdrop-filter:bg-background/70 sm:px-6">
          <SidebarTrigger aria-label="Abrir ou fechar navegação" />
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{title}</p><p className="truncate text-xs text-muted-foreground">{schoolName}</p></div>
        </header>
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}