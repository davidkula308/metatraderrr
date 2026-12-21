import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { FBS_DEFAULT_SERVER, FBS_NOTICE } from "@/lib/fbs/contract";
import { linkFbsAccount, modifyFbsPosition, unlinkFbsAccount } from "@/lib/fbs/fbs.functions";
import { getSpec } from "@/lib/market/symbols";
import { switchAccount, syncNow, useTerminal } from "@/lib/trading/store";
import type { Position } from "@/lib/trading/types";
import { BottomSheet } from "./Shell";

const field = "mt-1 block h-12 w-full border-b border-input bg-transparent text-[17px] text-foreground outline-hidden focus:border-primary";
const action = "h-12 w-full rounded-full bg-primary font-semibold text-primary-foreground disabled:opacity-60";

/** Shown on trading screens while the phone displays a linked broker account. */
export function LinkedNotice() {
  const { account } = useTerminal();
  if (!account.linkedBroker) return null;
  return (
    <div role="note" className="shrink-0 border-b border-border bg-section px-3 py-1 text-center text-[12px] leading-snug text-muted-foreground">
      {FBS_NOTICE}
      {account.hiddenTrades ? ` ${account.hiddenTrades} trade${account.hiddenTrades === 1 ? "" : "s"} in symbols this app does not list ${account.hiddenTrades === 1 ? "is" : "are"} not shown.` : ""}
    </div>
  );
}

/** Manage Accounts → plus: login, broker server and password. The password is sent once and never kept. */
export function FbsLinkSheet({ onClose }: { onClose: () => void }) {
  const [login, setLogin] = useState("");
  const [server, setServer] = useState(FBS_DEFAULT_SERVER);
  const [password, setPassword] = useState("");
  const link = useServerFn(linkFbsAccount);
  const save = useMutation({
    mutationFn: () => link({ data: { login, server, password } }),
    onSuccess: async (result) => {
      if (!result.ok) return;
      setPassword("");
      toast.success("Account linked");
      // Close at once; the new account's balance and trades load behind the Accounts screen.
      onClose();
      // The first reading adds the new card under the current account even if the broker is slow to answer.
      void syncNow().catch(() => undefined).then(() => switchAccount("fbs"));
    },
  });
  const error = save.data && !save.data.ok ? save.data.error : save.isError ? "Could not link the account, check your connection" : "";
  return (
    <BottomSheet title="Link account" onClose={onClose}>
      <form
        className="px-5 py-3"
        onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}
      >
        <label className="mb-4 block text-[14px] text-muted-foreground">
          Login
          <input value={login} onChange={(e) => setLogin(e.target.value)} inputMode="numeric" autoComplete="off" required maxLength={40} className={field} />
        </label>
        <label className="mb-4 block text-[14px] text-muted-foreground">
          Broker server
          <input value={server} onChange={(e) => setServer(e.target.value)} autoComplete="off" required maxLength={80} className={field} />
        </label>
        <label className="mb-4 block text-[14px] text-muted-foreground">
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required maxLength={128} className={field} />
        </label>
        {error && <p role="alert" className="mb-3 text-[14px] text-down">{error}</p>}
        <p className="mb-4 text-[13px] text-muted-foreground">{FBS_NOTICE} Balances and trades come from the broker.</p>
        <button type="submit" disabled={save.isPending} className={action}>{save.isPending ? "Linking…" : "Link Account"}</button>
      </form>
    </BottomSheet>
  );
}

export function useUnlinkFbs() {
  const unlink = useServerFn(unlinkFbsAccount);
  return useMutation({
    mutationFn: () => unlink(),
    onSuccess: async (result) => {
      if (!result.ok) { toast.error(result.error); return; }
      toast.success("Account unlinked");
      await switchAccount("sim");
    },
    onError: () => toast.error("Could not unlink the account, check your connection"),
  });
}

/** Stop loss and take profit of one trade on the linked broker account. */
export function ModifySheet({ p, onClose }: { p: Position; onClose: () => void }) {
  const digits = getSpec(p.symbol).digits;
  const [sl, setSl] = useState(p.sl ? p.sl.toFixed(digits) : "");
  const [tp, setTp] = useState(p.tp ? p.tp.toFixed(digits) : "");
  const modify = useServerFn(modifyFbsPosition);
  const level = (text: string) => (text.trim() === "" ? 0 : Number(text));
  const valid = [sl, tp].every((t) => Number.isFinite(level(t)) && level(t) >= 0);
  const save = useMutation({
    mutationFn: () => modify({ data: { ticket: p.ticket, sl: level(sl), tp: level(tp) } }),
    onSuccess: async (result) => {
      if (!result.ok) { toast.error(result.error); return; }
      toast.success("Position modified");
      await syncNow().catch(() => undefined);
      onClose();
    },
    onError: () => toast.error("Could not change the trade, check your connection"),
  });
  return (
    <BottomSheet title={`Modify #${p.ticket} ${p.type} ${p.volume.toFixed(2)} ${p.symbol}`} onClose={onClose}>
      <form className="px-5 py-3" onSubmit={(e) => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
        <label className="mb-4 block text-[14px] text-muted-foreground">
          Stop Loss (empty to remove)
          <input value={sl} onChange={(e) => setSl(e.target.value)} inputMode="decimal" className={field} />
        </label>
        <label className="mb-5 block text-[14px] text-muted-foreground">
          Take Profit (empty to remove)
          <input value={tp} onChange={(e) => setTp(e.target.value)} inputMode="decimal" className={field} />
        </label>
        <button type="submit" disabled={!valid || save.isPending} className={action}>{save.isPending ? "Saving…" : "Modify"}</button>
      </form>
    </BottomSheet>
  );
}
