"use client";

import { signOut } from "next-auth/react";
import { Check, LogOut, Monitor, Moon, Sun, UserRound } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";

type Props = { name: string; username: string; avatarUrl: string | null };

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}

export function StudentProfileMenu({ name, username, avatarUrl }: Props) {
  const { theme, setTheme } = useTheme();
  const { isMobile } = useSidebar();
  const themes = [
    { value: "light", label: "Claro", Icon: Sun },
    { value: "dark", label: "Escuro", Icon: Moon },
    { value: "system", label: "Sistema", Icon: Monitor },
  ] as const;

  return <SidebarMenu>
    <SidebarMenuItem>
      <DropdownMenu>
    <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="aria-expanded:bg-muted group-data-[collapsible=icon]:mx-auto! group-data-[collapsible=icon]:justify-center!" aria-label="Abrir menu do aluno" />}>
      <Avatar className="size-8 rounded-lg">
        <AvatarImage src={avatarUrl ?? undefined} alt={`Fotografia de ${name}`} />
        <AvatarFallback className="rounded-lg bg-primary/10 font-semibold text-primary">{initials(name)}</AvatarFallback>
      </Avatar>
      <span className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden"><span className="truncate font-medium">{name}</span><span className="truncate text-xs text-muted-foreground">@{username}</span></span>
      <UserRound className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
    </DropdownMenuTrigger>
    <DropdownMenuContent className="min-w-56" side={isMobile ? "bottom" : "right"} align="end" sideOffset={4}>
      <DropdownMenuGroup>
        <DropdownMenuLabel className="flex items-center gap-3 px-2 py-2">
          <Avatar className="size-10"><AvatarImage src={avatarUrl ?? undefined} alt={`Fotografia de ${name}`} /><AvatarFallback className="bg-primary/10 font-semibold text-primary">{initials(name)}</AvatarFallback></Avatar>
          <span className="grid min-w-0"><span className="truncate text-sm font-semibold text-foreground">{name}</span><span className="truncate text-xs font-normal text-muted-foreground">@{username}</span></span>
        </DropdownMenuLabel>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel className="flex items-center gap-2 px-2"><UserRound className="size-3.5" /> Aparência</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => { if (value === "light" || value === "dark" || value === "system") setTheme(value); }}>
          {themes.map(({ value, label, Icon }) => <DropdownMenuRadioItem key={value} value={value}><Icon /> {label}{theme === value && <Check className="ml-auto size-4" />}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => void signOut({ callbackUrl: "/auth/signin" })}><LogOut /> Terminar sessão</DropdownMenuItem>
    </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  </SidebarMenu>;
}
