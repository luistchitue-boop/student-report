"use client";

import { signOut } from "next-auth/react";
import { Check, LogOut, Monitor, Moon, Sun, UserRound } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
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

type Props = { name: string; username: string; avatarUrl: string | null };

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";
}

export function StudentProfileMenu({ name, username, avatarUrl }: Props) {
  const { theme, setTheme } = useTheme();
  const themes = [
    { value: "light", label: "Claro", Icon: Sun },
    { value: "dark", label: "Escuro", Icon: Moon },
    { value: "system", label: "Sistema", Icon: Monitor },
  ] as const;

  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button type="button" variant="ghost" className="h-auto gap-2 rounded-full p-1.5 pr-2.5 hover:bg-accent" aria-label="Abrir menu do aluno" />}>
      <Avatar className="size-9 ring-2 ring-background">
        <AvatarImage src={avatarUrl ?? undefined} alt={`Fotografia de ${name}`} />
        <AvatarFallback className="bg-primary/10 font-semibold text-primary">{initials(name)}</AvatarFallback>
      </Avatar>
      <span className="hidden max-w-36 truncate text-sm font-medium sm:block">{name}</span>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-64">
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
  </DropdownMenu>;
}
