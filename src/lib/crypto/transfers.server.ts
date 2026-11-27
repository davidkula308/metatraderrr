import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { fetchQuotes } from "@/lib/market/market.server";
import { advanceTo, collectLogs, fromShared, toShared, withRealQuotes, type SharedState } from "@/lib/trading/commands";
import { debitState, type BinanceeClient, type Transfer, type TransferStore } from "./transfers";
import { loadAccount, ensureAccountFunding } from "@/lib/trading/terminal.server";

type Row = { account_id: string; transfer_id: string; source_account: string; destination_address: string; wallet_id: string; debit_usd: number; credit_usdt: number; status: string; delivery_status: string; delivery_attempts: number; created_at: string };
const toTransfer = (r: Row, customerId?: string): Transfer => ({
  accountId: r.account_id, ...(customerId ? { customerId } : {}), transferId: r.transfer_id, sourceAccount: r.source_account, address: r.destination_address, walletId: r.wallet_id,
  debitUsd: Number(r.debit_usd), creditUsdt: Number(r.credit_usdt), status: r.status as Transfer["status"],
  delivery: r.delivery_status as Transfer["delivery"], attempts: r.delivery_attempts, createdAt: new Date(r.created_at).toISOString(),
});

export function accountTransferStore(accountId: string, customerId?: string): TransferStore { return {
  ...(customerId ? { customerId } : {}),
  async find(id) {
    const { data, error } = await supabaseAdmin.from("crypto_transfers").select("*").eq("transfer_id", id).eq("account_id", accountId).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toTransfer(data as Row, customerId) : null;
  },
  async debit(input) {
    const quotes = await fetchQuotes();
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = Date.now();
      const row = await loadAccount(accountId);
      if (!row) throw new Error("Terminal unavailable");
      let s = fromShared(row.state as unknown as Partial<SharedState>, now);
      const saved = row.state as unknown as Partial<SharedState>;
      if (saved.account?.deposit === undefined || saved.account.withdrawal === undefined) {
        const { deposit: _deposit, withdrawal: _withdrawal, ...account } = s.account;
        s = await ensureAccountFunding({ ...s, account }, accountId);
      }
      s = advanceTo(withRealQuotes(s, quotes, now), now);
      const d = debitState(s, input.amount, now);
      if (!d) return { kind: "insufficient" };
      const transfer = { transfer_id: input.transferId, source_account: String(s.account.login), destination_address: input.address, wallet_id: input.walletId, debit_usd: input.amount, credit_usdt: input.amount, created_at: input.createdAt };
      const { data: res, error: e2 } = await supabaseAdmin.rpc("account_crypto_debit", {
        p_account: accountId,
        p_expected: row.version, p_state: toShared(d.state) as unknown as Json, p_logs: collectLogs(d.state) as unknown as Json, p_transfer: transfer as unknown as Json,
      });
      if (e2) throw new Error(e2.message);
      if (res === "foreign_request") throw new Error("transfer_request_conflict");
      if (res === "ok" || res === "exists") {
        const t = await this.find(input.transferId);
        if (!t) throw new Error("Transfer missing after commit");
        return { kind: res, transfer: t };
      }
    }
    throw new Error("The terminal is busy, try again");
  },
  async updateDelivery(id, p) {
    const { error } = await supabaseAdmin.from("crypto_transfers").update({
      delivery_status: p.delivery, delivery_attempts: p.attempts, last_error: p.lastError, delivered_at: p.deliveredAt,
      ...(p.nextAttemptAt ? { next_attempt_at: p.nextAttemptAt } : {}),
    }).eq("transfer_id", id).eq("account_id", accountId).eq("delivery_status", "pending");
    if (error) throw new Error(error.message);
  },
  async duePending(nowIso) {
    const { data, error } = await supabaseAdmin.from("crypto_transfers").select("*").eq("account_id", accountId).eq("delivery_status", "pending").lte("next_attempt_at", nowIso).order("next_attempt_at").limit(25);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => toTransfer(r as Row, customerId));
  },
}; }

export function binanceeClient(): BinanceeClient {
  const base = (process.env["BINANCEE_URL"] ?? "").replace(/\/+$/, "");
  const key = process.env["BINANCEE_LINK_KEY"];
  if (!base || !key) throw new Error("Binancee link is not configured");
  const post = (path: string, body: unknown) => fetch(`${base}${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
  return {
    async resolve(address, customerId) {
      try {
        const r = await post("/api/public/binancee/resolve-address", { address, network: "TRC20", asset: "USDT", ...(customerId ? { customerId } : {}) });
        if (r.status === 404 || r.status === 422) return { kind: "rejected" };
        const j = (await r.json().catch(() => null)) as { ok?: boolean; walletId?: unknown } | null;
        if (r.status === 200 && j?.ok === true && typeof j.walletId === "string" && j.walletId) return { kind: "ok", walletId: j.walletId };
        return r.status >= 400 && r.status < 500 ? { kind: "rejected" } : { kind: "unavailable" };
      } catch { return { kind: "unavailable" }; }
    },
    async sendReceipt(body) {
      try {
        const r = await post("/api/public/binancee/receipt", body);
        return { status: r.status, body: await r.json().catch(() => null) };
      } catch (e) { return { status: 0, error: e instanceof Error ? e.message : "network error" }; }
    },
  };
}
