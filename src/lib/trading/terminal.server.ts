import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { fetchQuotes } from "@/lib/market/market.server";
import {
  advanceTo,
  applyCommand,
  collectLogs,
  fromShared,
  toShared,
  withRealQuotes,
  type Command,
  type CommandResult,
  type LogEntry,
  type LogData,
  type LogKind,
  type SharedState,
} from "./commands";
import { initialState } from "./ops";
import { OWNER_ACCOUNT_ID, freshAccountState } from "./account-scope";
import { applyRemoteConfig } from "./remote";
import { publicRemote, type RemoteConfig } from "./remote-config";
import { fundingFromDeals, liveAccountTotals } from "./funding";
import type { Deal, TerminalState } from "./types";
import { tenantBinding } from '@/lib/tenant.server';

/** Backfill funding metadata from all balance records, never a truncated history snapshot. */
export async function ensureAccountFunding(s: TerminalState, accountId: string): Promise<TerminalState> {
  if (s.account.deposit !== undefined && s.account.withdrawal !== undefined) return s;
  const deals: Pick<Deal, "type" | "profit">[] = [];
  for (let offset = 0; ; offset += 1000) {
    let query = accountId === OWNER_ACCOUNT_ID ? supabaseAdmin.from("terminal_log").select("data")
      : supabaseAdmin.from("account_logs").select("data").eq("account_id", accountId);
    const { data, error } = await query
      .eq("kind", "deal").eq("data->>type", "balance").order("id").range(offset, offset + 999);
    if (error) throw new Error("Could not load account funding");
    deals.push(...(data ?? []).map((row) => row.data as unknown as Deal));
    if ((data?.length ?? 0) < 1000) break;
  }
  const funding = deals.length ? fundingFromDeals(deals) : { deposit: s.account.balance, withdrawal: 0 };
  return { ...s, account: { ...s.account, ...funding } };
}

export interface TerminalSnapshot {
  customerId?: string;
  accountId?: string;
  tenantId?: string;
  shared: SharedState;
  logs: LogEntry[];
  /** True when `logs` is the complete recent history (first load or after a reset). */
  full: boolean;
  serverTime: number;
  result: CommandResult | null;
}

export async function loadAccount(accountId: string): Promise<{ state: Partial<SharedState>; version: number } | null> {
  const query = accountId === OWNER_ACCOUNT_ID
    ? supabaseAdmin.from("terminal").select("state, version").eq("id", 1)
    : supabaseAdmin.from("trading_accounts").select("state, version").eq("id", accountId);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(`Could not load terminal: ${error.message}`);
  if (!data) return null;
  return { state: data.state as unknown as Partial<SharedState>, version: data.version };
}

async function commit(accountId: string, expected: number, shared: SharedState, logs: unknown[], reset: boolean): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc("account_terminal_commit", {
    p_account: accountId,
    p_expected: expected,
    p_state: shared as unknown as Json,
    p_logs: logs as unknown as Json,
    p_reset: reset,
  });
  if (error) throw new Error(`Could not save terminal: ${error.message}`);
  return typeof data === "number" && data > 0;
}

async function readLogs(accountId: string, since: number): Promise<LogEntry[]> {
  const query = accountId === OWNER_ACCOUNT_ID
    ? supabaseAdmin.from("terminal_log").select("id, kind, data")
    : supabaseAdmin.from("account_logs").select("id, kind, data").eq("account_id", accountId);
  const { data, error } = await query
    .gt("id", since)
    .order("id", { ascending: false })
    .limit(since > 0 ? 1000 : 4000);
  if (error) throw new Error(`Could not load history: ${error.message}`);
  return (data ?? []).map((r) => ({ id: Number(r.id), kind: r.kind as LogKind, data: r.data as unknown as LogData }));
}

/**
 * Bring the shared terminal up to date (live prices + simulation), optionally run one command,
 * save it, and return what the phone needs to show.
 */
export async function runCycle(opts: { accountId: string; cmd?: Command; remoteConfig?: RemoteConfig; since?: number; epoch?: number; noLogs?: boolean }): Promise<TerminalSnapshot> {
  const { accountId } = opts;
  const binding = accountId === OWNER_ACCOUNT_ID
    ? await tenantBinding(accountId).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'owner_reviewed_mapping_required') return null;
      throw error;
    }) : await tenantBinding(accountId);
  const quotes = await fetchQuotes();
  let result: CommandResult | null = null;
  let shared: SharedState | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now();
    const row = await loadAccount(accountId);
    let s = row ? fromShared(row.state, now) : (accountId === OWNER_ACCOUNT_ID ? { ...initialState(now), hydrated: true } : freshAccountState(accountId, now));
    if (row && (row.state.account?.deposit === undefined || row.state.account.withdrawal === undefined)) {
      s = await ensureAccountFunding(s, accountId);
    }
    const startEpoch = row ? s.epoch : 0;
    s = withRealQuotes(s, quotes, now);
    s = advanceTo(s, now);
    if (opts.remoteConfig) s = applyRemoteConfig(s, opts.remoteConfig, now);
    if (opts.cmd) {
      const r = applyCommand(s, opts.cmd, now);
      s = r.state;
      result = r.result;
    }
    const logs = collectLogs(s);
    const next = toShared(s);
    const ok = await commit(accountId, row?.version ?? 0, next, logs, s.epoch !== startEpoch && startEpoch !== 0);
    if (ok) {
      shared = next;
      break;
    }
    // Another phone saved first. A plain refresh can just show that; a command must retry.
    if (!opts.cmd && !opts.remoteConfig && row) {
      const fresh = await loadAccount(accountId);
      if (fresh) {
        let state = fromShared(fresh.state, now);
        if (fresh.state.account?.deposit === undefined || fresh.state.account.withdrawal === undefined) {
          state = await ensureAccountFunding(state, accountId);
        }
        shared = toShared(state);
        break;
      }
    }
  }
  if (!shared) throw new Error("The terminal is busy, try again");

  const full = !opts.since || opts.epoch !== shared.epoch;
  const logs = opts.noLogs ? [] : await readLogs(accountId, full ? 0 : (opts.since ?? 0));
  const totals = liveAccountTotals(shared);
  const remote = publicRemote(shared.remote);
  return { accountId, customerId: await (await import('@/lib/licensing/customer.server')).customerForAccount(accountId), ...(binding ? { tenantId: binding.tenant_id } : {}), shared: { ...shared, remote: remote ? { ...remote, config: {
    ...remote.config, historyDeposit: totals.deposit, charge: totals.withdrawal, balance: totals.balance,
  } } : null }, logs, full, serverTime: Date.now(), result };
}

export async function loadPositionTickets(accountId: string): Promise<number[]> {
  const row = await loadAccount(accountId);
  return (row?.state.positions ?? []).map((p) => p.ticket);
}
