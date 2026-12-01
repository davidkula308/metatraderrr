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
import { applyRemoteConfig } from "./remote";
import { publicRemote, type RemoteConfig } from "./remote-config";
import { fundingFromDeals, liveAccountTotals } from "./funding";
import type { Deal, TerminalState } from "./types";
import { OWNER_ACCOUNT } from '@/lib/licensing/accounts';

/** Backfill funding metadata from all balance records, never a truncated history snapshot. */
export async function ensureAccountFunding(s: TerminalState, accountId = OWNER_ACCOUNT): Promise<TerminalState> {
  if (s.account.deposit !== undefined && s.account.withdrawal !== undefined) return s;
  const deals: Pick<Deal, "type" | "profit">[] = [];
  for (let offset = 0; ; offset += 1000) {
    const query = accountId === OWNER_ACCOUNT ? supabaseAdmin.from('terminal_log').select('data') : supabaseAdmin.from('account_logs').select('data').eq('account_id', accountId);
    const { data, error } = await query.eq("kind", "deal").eq("data->>type", "balance").order("id").range(offset, offset + 999);
    if (error) throw new Error("Could not load account funding");
    deals.push(...(data ?? []).map((row) => row.data as unknown as Deal));
    if ((data?.length ?? 0) < 1000) break;
  }
  const funding = deals.length ? fundingFromDeals(deals) : { deposit: s.account.balance, withdrawal: 0 };
  return { ...s, account: { ...s.account, ...funding } };
}

export interface TerminalSnapshot {
  accountId?: string;
  shared: SharedState;
  logs: LogEntry[];
  /** True when `logs` is the complete recent history (first load or after a reset). */
  full: boolean;
  serverTime: number;
  result: CommandResult | null;
}

/** Longest stretch of missed time simulated in one request; older idle time is skipped. */
export const MAX_CATCH_UP_MS = 20_000;
/** Bound catch-up work so a long-unvisited running account can always be opened again. */
export function boundedCatchUp<T extends { lastTick: number }>(s: T, now: number): T {
  return s.lastTick && now - s.lastTick > MAX_CATCH_UP_MS ? { ...s, lastTick: now - MAX_CATCH_UP_MS } : s;
}

async function load(accountId: string): Promise<{ state: Partial<SharedState>; version: number } | null> {
  const { data, error } = accountId === OWNER_ACCOUNT
    ? await supabaseAdmin.from('terminal').select('state, version').eq('id', 1).maybeSingle()
    : await supabaseAdmin.from('trading_accounts').select('state, version').eq('id', accountId).maybeSingle();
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
  const query = accountId === OWNER_ACCOUNT ? supabaseAdmin.from('terminal_log').select('id, kind, data') : supabaseAdmin.from('account_logs').select('id, kind, data').eq('account_id', accountId);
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
  // Commands use the durable latest quotes; external price services must not delay HFT starts.
  const quotes = opts.cmd || opts.remoteConfig ? null : await fetchQuotes();
  let result: CommandResult | null = null;
  let shared: SharedState | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now();
    const row = await load(opts.accountId);
    const fresh = initialState(now);
    // A new customer never inherits the owner's name, funding, trades or settings.
    let s = row ? fromShared(row.state, now) : { ...fresh, hydrated: true,
      ...(opts.accountId !== OWNER_ACCOUNT ? { account: { name: 'Trading account', login: opts.accountId.slice(0, 8), server: 'MetaTrader', leverage: fresh.account.leverage, balance: 0, deposit: 0, withdrawal: 0 }, deals: [] } : {}) };
    if (row && (row.state.account?.deposit === undefined || row.state.account.withdrawal === undefined)) {
      s = await ensureAccountFunding(s, opts.accountId);
    }
    const startEpoch = row ? s.epoch : 0;
    if (quotes) s = withRealQuotes(s, quotes, now);
    else if (Object.keys(s.display).length === 0) s = withRealQuotes(s, await fetchQuotes(), now);
    s = advanceTo(boundedCatchUp(s, now), now);
    if (opts.remoteConfig) s = applyRemoteConfig(s, opts.remoteConfig, now);
    if (opts.cmd) {
      const r = applyCommand(s, opts.cmd, now);
      s = r.state;
      result = r.result;
    }
    const logs = collectLogs(s);
    const next = toShared(s);
    const ok = await commit(opts.accountId, row?.version ?? 0, next, logs, s.epoch !== startEpoch && startEpoch !== 0);
    if (ok) {
      shared = next;
      break;
    }
    // Another phone saved first. A plain refresh can just show that; a command must retry.
    if (!opts.cmd && !opts.remoteConfig && row) {
      const fresh = await load(opts.accountId);
      if (fresh) {
        let state = fromShared(fresh.state, now);
        if (fresh.state.account?.deposit === undefined || fresh.state.account.withdrawal === undefined) {
          state = await ensureAccountFunding(state, opts.accountId);
        }
        shared = toShared(state);
        break;
      }
    }
  }
  if (!shared) throw new Error("The terminal is busy, try again");

  const full = !opts.since || opts.epoch !== shared.epoch;
  const logs = opts.noLogs ? [] : await readLogs(opts.accountId, full ? 0 : (opts.since ?? 0));
  const totals = liveAccountTotals(shared);
  const remote = publicRemote(shared.remote);
  return { accountId: opts.accountId, shared: { ...shared, remote: remote ? { ...remote, config: {
    ...remote.config, historyDeposit: totals.deposit, charge: totals.withdrawal, balance: totals.balance,
  } } : null }, logs, full, serverTime: Date.now(), result };
}

export async function loadPositionTickets(accountId: string): Promise<number[]> {
  const row = await load(accountId);
  return (row?.state.positions ?? []).map((p) => p.ticket);
}

export async function tickAccounts() {
  // Only accounts with open trades or a running bot need background time; idle ones advance when opened.
  const due = await supabaseAdmin.rpc('accounts_due_for_tick');
  if (due.error) throw new Error('Could not load customer accounts');
  const queue = [OWNER_ACCOUNT, ...(due.data ?? []).filter(id => id !== OWNER_ACCOUNT)];
  const deadline = Date.now() + 20_000;
  let updated = 0;
  // A few at a time, longest-waiting first, so one slow account cannot starve the rest.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let accountId = queue.shift(); accountId && Date.now() < deadline; accountId = queue.shift()) {
      try { await runCycle({ accountId, noLogs: true }); updated++; }
      catch { console.error('[tick] account refresh unavailable'); }
    }
  }));
  return updated;
}
