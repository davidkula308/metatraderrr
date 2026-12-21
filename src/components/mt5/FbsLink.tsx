import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { FBS_DEFAULT_SERVER } from "@/lib/fbs/contract";
import { linkFbsAccount, modifyFbsPosition, unlinkFbsAccount } from "@/lib/fbs/fbs.functions";
import { saveFbsProfile } from "@/lib/trading/terminal.functions";
import { getSpec } from "@/lib/market/symbols";
import { switchAccount, syncNow, useLinkHealth, useTerminal } from "@/lib/trading/store";
import type { BrokerLink, Position } from "@/lib/trading/types";
import { BottomSheet } from "./Shell";

const field = "mt-1 block h-12 w-full border-b border-input bg-transparent text-[17px] text-foreground outline-hidden focus:border-primary";
const action = "h-12 w-full rounded-full bg-primary font-semibold text-primary-foreground disabled:opacity-60";

const FAULTS = { unauthorized: "Link key mismatch", not_found: "Account not found", offline: "Reconnecting to FBSS…" } as const;

/**
 * Linked trading screens look like any other account; this small line only says when FBSS last
 * answered (so a stalled connection is visible), what is wrong with the link, and when some broker
 * trades cannot be listed.
 */
export function LinkedNotice({ showLastUpdate = true }: { showLastUpdate?: boolean } = {}) {
  const { account } = useTerminal();
  const { at, fault } = useLinkHealth();
  if (!account.linkedBroker && !fault) return null;
  const hidden = account.hiddenTrades ?? 0;
  if (!showLastUpdate && !fault && hidden === 0) return null;
  return (
    <div role="status" className="shrink-0 border-b border-border bg-section px-3 py-0.5 text-center text-[11px] leading-snug text-muted-foreground">
      {fault && <span className="font-medium text-destructive">{FAULTS[fault]}{showLastUpdate || hidden > 0 ? " · " : ""}</span>}
      {showLastUpdate && <span>Last update: {at ? new Date(at).toLocaleTimeString("en-GB") : "—"}</span>}
      {hidden > 0 && <span>{`${showLastUpdate ? " · " : ""}${hidden} trade${hidden === 1 ? "" : "s"} in symbols this app does not list ${hidden === 1 ? "is" : "are"} not shown.`}</span>}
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
        <p className="mb-4 text-[13px] text-muted-foreground">Balances and trades come from the broker.</p>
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
      onClose();
      void syncNow().catch(() => undefined);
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

/** Shrink an uploaded picture to a small square so it travels with every account reading. */
function toSmallIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      const k = Math.max(size / img.width, size / img.height);
      ctx.drawImage(img, (size - img.width * k) / 2, (size - img.height * k) / 2, img.width * k, img.height * k);
      URL.revokeObjectURL(url);
      let out = c.toDataURL("image/webp", 0.85);
      if (!out.startsWith("data:image/webp") || out.length > 50_000) out = c.toDataURL("image/jpeg", 0.8);
      resolve(out);
    };
    img.onerror = () => reject(new Error("bad image"));
    img.src = url;
  });
}

/** Admin while the phone shows the FBSS account: its picture, name, number and server. */
export function FbsAccountSettings({ link, inputCls }: { link: BrokerLink; inputCls: string }) {
  const [icon, setIcon] = useState(link.icon ?? "");
  const [name, setName] = useState(link.name);
  const [login, setLogin] = useState(link.login);
  const [server, setServer] = useState(link.server);
  const send = useServerFn(saveFbsProfile);
  const save = useMutation({
    mutationFn: () => send({ data: { icon, name, login, server, code: sessionStorage.getItem("mt5sim:adminCode") ?? "" } }),
    onSuccess: (result) => {
      if (!result.ok) { toast.error(result.error); return; }
      if (result.synced) toast.success("Saved here and at FBSS");
      else toast("Saved in this app. FBSS cannot take these changes yet, so it still shows its own details.", { duration: 7000 });
      void syncNow().catch(() => undefined);
    },
    onError: () => toast.error("Could not save the account, check your connection"),
  });
  const ready = name.trim() && login.trim() && server.trim();
  const label = "block text-[14px] font-medium text-foreground";
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}>
      <div>
        <span className={label}>Account icon</span>
        <div className="mt-2 flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full border border-input text-[11px] text-muted-foreground">
            {icon ? <img src={icon} alt="Account icon" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : "Default"}
          </span>
          <label className="cursor-pointer rounded-lg border border-input px-3 py-2 text-[14px] text-primary">
            Upload image
            <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const small = await toSmallIcon(f);
                if (small.length > 60_000) { toast.error("Image is too large"); return; }
                setIcon(small);
              } catch { toast.error("Could not read that image"); }
            }} />
          </label>
          {icon && <button type="button" className="text-[14px] text-muted-foreground" onClick={() => setIcon("")}>Use default</button>}
        </div>
      </div>
      <label className={label}>Account name
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={`mt-1 ${inputCls}`} />
      </label>
      <label className={label}>Account number
        <input value={login} maxLength={40} onChange={(e) => setLogin(e.target.value)} className={`mt-1 ${inputCls}`} />
      </label>
      <label className={label}>Server name
        <input value={server} maxLength={80} onChange={(e) => setServer(e.target.value)} className={`mt-1 ${inputCls}`} />
      </label>
      <button type="submit" disabled={!ready || save.isPending} className="h-11 w-full rounded-lg bg-primary text-[14px] font-medium text-primary-foreground disabled:opacity-60">
        {save.isPending ? "Saving…" : "Save FBSS account"}
      </button>
      <p className="text-[12px] text-muted-foreground">Saving sends these details to FBSS as well. Balance and trades always come from FBSS.</p>
    </form>
  );
}
