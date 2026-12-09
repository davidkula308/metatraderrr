import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { advanceTo, collectLogs, fromShared, toShared, type SharedState } from "@/lib/trading/commands";
import { debitState, type BinanceeClient, type Transfer, type TransferStore } from "./transfers";
import { assertBinanceEnvironment, CryptoAccessError, type CryptoAccount } from "./access";
import { identityAuthorityForHash } from '@/lib/licensing/accounts.server';
import { proofForIdentity, requireCurrentIdentity } from '@/lib/licensing/identity.server';
import { boundedCatchUp, LIVE_CATCH_UP_MS } from "@/lib/trading/terminal.server";
import { fundingFromDeals } from "@/lib/trading/funding";
import type { Deal } from "@/lib/trading/types";
import { round2, summarize } from "@/lib/trading/calc";

type Row = { transfer_id: string; source_account: string; destination_address: string; wallet_id: string; debit_usd: number; credit_usdt: number; status: string; delivery_status: string; delivery_attempts: number; created_at: string };
const toTransfer = (r: Row): Transfer => ({
  transferId: r.transfer_id, sourceAccount: r.source_account, address: r.destination_address, walletId: r.wallet_id,
  debitUsd: Number(r.debit_usd), creditUsdt: Number(r.credit_usdt), status: r.status as Transfer["status"],
  delivery: r.delivery_status as Transfer["delivery"], attempts: r.delivery_attempts, createdAt: new Date(r.created_at).toISOString(),
});

export const dbTransferStore: TransferStore = {
  async find(id) {
    const { data, error } = await supabaseAdmin.from("crypto_transfers").select("*").eq("transfer_id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toTransfer(data as Row) : null;
  },
  async debit() { throw new CryptoAccessError(401, "customer_connection_required"); },
  async updateDelivery(id, p) {
    const { error } = await supabaseAdmin.from("crypto_transfers").update({
      delivery_status: p.delivery, delivery_attempts: p.attempts, last_error: p.lastError, delivered_at: p.deliveredAt,
      ...(p.nextAttemptAt ? { next_attempt_at: p.nextAttemptAt } : {}),
    }).eq("transfer_id", id).eq("delivery_status", "pending").eq("status", "debited");
    if (error) throw new Error(error.message);
  },
  async duePending(nowIso) {
    const { data, error } = await supabaseAdmin.from("crypto_transfers").select("*").eq("delivery_status", "pending").eq("status", "debited").eq("channel", "receipt").lte("next_attempt_at", nowIso).order("next_attempt_at").limit(25);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => toTransfer(r as Row));
  },
};

export async function readCryptoAccount(account: CryptoAccount) {
  const { data, error } = await supabaseAdmin.from("trading_accounts").select("state,version").eq("id", account.accountId).maybeSingle();
  if (error || !data) throw new CryptoAccessError(503, "customer_account_unavailable");
  const saved = data.state as unknown as Partial<SharedState>;
  if (String(saved.account?.login) !== account.sourceAccount) throw new CryptoAccessError(409, "source_account_changed");
  return { shared: toShared(fromShared(saved, Date.now())), logs: [], full: false, serverTime: Date.now(), result: null };
}

/** Live totals for a verified account, advanced to now so floating profit is current. */
export async function accountTotals(account: CryptoAccount) {
  const { data, error } = await supabaseAdmin.from("trading_accounts").select("state").eq("id", account.accountId).maybeSingle();
  if (error || !data) throw new CryptoAccessError(503, "customer_account_unavailable");
  const now = Date.now();
  const sh = toShared(advanceTo(boundedCatchUp(fromShared(data.state as unknown as Partial<SharedState>, now), now, LIVE_CATCH_UP_MS), now));
  const sum = summarize(sh.account.balance, sh.positions, sh.display, sh.account.leverage);
  return { balance: round2(sum.balance), equity: round2(sum.equity), freeMargin: round2(sum.freeMargin) };
}

export async function customerTransfer(accountId: string, transferId: string) {
  const { data, error } = await supabaseAdmin.from('crypto_transfers').select('*').eq('transfer_id', transferId).eq('account_id', accountId).maybeSingle();
  if (error) throw new Error('Transfer lookup unavailable');
  return data ? toTransfer(data as Row) : null;
}

/** Debiting always requires a server-verified account; there is no global fallback. */
export function accountTransferStore(account: CryptoAccount): TransferStore {
  return {
    ...dbTransferStore,
    async find(id) {
      const { data, error } = await supabaseAdmin.from("crypto_transfers").select("*").eq("transfer_id", id).eq("account_id", account.accountId).maybeSingle();
      if (error) throw new Error("Transfer lookup unavailable");
      if (!data) return null;
      const transfer = toTransfer(data as Row);
      if (transfer.sourceAccount !== account.sourceAccount) throw new CryptoAccessError(409, "source_account_changed");
      return transfer;
    },
    async debit(input) {
      for (let attempt = 0; attempt < 5; attempt++) {
        await requireCurrentIdentity(account);
        const now = Date.now();
        const { data: row, error } = await supabaseAdmin.from("trading_accounts").select("state,version").eq("id", account.accountId).maybeSingle();
        if (error || !row) throw new CryptoAccessError(503, "customer_account_unavailable");
        const saved = row.state as unknown as Partial<SharedState>;
        if (String(saved.account?.login) !== account.sourceAccount) throw new CryptoAccessError(409, "source_account_changed");
        let state = fromShared(saved, now);
        if (saved.account?.deposit === undefined || saved.account.withdrawal === undefined) {
          const deals: Pick<Deal, "type" | "profit">[] = [];
          for (let offset = 0; ; offset += 1000) {
            const logs = await supabaseAdmin.from("account_logs").select("data").eq("account_id", account.accountId).eq("kind", "deal").eq("data->>type", "balance").order("id").range(offset, offset + 999);
            if (logs.error) throw new CryptoAccessError(503, "customer_funding_unavailable");
            deals.push(...(logs.data ?? []).map((r) => r.data as unknown as Deal));
            if ((logs.data?.length ?? 0) < 1000) break;
          }
          state = { ...state, account: { ...state.account, ...(deals.length ? fundingFromDeals(deals) : { deposit: state.account.balance, withdrawal: 0 }) } };
        }
        // Missed time is replayed with the same short limit as any other request, never as a burst of trades.
        state = advanceTo(boundedCatchUp(state, now, LIVE_CATCH_UP_MS), now);
        const debit = debitState(state, input.amount, now, input.comment);
        if (!debit) return { kind: "insufficient" };
        const transfer = { transfer_id: input.transferId, account_id: account.accountId, source_account: account.sourceAccount, destination_address: input.address, wallet_id: input.walletId, debit_usd: input.amount, credit_usdt: input.amount, created_at: new Date(now).toISOString(), ...(input.channel ? { channel: input.channel } : {}) };
        const result = await supabaseAdmin.rpc("account_crypto_debit", { p_account: account.accountId, p_expected: row.version, p_state: toShared(debit.state) as unknown as Json, p_logs: collectLogs(debit.state) as unknown as Json, p_transfer: transfer as unknown as Json });
        if (result.error) { console.error("account_crypto_debit failed", { transferId: input.transferId, code: result.error.code, message: result.error.message, details: result.error.details, hint: result.error.hint }); throw new CryptoAccessError(503, "crypto_commit_unavailable"); }
        if (result.data === "foreign_request") throw new CryptoAccessError(409, "request_id_conflict");
        if (result.data === "ok" || result.data === "exists") {
          const stored = await this.find(input.transferId);
          if (!stored) throw new CryptoAccessError(409, "request_id_conflict");
          return { kind: result.data, transfer: stored };
        }
      }
      throw new CryptoAccessError(503, "account_busy");
    },
    async duePending(nowIso) {
      const { data, error } = await supabaseAdmin.from("crypto_transfers").select("*").eq("account_id", account.accountId).eq("status", "debited").eq("delivery_status", "pending").eq("channel", "receipt").lte("next_attempt_at", nowIso).limit(25);
      if (error) throw new Error("Transfer lookup unavailable");
      return (data ?? []).map((r) => toTransfer(r as Row));
    },
    async updateDelivery(id, patch) {
      if (!await this.find(id)) throw new CryptoAccessError(403, "transfer_not_owned");
      await dbTransferStore.updateDelivery(id, patch);
    },
  };
}

export function binanceeClient(account?: CryptoAccount): BinanceeClient {
  const base = (process.env["BINANCEE_URL"] ?? "").replace(/\/+$/, "");
  const key = process.env["BINANCEE_LINK_KEY"];
  if (!base || !key) throw new Error("Binancee link is not configured");
  const post = async (path: string, body: unknown, authority: CryptoAccount) => {
    const { proof } = await proofForIdentity(authority);
    return fetch(`${base}${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", 'X-MT5-Identity-Proof': proof }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000), redirect: "manual",
    });
  };
  return {
    async authorize(input) {
      if (!account) return { ok: false, status: 401, error: "customer_connection_required" };
      try {
        // Existing Binance upsert checks all immutable intent fields before
        // returning its decision; never infer approval from a notification.
        const r = await post("/api/public/binancee/withdrawal-intent", { requestId: input.requestId, sourceApp: "exness", sourceAccount: account.sourceAccount, address: input.address, asset: "USDT", network: "TRC20", amount: input.amount }, account);
        const j = await r.json().catch(() => null) as { ok?: boolean; status?: string; requestId?: string; environmentId?: unknown; error?: string } | null;
        if (r.status === 403 && j?.error === 'administrator_review_required') return { ok: false, status: 409, error: 'withdrawal_awaiting_approval' };
        if (!r.ok) return { ok: false, status: r.status === 401 || r.status === 409 ? r.status : 503, error: r.status === 409 ? "approved_parameters_conflict" : "approval_unavailable" };
        if (j?.ok !== true || j.requestId !== input.requestId) return { ok: false, status: 503, error: "approval_unavailable" };
        assertBinanceEnvironment(j, account.environmentId);
        if (j.status !== "approved") return { ok: false, status: 409, error: j.status === "declined" ? "withdrawal_declined" : "withdrawal_awaiting_approval" };
        return { ok: true };
      } catch (error) { return { ok: false, status: error instanceof CryptoAccessError ? error.status : 503, error: error instanceof CryptoAccessError ? error.message : 'approval_unavailable' }; }
    },
    async resolve(address) {
      if (!account) throw new CryptoAccessError(401, "customer_connection_required");
      try {
        const r = await post("/api/public/binancee/resolve-address", { address, network: "TRC20", asset: "USDT" }, account);
        if (r.status === 401) throw new CryptoAccessError(401, "binancee_link_unauthorized");
        if (r.status === 409) throw new CryptoAccessError(409, "destination_conflict");
        if (r.status === 404 || r.status === 422) return { kind: "rejected" };
        const j = (await r.json().catch(() => null)) as { ok?: boolean; walletId?: unknown; environmentId?: unknown; error?: unknown } | null;
        if (r.status === 403 && j?.error === 'administrator_review_required') throw new CryptoAccessError(409, 'withdrawal_awaiting_approval');
        if (r.status === 200 && j?.ok === true) {
          assertBinanceEnvironment(j, account.environmentId);
          if (typeof j.walletId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(j.walletId)) return { kind: "ok", walletId: j.walletId };
        }
        return r.status >= 400 && r.status < 500 ? { kind: "rejected" } : { kind: "unavailable" };
      } catch (error) { if (error instanceof CryptoAccessError) throw error; return { kind: "unavailable" }; }
    },
    async sendReceipt(body) {
      try {
        // Scheduled retries recover the transfer's account, never a global customer.
        const value = body as { transferId?: unknown; sourceAccount?: unknown } | null;
        if (typeof value?.transferId !== 'string' || typeof value.sourceAccount !== 'string') throw new CryptoAccessError(403, 'transfer_not_owned');
        const transfer = await supabaseAdmin.from('crypto_transfers').select('account_id,source_account').eq('transfer_id', value.transferId).maybeSingle();
        if (transfer.error || !transfer.data || transfer.data.source_account !== value.sourceAccount || (account && transfer.data.account_id !== account.accountId)) throw new CryptoAccessError(403, 'transfer_not_owned');
        let authority = account;
        if (!authority) {
          const license = await supabaseAdmin.from('app_licenses').select('account_access_version').eq('id', transfer.data.account_id).maybeSingle();
          if (license.error || !license.data) throw new CryptoAccessError(403, 'customer_connection_required');
          let connection = await supabaseAdmin.from('account_connections').select('token_hash').eq('account_id', transfer.data.account_id).eq('scope', 'broker-write').eq('license_version', license.data.account_access_version).maybeSingle();
          if (!connection.error && !connection.data) {
            connection = await supabaseAdmin.from('account_pairing_connections').select('token_hash').eq('account_id', transfer.data.account_id).eq('scope', 'broker-write').eq('license_version', license.data.account_access_version).limit(1).maybeSingle();
            if (!connection.error && !connection.data) connection = await supabaseAdmin.from('account_installation_connections').select('token_hash').eq('account_id', transfer.data.account_id).eq('scope', 'broker-write').eq('license_version', license.data.account_access_version).limit(1).maybeSingle();
          }
          if (connection.error || !connection.data) throw new CryptoAccessError(403, 'customer_connection_required');
          const identity = await identityAuthorityForHash(connection.data.token_hash, ['broker-write'], 'exness');
          authority = { ...identity, accountId: identity.environmentId };
        }
        if (authority.sourceAccount !== value.sourceAccount) throw new CryptoAccessError(409, 'source_account_changed');
        const r = await post("/api/public/binancee/receipt", body, authority);
        return { status: r.status, body: await r.json().catch(() => null) };
      } catch (e) { return { status: 0, error: e instanceof Error ? e.message : "network error" }; }
    },
  };
}
