"use client";

import { CalendarRange, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function AcademicYearToggle({ value, options, onChange, disabled = false }: { value: string; options: readonly string[]; onChange: (year: string) => void; disabled?: boolean }) {
  if (!options.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="outline" className="h-9 gap-2 px-2.5" disabled={disabled} aria-label={`Ano lectivo: ${value}`} title="Mudar ano lectivo" />}>
        <CalendarRange className="size-4" aria-hidden="true" />
        <span className="hidden text-xs font-medium sm:inline">{value}</span>
        <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          <DropdownMenuLabel>Ano lectivo</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {options.map((year) => <DropdownMenuRadioItem key={year} value={year}>{year}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
