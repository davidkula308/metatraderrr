import { acceptedLot, findSpec, getSpec } from "@/lib/market/symbols";
import type { Side } from "./calc";
import { engineTick, startEngine, stopEngineNow } from "./engine";
import { balanceOperation, closePositions, computeDisplay, initialState, openPosition, setAccountDeposit } from "./ops";
import type { Account, AdminConfig, ClosedPosition, Deal, JournalEntry, OrderRec, RealQuote, TerminalState } from "./types";
import { remoteTick } from "./remote";

/** Everything a phone can ask the shared terminal to do. */
export type Command =
  | { t: "open"; symbol: string; side: Side; volume: number }
  | { t: "close"; tickets: number[] }
  | { t: "admin"; patch: Partial<AdminConfig> }
  | { t: "account"; patch: Partial<Pick<Account, "name" | "login" | "server" | "leverage">> }
  | { t: "start" }
  | { t: "pause" }
  | { t: "resume" }
  | { t: "stop" }
  | { t: "setBalance"; value: number }
  | { t: "setDeposit"; value: number }
  | { t: "brokerDeposit"; amount: number; requestId: string }
  | { t: "withdraw"; amount: number }
  | { t: "balanceRecord" }
  | { t: "reset"; value: number };

const ADMIN_ONLY = new Set<Command["t"]>(["admin", "account", "start", "pause", "resume", "stop", "setBalance", "setDeposit", "brokerDeposit", "withdraw", "reset", "balanceRecord"]);

const REPORTED_ADMIN_KEYS = ["openStyle", "batchSize", "cooldownAfter", "cooldownSeconds", "lossSeconds", "profitSeconds", "mode", "trades", "lot", "symbol"] as const;
const remoteStamp = (value: number | string | undefined) => typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) || 0 : 0;

export function needsAdmin(cmd: Command): boolean {
  return ADMIN_ONLY.has(cmd.t);
}

export interface CommandResult {
  ticket?: number | null;
  profit?: number;
  count?: number;
}

export function applyCommand(s: TerminalState, cmd: Command, now: number): { state: TerminalState; result: CommandResult } {
  switch (cmd.t) {
    case "open": {
      const { state, ticket } = openPosition(s, cmd.symbol, cmd.side, cmd.volume, now);
      return { state, result: { ticket } };
    }
    case "close": {
      const tickets = cmd.tickets.filter((t) => s.positions.some((p) => p.ticket === t));
      const res = closePositions(s, tickets, now);
      return { state: res.state, result: { profit: res.profit, count: tickets.length } };
    }
    case "admin": {
      const admin = { ...s.admin, ...cmd.patch };
      if (cmd.patch.symbol !== undefined) getSpec(admin.symbol);
      // A lot below a Deriv index's minimum is raised, and the raised lot is what gets saved and reported.
      if (cmd.patch.symbol !== undefined || cmd.patch.lot !== undefined) admin.lot = acceptedLot(admin.symbol, admin.lot);
      const lotChanged = admin.lot !== s.admin.lot;
      if ((admin.profitMin ?? 0.6) > (admin.profitMax ?? 1.6)) throw new Error("Minimum profit exceeds maximum profit");
      const remote = s.remote ? { ...s.remote, forceLoss: false, config: { ...s.remote.config,
        ...(cmd.patch.symbol !== undefined ? { symbol: admin.symbol } : {}),
        ...(cmd.patch.lot !== undefined || lotChanged ? { lot: admin.lot } : {}),
        ...(cmd.patch.trades !== undefined ? { tradesPerWave: admin.trades } : {}),
        ...(cmd.patch.holdSeconds !== undefined ? { holdSec: admin.holdSeconds } : {}),
        ...(cmd.patch.openingIntervalSeconds !== undefined ? { groupIntervalSec: admin.openingIntervalSeconds } : {}),
        ...(cmd.patch.profitMin !== undefined ? { profitMin: admin.profitMin } : {}),
        ...(cmd.patch.openStyle !== undefined ? { openStyle: admin.openStyle } : {}),
        ...(cmd.patch.batchSize !== undefined ? { batchSize: admin.batchSize } : {}),
        ...(cmd.patch.cooldownAfter !== undefined ? { cooldownAfter: admin.cooldownAfter } : {}),
        ...(cmd.patch.cooldownSeconds !== undefined ? { cooldownAfterSec: admin.cooldownSeconds } : {}),
        ...(cmd.patch.lossSeconds !== undefined ? { lossSec: admin.lossSeconds } : {}),
        ...(cmd.patch.profitSeconds !== undefined ? { profitSec: admin.profitSeconds } : {}),
        ...(cmd.patch.profitMax !== undefined ? { profitMax: admin.profitMax } : {}),
        execMode: cmd.patch.direction !== undefined ? (admin.direction === "random" ? "both" as const : admin.direction) : s.remote.config.execMode ?? "buy",
        continuity: admin.mode === "once" ? "single" as const : "continuous" as const,
        // An Admin edit is a newer settings revision: older controller requests must not undo it.
        ...(lotChanged || REPORTED_ADMIN_KEYS.some((key) => cmd.patch[key] !== undefined)
          ? { version: (s.remote.config.version ?? 0) + 1, updatedAt: Math.max(now, remoteStamp(s.remote.config.updatedAt) + 1) } : {}),
      } } : null;
      const live = s.engine.status !== "idle" && s.engine.status !== "finished";
      return {
        state: { ...s, admin, remote, engine: live ? { ...s.engine, config: { ...s.engine.config, ...cmd.patch, ...(lotChanged ? { lot: admin.lot } : {}) } } : s.engine },
        result: {},
      };
    }
    case "account":
      return { state: { ...s, account: { ...s.account, ...cmd.patch }, remote: s.remote ? { ...s.remote, config: {
        ...s.remote.config, ...(cmd.patch.name !== undefined ? { accountName: cmd.patch.name } : {}),
        ...(cmd.patch.login !== undefined ? { login: cmd.patch.login } : {}), ...(cmd.patch.server !== undefined ? { server: cmd.patch.server } : {}),
      } } : null }, result: {} };
    case "start":
      return { state: engineTick(startEngine({ ...s, remote: s.remote ? { ...s.remote, active: false } : null }, now), now), result: {} };
    case "pause":
      return {
        state:
          s.engine.status === "scheduled"
            ? { ...s, engine: { ...s.engine, status: "idle", startAt: null } }
            : s.engine.status === "running"
              ? { ...s, engine: { ...s.engine, status: "stopping" } }
              : s,
        result: {},
      };
    case "resume":
      return { state: s.engine.status === "stopping" ? { ...s, engine: { ...s.engine, status: "running" } } : s, result: {} };
    case "stop":
      return { state: stopEngineNow({ ...s, remote: s.remote ? { ...s.remote, active: false } : null }, now), result: {} };
    case "setBalance":
      return { state: balanceOperation({ ...s, remote: s.remote ? { ...s.remote, config: { ...s.remote.config, balance: cmd.value } } : null }, cmd.value - s.account.balance, now), result: {} };
    case "setDeposit":
      return { state: setAccountDeposit(s, cmd.value, now), result: {} };
    case "brokerDeposit": {
      const existing = s.account.brokerDeposits?.[cmd.requestId];
      if (existing !== undefined) {
        if (existing !== cmd.amount) throw new Error("deposit_request_conflict");
        return { state: s, result: {} };
      }
      const next = balanceOperation(s, cmd.amount, now);
      return { state: { ...next, account: { ...next.account,
        brokerDeposits: { ...s.account.brokerDeposits, [cmd.requestId]: cmd.amount },
      } }, result: {} };
    }
    case "withdraw": {
      const amount = Math.min(Math.max(0, cmd.amount), s.account.balance);
      const next = balanceOperation(s, -amount, now);
      return { state: { ...next, remote: next.remote ? { ...next.remote, config: { ...next.remote.config, balance: next.account.balance } } : null }, result: { profit: -amount } };
    }
    case "balanceRecord": {
      // Add one clean deposit record equal to the current balance, without changing the balance.
      const b = s.account.balance;
      const next = balanceOperation(s, b, now);
      return { state: { ...next, account: { ...next.account, balance: b, deposit: b, withdrawal: 0 } }, result: {} };
    }
    case "reset": {
      const fresh = initialState(now);
      const deals = fresh.deals.map((d) => ({ ...d, profit: cmd.value }));
      return {
        state: {
          ...s,
          remote: s.remote ? { ...s.remote, active: false, config: { ...s.remote.config, balance: cmd.value } } : null,
          positions: [],
          history: [],
          orders: [],
          deals,
          journal: [],
          offsets: {},
          nextTicket: fresh.nextTicket,
          account: { ...s.account, balance: cmd.value, deposit: cmd.value, withdrawal: 0 },
          engine: { ...fresh.engine, config: s.admin },
          epoch: s.epoch + 1,
          display: computeDisplay({ ...s, offsets: {} }),
        },
        result: {},
      };
    }
  }
}

export interface MarketQuote {
  symbol: string;
  price: number;
  /** Real ask (Deriv indices); `price` is then the real bid. */
  ask?: number;
  prevClose: number;
  high: number;
  low: number;
}

/** Deriv indices the account needs priced: the selected instrument and every open position. */
export function syntheticNeeds(s: Pick<TerminalState, "admin" | "engine" | "positions">, extra: (string | undefined)[] = []): string[] {
  const names = new Set<string>([s.admin.symbol, s.engine.config.symbol, ...s.positions.map((p) => p.symbol)]);
  for (const n of extra) if (n) names.add(n);
  return [...names].filter((n) => findSpec(n)?.kind === "synthetic");
}

/** Drop Deriv prices the account no longer uses, so the saved record stays small. */
export function pruneSynthetic<T extends Pick<TerminalState, "real" | "display" | "offsets">>(s: T, keep: string[]): T {
  const drop = Object.keys(s.real).filter((n) => findSpec(n)?.kind === "synthetic" && !keep.includes(n));
  if (drop.length === 0) return s;
  const without = <V>(rec: Record<string, V>) => Object.fromEntries(Object.entries(rec).filter(([k]) => !drop.includes(k)));
  return { ...s, real: without(s.real), display: without(s.display), offsets: without(s.offsets) };
}

/** Put fresh market prices into the state and recompute what the app shows. */
export function withRealQuotes<T extends Pick<TerminalState, "real" | "display" | "offsets">>(s: T, quotes: MarketQuote[], now: number, rnd: () => number = Math.random): T {
  if (quotes.length === 0) return s;
  const real: Record<string, RealQuote> = { ...s.real };
  for (const q of quotes) {
    const d = getSpec(q.symbol).digits;
    if (q.ask !== undefined) {
      // Deriv quotes both sides: the tick is used exactly as received.
      real[q.symbol] = { bid: Number(q.price.toFixed(d)), ask: Number(q.ask.toFixed(d)), prevClose: q.prevClose, high: q.high, low: q.low, time: now };
      continue;
    }
    // Live feeds refresh every few seconds; between refreshes the price keeps moving with a
    // small, time-based wiggle sized by the pair's own daily range, so every app sees the same tick.
    const wiggle = microMove(q.symbol, now, q.high - q.low, q.price, d);
    const jitter = d >= 3 ? Math.round((rnd() - 0.5) * 2) * Math.pow(10, -d) : 0;
    real[q.symbol] = {
      bid: Number((q.price + wiggle + jitter).toFixed(d)),
      prevClose: q.prevClose,
      high: q.high,
      low: q.low,
      time: now,
    };
  }
  const ns = { ...s, real };
  return { ...ns, display: computeDisplay(ns) };
}

/** Smooth, zero-centred price movement shared by every app (depends only on symbol and time). */
export function microMove(symbol: string, now: number, range: number, price: number, digits: number): number {
  let seed = 0;
  for (const c of symbol) seed = (seed * 31 + c.charCodeAt(0)) % 1000;
  const r = range > 0 ? range : price * 0.004;
  const amp = Math.max(r * 0.004, Math.pow(10, -digits) * 4);
  const t = now / 1000;
  const w =
    Math.sin(t * 1.7 + seed) * 0.45 +
    Math.sin(t * 0.63 + seed * 1.3) * 0.35 +
    Math.sin(t * 3.9 + seed * 0.7) * 0.2;
  return w * amp;
}

/** Advance in small steps so rapid trades open and close at their own scheduled times. */
export function advanceTo(input: TerminalState, now: number, rnd: () => number = Math.random): TerminalState {
  const last = input.lastTick || now;
  const gap = now - last;
  if (gap <= 0) return input;
  const steps = Math.min(600, Math.max(1, Math.ceil(gap / 50)));
  const dt = gap / steps;
  let s = input;
  for (let i = 1; i <= steps; i++) {
    const time = Math.round(last + dt * i);
    s = s.remote?.active ? remoteTick(s, time) : engineTick(s, time, rnd, dt);
  }
  return { ...s, lastTick: now };
}

/* ---------- splitting state between the shared record and the history log ---------- */

export type LogKind = "deal" | "order" | "history" | "journal";
export type LogData = Deal | OrderRec | ClosedPosition | JournalEntry;
export interface LogRow {
  kind: LogKind;
  data: LogData;
}
export interface LogEntry extends LogRow {
  id: number;
}

/** Parts of the state that every phone shares (history lists live in the log). */
export type SharedState = Pick<
  TerminalState,
  "remote" | "real" | "display" | "offsets" | "account" | "positions" | "admin" | "engine" | "nextTicket" | "epoch" | "lastTick"
>;

export function toShared(s: TerminalState): SharedState {
  return {
    remote: s.remote,
    real: s.real,
    display: s.display,
    offsets: s.offsets,
    account: s.account,
    positions: s.positions,
    admin: s.admin,
    engine: s.engine,
    nextTicket: s.nextTicket,
    epoch: s.epoch,
    lastTick: s.lastTick,
  };
}

/** Rebuild a full working state from the shared record (history lists start empty). */
export function fromShared(sh: Partial<SharedState>, now: number): TerminalState {
  const base = initialState(now);
  const migrateConfig = (config: Partial<AdminConfig> | undefined): AdminConfig => {
    const merged = { ...base.admin, ...config };
    if ((config?.executionRevision ?? 0) < 2) {
      if (merged.holdSeconds === 20 && sh.remote?.config.holdSec === undefined) merged.holdSeconds = 4;
      if (merged.openingIntervalSeconds === 3 && sh.remote?.config.groupIntervalSec === undefined) merged.openingIntervalSeconds = 1.5;
    }
    return { ...merged, executionRevision: 2 };
  };
  const { deposit: _deposit, withdrawal: _withdrawal, ...legacyAccount } = base.account;
  return {
    ...base,
    ...sh,
    admin: migrateConfig(sh.admin),
    account: { ...(sh.account ? legacyAccount : base.account), ...(sh.account ?? {}) },
    engine: { ...base.engine, ...(sh.engine ?? {}), config: migrateConfig(sh.engine?.config) },
    hydrated: true,
    deals: [],
    orders: [],
    history: [],
    journal: [],
  };
}

/** New history items produced since the lists were emptied, oldest first. */
export function collectLogs(s: TerminalState): LogRow[] {
  const rows: LogRow[] = [];
  const push = (kind: LogKind, list: LogData[]) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const data = list[i];
      if (data) rows.push({ kind, data });
    }
  };
  push("deal", s.deals);
  push("order", s.orders);
  push("history", s.history);
  push("journal", s.journal);
  return rows;
}

const LIMITS: Record<LogKind, number> = { deal: 5000, order: 5000, history: 5000, journal: 400 };

/** Merge log rows (any order) into newest-first lists. */
export function mergeLogs(
  s: Pick<TerminalState, "deals" | "orders" | "history" | "journal">,
  rows: LogEntry[],
): Pick<TerminalState, "deals" | "orders" | "history" | "journal"> {
  if (rows.length === 0) return { deals: s.deals, orders: s.orders, history: s.history, journal: s.journal };
  const sorted = [...rows].sort((a, b) => b.id - a.id);
  const pick = <T>(kind: LogKind) => sorted.filter((r) => r.kind === kind).map((r) => r.data as T);
  const cap = <T>(kind: LogKind, fresh: T[], old: T[]) => (fresh.length ? [...fresh, ...old].slice(0, LIMITS[kind]) : old);
  return {
    deals: cap("deal", pick<Deal>("deal"), s.deals),
    orders: cap("order", pick<OrderRec>("order"), s.orders),
    history: cap("history", pick<ClosedPosition>("history"), s.history),
    journal: cap("journal", pick<JournalEntry>("journal"), s.journal),
  };
}

