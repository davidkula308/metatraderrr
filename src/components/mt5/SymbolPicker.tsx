import { useState } from "react";
import { isSynthetic } from "@/lib/market/symbols";
import { SYMBOL_GROUPS, useSymbolGroup, type SymbolGroup } from "@/lib/market/use-symbols";
import { cn } from "@/lib/utils";

/** Switch between the usual pairs and Deriv's synthetic indices. */
export function SymbolGroupTabs({ value, onChange, className }: { value: SymbolGroup; onChange: (g: SymbolGroup) => void; className?: string }) {
  return (
    <div role="tablist" aria-label="Symbol group" className={cn("grid grid-cols-2 gap-1 rounded-lg bg-muted p-1", className)}>
      {SYMBOL_GROUPS.map((g) => (
        <button
          key={g.value}
          type="button"
          role="tab"
          aria-selected={value === g.value}
          onClick={() => onChange(g.value)}
          className={cn(
            "h-9 rounded-md font-condensed text-[15px] font-semibold press",
            value === g.value ? "bg-primary text-primary-foreground" : "text-muted-foreground",
          )}
        >
          {g.label}
        </button>
      ))}
    </div>
  );
}

/** Group tabs above a drop-down of that group's symbols. */
export function SymbolSelect({ value, onChange, label = "Symbol" }: { value: string; onChange: (symbol: string) => void; label?: string }) {
  const [group, setGroup] = useState<SymbolGroup>(isSynthetic(value) ? "deriv" : "pairs");
  const list = useSymbolGroup(group);
  const inGroup = list.some((x) => x.name === value);
  return (
    <div className="min-w-0 flex-1 space-y-2">
      <SymbolGroupTabs value={group} onChange={setGroup} />
      <select
        aria-label={label}
        value={inGroup ? value : ""}
        onChange={(e) => { if (e.target.value) onChange(e.target.value); }}
        className="h-11 w-full rounded-lg border border-input bg-background px-2 font-condensed text-[16px]"
      >
        {!inGroup && <option value="" disabled>Choose…</option>}
        {list.map((x) => (
          <option key={x.name} value={x.name}>
            {x.kind === "synthetic" ? x.name : `${x.name} – ${x.description}`}
          </option>
        ))}
      </select>
    </div>
  );
}
