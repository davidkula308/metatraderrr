import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmtMoney } from "@/lib/trading/calc";
import { accountFunding } from "@/lib/trading/funding";
import { dispatch, syncNow, useTerminal } from "@/lib/trading/store";

export function DepositControl({ inputCls }: { inputCls: string }) {
  const s = useTerminal();
  const funding = accountFunding(s.account);
  const [value, setValue] = useState(String(funding.deposit));
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(String(funding.deposit)), [funding.deposit]);

  const save = async () => {
    const amount = Number(value);
    if (!value.trim() || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) {
      toast.error("Enter a valid deposit amount");
      return;
    }
    setBusy(true);
    try {
      const result = await dispatch({ t: "setDeposit", value: amount });
      if (result === null) {
        void syncNow().catch(() => undefined);
        toast.error("Could not save deposit. Try again.");
      }
      else toast.success("Deposit updated");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2 text-[14px]">
        <span>Current deposit (USD)</span>
        <span className="font-num font-semibold">{fmtMoney(funding.deposit)}</span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input aria-label="Deposit amount (USD)" type="number" inputMode="decimal" min="0" max="1000000000" step="0.01" value={value} onChange={e => setValue(e.target.value)} className={inputCls} />
        <Button type="button" className="h-11" disabled={busy} onClick={save}>{busy ? "Saving…" : "Set deposit"}</Button>
      </div>
      <div className="flex justify-between text-[13px] text-muted-foreground">
        <span>Total withdrawals (USD)</span><span className="font-num">{fmtMoney(funding.withdrawal)}</span>
      </div>
    </div>
  );
}