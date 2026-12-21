import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { clearBalanceRecords, clearHistory } from "@/lib/trading/terminal.functions";
import { syncNow, useTerminal } from "@/lib/trading/store";
import { fmtMoney } from "@/lib/trading/calc";
import { Button } from "@/components/ui/button";

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T00:00`;
}

/** Admin tool: view closed trades and clear them from a chosen date/time — applies immediately. */
export function ClearHistorySection({ inputCls }: { inputCls: string }) {
  const s = useTerminal();
  const fn = useServerFn(clearHistory);
  const [from, setFrom] = useState(startOfToday);
  const [busy, setBusy] = useState(false);
  const fromMs = new Date(from).getTime();
  const affected = useMemo(() => s.history.filter((h) => h.closeTime >= fromMs), [s.history, fromMs]);

  const run = async () => {
    if (!Number.isFinite(fromMs)) { toast.error("Pick a valid date and time"); return; }
    if (!confirm(`Delete ${affected.length} closed trade(s) from ${new Date(fromMs).toLocaleString()} onward? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const r = await fn({ data: { from: fromMs, code: sessionStorage.getItem("mt5sim:adminCode") ?? "", ...(s.account.linkedBroker ? { broker: true } : {}) } });
      void syncNow().catch(() => undefined);
      toast.success(`History cleared (${r.removed} records removed)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not clear history");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="font-condensed text-[14px] text-muted-foreground">Clear from (date & time) until now</span>
        <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} />
      </label>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setFrom(startOfToday())}>Today</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setFrom("1970-01-01T00:00")}>All history</Button>
      </div>
      <div className="max-h-64 overflow-y-auto rounded-lg bg-section">
        {affected.length === 0 ? (
          <p className="p-3 font-condensed text-[15px] text-muted-foreground">No closed trades in this period.</p>
        ) : (
          affected.slice(0, 200).map((h) => (
            <div key={`${h.ticket}-${h.closeTime}`} className="flex items-center justify-between border-b border-border px-3 py-2 font-condensed text-[15px] last:border-0">
              <span>
                {h.symbol} {h.type} {h.volume} · {new Date(h.closeTime).toLocaleString()}
              </span>
              <span className={h.profit >= 0 ? "text-up" : "text-down"}>{fmtMoney(h.profit)}</span>
            </div>
          ))
        )}
      </div>
      <Button type="button" variant="destructive" className="w-full" disabled={busy || affected.length === 0} onClick={run}>
        {busy ? "Clearing…" : `Clear ${affected.length} trade(s) now`}
      </Button>
    </div>
  );
}

/** Admin tool: list deposit/withdrawal records and replace them with one clean balance deposit. */
export function ClearBalanceSection() {
  const s = useTerminal();
  const fn = useServerFn(clearBalanceRecords);
  const [busy, setBusy] = useState(false);
  const records = s.deals.filter((d) => d.type === "balance");
  const run = async () => {
    if (!confirm(`Delete ${records.length} deposit and withdrawal record(s) and keep one deposit of ${fmtMoney(s.account.balance)}?`)) return;
    setBusy(true);
    try {
      await fn({ data: { code: sessionStorage.getItem("mt5sim:adminCode") ?? "", ...(s.account.linkedBroker ? { broker: true } : {}) } });
      void syncNow().catch(() => undefined);
      toast.success("Deposit and withdrawal history cleared");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not clear balance records");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="max-h-64 overflow-y-auto rounded-lg bg-section">
        {records.length === 0 ? (
          <p className="p-3 font-condensed text-[15px] text-muted-foreground">No deposits or withdrawals.</p>
        ) : records.map((d) => (
          <div key={d.ticket} className="flex items-center justify-between border-b border-border px-3 py-2 font-condensed text-[15px] last:border-0">
            <span className="min-w-0 truncate">{d.comment || "Balance"} · {new Date(d.time).toLocaleString()}</span>
            <span className={d.profit >= 0 ? "text-up" : "text-down"}>{fmtMoney(d.profit)}</span>
          </div>
        ))}
      </div>
      <Button type="button" variant="destructive" className="w-full" disabled={busy} onClick={run}>
        {busy ? "Clearing…" : `Clear deposit and withdrawal history (keep ${fmtMoney(s.account.balance)})`}
      </Button>
    </div>
  );
}
