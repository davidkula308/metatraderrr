import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { fetchQuotes } from "@/lib/market/market.server";
import {
  advanceTo,
  applyCommand,
  collectLogs,
  fromShared,
  pruneSynthetic,
  syntheticNeeds,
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
import { fetchDerivQuotes, loadDerivSymbols } from "@/lib/market/deriv.server";
import { findSpec, resolveSymbol, syntheticRows, type SyntheticRow } from "@/lib/market/symbols";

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
  /** Deriv indices this snapshot mentions, so a phone can label and round them. */
  symbols?: SyntheticRow[];
  /** Set when this reply is the linked broker account: its revision and newest deal time. */
  broker?: { rev: number; mark: number };
  /** Set instead of `broker` when the broker could not be read: the phone keeps what it shows. */
  brokerFault?: { code: "relink" | "not_found" | "offline"; retryAfter?: number };
}

/** Deriv indices each account used last, so their prices are requested alongside the pairs. */
const derivHint = new Map<string, string[]>();
/** A command waits for a Deriv price only when the saved one is older than this. */
const DERIV_COMMAND_STALE_MS = 3000;

/** Pairs each account is trading or showing, so its next reading asks the tick feed for those first. */
const quoteHint = new Map<string, string[]>();
function rememberPairs(accountId: string, s: Pick<TerminalState, "admin" | "engine" | "positions">): void {
  if (quoteHint.size > 2000) quoteHint.clear();
  quoteHint.set(accountId, [...new Set([s.admin.symbol, s.engine.config.symbol, ...s.positions.map((p) => p.symbol)])].filter(Boolean));
}

/** Price the Deriv indices the account uses from Deriv's own ticks, and forget the ones it stopped using. */
async function withDerivQuotes(input: TerminalState, opts: CycleOptions, now: number, command: boolean): Promise<TerminalState> {
  const asked = [
    opts.cmd?.t === "open" ? opts.cmd.symbol : undefined,
    opts.cmd?.t === "admin" ? opts.cmd.patch.symbol : undefined,
    opts.remoteConfig?.symbol,
  ];
  const named = [input.admin.symbol, input.engine.config.symbol, ...input.positions.map((p) => p.symbol), ...asked];
  // A saved name this server does not know yet may be an index Deriv added after the bundled list.
  if (named.some((n) => n && !findSpec(n))) await loadDerivSymbols(true);
  const needed = syntheticNeeds(input, asked);
  if (needed.length) derivHint.set(opts.accountId, needed);
  else derivHint.delete(opts.accountId);
  if (derivHint.size > 2000) derivHint.clear();
  const s = pruneSynthetic(input, needed);
  if (needed.length === 0) return s;
  if (command && needed.every((n) => now - (s.real[n]?.time ?? 0) < DERIV_COMMAND_STALE_MS)) return s;
  const quotes = await fetchDerivQuotes(needed, command ? 2000 : 2500);
  return quotes.length ? withRealQuotes(s, quotes, now) : s;
}

/** Longest stretch of missed time simulated in one request; older idle time is skipped. */
export const MAX_CATCH_UP_MS = 20_000;
/** Bound catch-up work so a long-unvisited running account can always be opened again. */
export function boundedCatchUp<T extends { lastTick: number }>(s: T, now: number, limit = MAX_CATCH_UP_MS): T {
  return s.lastTick && now - s.lastTick > limit ? { ...s, lastTick: now - limit } : s;
}
/** A phone or controller that comes back after a pause or a page refresh replays only this much: at most
 *  one group's worth of time, so the trades it missed never arrive together. */
export const LIVE_CATCH_UP_MS = 1_000;

/** The database could not be reached or could not accept the save; callers may retry. */
export class TerminalUnavailableError extends Error {}

type Row = { state: Partial<SharedState>; version: number };
/** Longest a command keeps trying to save before reporting the database as unavailable. */
const COMMAND_WINDOW_MS = 5_000;
/** While a command is being applied, readings and ticks stand aside for at most this long. */
const COMMAND_HOLD_MS = 10_000;
/** A reading that arrives this soon after a save shows that save instead of writing again. */
const FRESH_SAVE_MS = 150;
/** Before the queued-save functions exist in a database, the version-checked save still works. */
const MISSING_FUNCTION = "PGRST202";
let unqueued = false;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function load(accountId: string): Promise<Row | null> {
  const { data, error } = accountId === OWNER_ACCOUNT
    ? await supabaseAdmin.from('terminal').select('state, version').eq('id', 1).maybeSingle()
    : await supabaseAdmin.from('trading_accounts').select('state, version').eq('id', accountId).maybeSingle();
  if (error) throw new TerminalUnavailableError(`Could not load terminal: ${error.message}`);
  if (!data) return null;
  return { state: data.state as unknown as Partial<SharedState>, version: data.version };
}

/** Claim the account's short command turn and read its row in the same database step. */
async function beginCommand(accountId: string, first: boolean): Promise<Row | null> {
  if (unqueued) return load(accountId);
  // Each waiting command is counted once, so refreshes resume only after the last of them has saved.
  const { data, error } = await supabaseAdmin.rpc("account_command_begin", { p_account: accountId, p_hold_ms: COMMAND_HOLD_MS, p_first: first });
  if (error?.code === MISSING_FUNCTION) { unqueued = true; return load(accountId); }
  if (error) throw new TerminalUnavailableError(`Could not load terminal: ${error.message}`);
  if (!data) return null;
  return data as unknown as Row;
}

/** Saves queue per account in the database; readings and ticks yield while a command holds its turn. */
async function save(accountId: string, expected: number, shared: SharedState, logs: unknown[], reset: boolean, command: boolean): Promise<boolean> {
  const args = { p_account: accountId, p_expected: expected, p_state: shared as unknown as Json, p_logs: logs as unknown as Json, p_reset: reset };
  let { data, error } = unqueued ? { data: null, error: null } : await supabaseAdmin.rpc("account_terminal_save", { ...args, p_command: command });
  if (error?.code === MISSING_FUNCTION) unqueued = true;
  if (unqueued) ({ data, error } = await supabaseAdmin.rpc("account_terminal_commit", args));
  if (error) throw new TerminalUnavailableError(`Could not save terminal: ${error.message}`);
  return typeof data === "number" && data > 0;
}

/** The database hands back at most this many rows per request, whatever limit is asked for. */
const LOG_PAGE = 1000;
/** How much of each list a phone gets when it loads an account afresh. */
const FULL_READ: { kind: LogKind; balance?: true; rows: number }[] = [
  { kind: "history", rows: 2000 }, { kind: "deal", rows: 2500 }, { kind: "order", rows: 2500 }, { kind: "journal", rows: 400 },
  // Deposits and withdrawals are kept for good, however many trades came after them.
  { kind: "deal", balance: true, rows: 1000 },
];

async function readLogs(accountId: string, since: number): Promise<LogEntry[]> {
  type Raw = { id: number; kind: string; data: unknown };
  const page = async (part: { kind: LogKind; balance?: true } | null, after: number, before: number | null, rows: number): Promise<Raw[]> => {
    let query = accountId === OWNER_ACCOUNT ? supabaseAdmin.from('terminal_log').select('id, kind, data') : supabaseAdmin.from('account_logs').select('id, kind, data').eq('account_id', accountId);
    if (part) query = query.eq("kind", part.kind);
    if (part?.balance) query = query.eq("data->>type", "balance");
    if (before !== null) query = query.lt("id", before);
    const { data, error } = await query.gt("id", after).order("id", { ascending: false }).limit(rows);
    if (error) throw new TerminalUnavailableError(`Could not load history: ${error.message}`);
    return data ?? [];
  };
  let raw: Raw[];
  if (since > 0) raw = await page(null, since, null, LOG_PAGE);
  else {
    // A busy account writes thousands of rows an hour: each list is read on its own, page by page, so
    // journal lines and newer trades never push closed trades or balance records out of the reply.
    const lists = await Promise.all(FULL_READ.map(async (part) => {
      const got: Raw[] = [];
      let before: number | null = null;
      while (got.length < part.rows) {
        const asked = Math.min(LOG_PAGE, part.rows - got.length);
        const rows = await page(part, 0, before, asked);
        got.push(...rows);
        const last = rows[rows.length - 1];
        if (rows.length < asked || !last) break;
        before = Number(last.id);
      }
      return got;
    }));
    const seen = new Set<number>();
    raw = lists.flat().filter((r) => !seen.has(Number(r.id)) && Boolean(seen.add(Number(r.id))));
  }
  return raw.map((r) => ({ id: Number(r.id), kind: r.kind as LogKind, data: r.data as unknown as LogData }));
}

async function hydrate(accountId: string, row: Row | null, now: number): Promise<TerminalState> {
  const fresh = initialState(now);
  // A new customer never inherits the owner's name, funding, trades or settings.
  const s = row ? fromShared(row.state, now) : { ...fresh, hydrated: true,
    ...(accountId !== OWNER_ACCOUNT ? { account: { name: 'Trading account', login: accountId.slice(0, 8), server: 'MetaTrader', leverage: fresh.account.leverage, balance: 0, deposit: 0, withdrawal: 0 }, deals: [] } : {}) };
  return row && (row.state.account?.deposit === undefined || row.state.account.withdrawal === undefined) ? ensureAccountFunding(s, accountId) : s;
}

/** Open trades or a bot in any live stage: the only time a reading has something to save. */
const isLive = (s: TerminalState) => s.positions.length > 0 || Boolean(s.remote?.active) || !["idle", "finished"].includes(s.engine.status);

export interface CycleOptions {
  accountId: string; cmd?: Command; remoteConfig?: RemoteConfig; since?: number; epoch?: number; noLogs?: boolean;
  /** Controller readings: an idle account is read without being written. */
  idleRead?: boolean;
  /** Background tick: give up this turn when anything else changed the account. */
  background?: boolean;
  /** Deriv indices the phone is showing; priced for the reply only, never saved. */
  watch?: string[];
}

/** One pass over the account. Returns null only when a background tick stood aside. */
async function cycle(opts: CycleOptions): Promise<{ shared: SharedState; result: CommandResult | null; saved: boolean } | null> {
  const command = Boolean(opts.cmd || opts.remoteConfig);
  // Commands use the durable latest quotes; external price services must not delay HFT starts.
  const hint = command ? undefined : derivHint.get(opts.accountId);
  const hinted = hint ? fetchDerivQuotes(hint) : null;
  let quotes = command ? null : await fetchQuotes(quoteHint.get(opts.accountId));
  await hinted;
  const deadline = Date.now() + COMMAND_WINDOW_MS;
  let claimed = false;
  try {
    for (let attempt = 0; ; attempt++) {
      const now = Date.now();
      // Every attempt starts from the freshly saved row, so a command is re-applied, never merged.
      const row = command ? await beginCommand(opts.accountId, !claimed) : await load(opts.accountId);
      claimed = command;
      let s = await hydrate(opts.accountId, row, now);
      const startEpoch = row ? s.epoch : 0;
      rememberPairs(opts.accountId, s);
      if (!quotes && Object.keys(s.display).length === 0) quotes = await fetchQuotes(quoteHint.get(opts.accountId));
      if (quotes) s = withRealQuotes(s, quotes, now);
      s = await withDerivQuotes(s, opts, now, command);
      if (opts.idleRead && row && !isLive(s)) return { shared: toShared(s), result: null, saved: false };
      // Many phones and controllers polling one account share the latest save rather than each writing it.
      if (!command && row && now - s.lastTick < FRESH_SAVE_MS) return { shared: toShared(s), result: null, saved: false };
      s = advanceTo(boundedCatchUp(s, now, opts.background ? MAX_CATCH_UP_MS : LIVE_CATCH_UP_MS), now);
      if (opts.remoteConfig) s = applyRemoteConfig(s, opts.remoteConfig, now);
      let result: CommandResult | null = null;
      if (opts.cmd) {
        const r = applyCommand(s, opts.cmd, now);
        s = r.state;
        result = r.result;
      }
      const next = toShared(s);
      if (await save(opts.accountId, row?.version ?? 0, next, collectLogs(s), s.epoch !== startEpoch && startEpoch !== 0, command)) {
        claimed = false;
        return { shared: next, result, saved: true };
      }
      if (!command) {
        // Someone else saved first. A tick skips its turn; a reading shows what was just saved.
        if (opts.background) return null;
        const saved = await load(opts.accountId);
        if (!saved) throw new Error("Account is not available");
        return { shared: toShared(await hydrate(opts.accountId, saved, now)), result: null, saved: false };
      }
      if (Date.now() >= deadline) throw new TerminalUnavailableError("The terminal is busy, try again");
      // Short, growing, randomised wait so queued commands do not retry in step.
      await pause(30 + Math.random() * (Math.min(150, 50 + attempt * 20) - 30));
    }
  } catch (error) {
    // A rejected command must not keep readings and ticks waiting for its turn to lapse.
    if (claimed && !unqueued) await supabaseAdmin.rpc("account_command_release", { p_account: opts.accountId }).then(() => undefined, () => undefined);
    throw error;
  }
}

/**
 * Bring the shared terminal up to date (live prices + simulation), optionally run one command,
 * save it, and return what the phone needs to show.
 */
export async function runCycle(opts: CycleOptions): Promise<TerminalSnapshot> {
  const done = await cycle({ ...opts, background: false });
  if (!done) throw new TerminalUnavailableError("The terminal is busy, try again");
  let { shared } = done;
  const { result } = done;
  const watch = [...new Set((opts.watch ?? []).map((n) => resolveSymbol(n)).filter((n): n is string => n !== null))]
    .filter((n) => findSpec(n)?.kind === "synthetic" && !shared.display[n]);
  if (watch.length) {
    const extra = await fetchDerivQuotes(watch);
    if (extra.length) shared = withRealQuotes(shared, extra, Date.now());
  }
  const symbols = syntheticRows(Object.keys(shared.display));

  const full = !opts.since || opts.epoch !== shared.epoch;
  const logs = opts.noLogs ? [] : await readLogs(opts.accountId, full ? 0 : (opts.since ?? 0));
  const totals = liveAccountTotals(shared);
  const remote = publicRemote(shared.remote);
  return { accountId: opts.accountId, shared: { ...shared, remote: remote ? { ...remote, config: {
    ...remote.config, historyDeposit: totals.deposit, charge: totals.withdrawal, balance: totals.balance,
  } } : null }, logs, full, serverTime: Date.now(), result, ...(symbols.length ? { symbols } : {}) };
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
      // A customer's command or reading that saved first keeps its result; this account waits for the next tick.
      try { if ((await cycle({ accountId, background: true }))?.saved) updated++; }
      catch { console.error('[tick] account refresh unavailable'); }
    }
  }));
  return updated;
}
