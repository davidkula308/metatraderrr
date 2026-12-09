import { getSpec, point } from "@/lib/market/symbols";
import { unitMs, zonedToUtc } from "@/lib/time";
import { closePrice, positionProfit, summarize } from "./calc";
import { closePositions, computeDisplay, log } from "./ops";
import { tradePace, dueOpenAt, autoBreather, autoCanRefill, autoGap, autoGroupSize, openGap, scalpOpen, scalpStep, tradeWins } from "./scalp";
import type { AdminConfig, Batch, TerminalState } from "./types";

/** Optional accumulated account target, not a batch or position target. */
export function batchTarget(cfg: AdminConfig, balance: number): number {
  const v = Math.max(0, cfg.targetValue);
  const t = cfg.targetType === "percent" ? (balance * v) / 100 : v;
  return Math.max(0.01, t);
}

export function computeStartAt(cfg: AdminConfig, now: number): number {
  if (cfg.startMode === "relative") return now + unitMs(cfg.startRelative.value, cfg.startRelative.unit);
  if (cfg.startMode === "clock" && cfg.startDate && cfg.startTime) {
    try {
      return zonedToUtc(cfg.startDate, cfg.startTime, cfg.startTz);
    } catch {
      return now;
    }
  }
  return now;
}

export function startEngine(s: TerminalState, now: number): TerminalState {
  const cfg = { ...s.admin };
  const startAt = computeStartAt(cfg, now);
  const st: TerminalState = {
    ...s,
    engine: {
      status: "scheduled",
      startAt,
      endAt: null,
      nextBatchAt: null,
      batch: null,
      batchesDone: 0,
      entriesOpened: 0,
      totalProfit: 0,
      startEquity: summarize(s.account.balance, s.positions, s.display, s.account.leverage).equity,
      config: cfg,
    },
  };
  return log(st, `Simulation scheduled: ${cfg.trades} x ${cfg.lot} ${cfg.symbol}`, "Admin", now);
}

/** Stop opening when realized run profit plus all current account floating P/L hits the limit. */
export function accountTargetReached(s: TerminalState): boolean {
  const cfg = s.engine.config;
  if (!cfg.useTarget) return false;
  const floating = summarize(s.account.balance, s.positions, s.display, s.account.leverage).profit;
  const accumulated = s.engine.totalProfit + floating;
  const target = batchTarget(cfg, s.engine.startEquity ?? s.account.balance);
  return cfg.closeOn === "loss" ? accumulated <= -target : accumulated >= target;
}

export function applyAccountTarget(s: TerminalState): TerminalState {
  if (!accountTargetReached(s)) return s;
  return { ...s, engine: { ...s.engine, status: "stopping",
    batch: s.engine.batch ? { ...s.engine.batch, toOpen: 0 } : null } };
}

/** Batch floating P/L in the favourable direction (positive = towards target). */
export function batchFloating(s: TerminalState, b: Batch, sign: number): number {
  let sum = 0;
  for (const p of s.positions) {
    if (!b.tickets.includes(p.ticket)) continue;
    const q = s.display[p.symbol];
    if (!q) continue;
    sum += positionProfit(p, closePrice(p.type, q), s.display);
  }
  return sum * sign;
}

function finishBatch(s: TerminalState, now: number): TerminalState {
  const cfg = s.engine.config;
  return {
    ...s,
    engine: {
      ...s.engine,
      batch: null,
      nextBatchAt: now + unitMs(cfg.batchDelay.value, cfg.batchDelay.unit),
    },
  };
}

/** Advance the simulation by one step. `dt` is the step length in ms; the path is tuned per 500 ms. */
export function engineTick(input: TerminalState, now: number, rnd: () => number = Math.random, dt = 500): TerminalState {
  let s = input;
  const stepK = Math.max(0.1, dt / 500);
  const ease = (rate: number) => 1 - Math.pow(1 - rate, stepK);
  const noise = Math.sqrt(stepK);
  const e = s.engine;
  const cfg = e.config;
  const controlled: string | null = null;

  // Let any simulation offset drift back to the real market price.
  let offsetsChanged = false;
  const offsets = { ...s.offsets };
  for (const [sym, off] of Object.entries(offsets)) {
    if (sym === controlled || off === 0) continue;
    const next = off * Math.pow(0.95, stepK);
    offsets[sym] = Math.abs(next) < point(getSpec(sym)) / 2 ? 0 : next;
    offsetsChanged = true;
  }
  if (offsetsChanged) {
    s = { ...s, offsets };
    s = { ...s, display: computeDisplay(s) };
  }

  if (e.status === "idle" || e.status === "finished") return s;

  if (e.status === "scheduled") {
    if (e.startAt !== null && now < e.startAt) return s;
    const endAt = cfg.runFor === "duration" ? now + unitMs(cfg.runDuration.value, cfg.runDuration.unit) : null;
    s = { ...s, engine: { ...e, status: "running", endAt, nextBatchAt: now } };
    s = log(s, "Simulation started", "Admin", now);
  }

  // Each trade briefly dips, stays visibly profitable, then settles independently.
  const stepped = scalpStep(s, now, rnd);
  s = stepped.state;
  s = applyAccountTarget(s);
  if (s.engine.endAt !== null && now >= s.engine.endAt) s = { ...s, engine: { ...s.engine, status: "stopping" } };
  const b = s.engine.batch;
  if (!b) {
    const expired = s.engine.endAt !== null && now >= s.engine.endAt;
    const onceDone = cfg.mode === "once" && s.engine.batchesDone >= 1;
    if (s.engine.status === "stopping" || expired || onceDone) {
      if (s.positions.some((p) => p.sim)) return s;
      s = { ...s, engine: { ...s.engine, status: "finished", nextBatchAt: null } };
      return log(s, "Simulation finished", "Admin", now);
    }
    if (s.engine.nextBatchAt !== null && now < s.engine.nextBatchAt) return s;
    if (!s.display[cfg.symbol]) return s;
    const batch: Batch = {
      id: s.engine.batchesDone + 1,
      symbol: cfg.symbol,
      side: cfg.direction === "random" ? (rnd() < 0.5 ? "buy" : "sell") : cfg.direction,
      toOpen: cfg.mode === "auto" ? (cfg.openStyle === "batch" ? autoGroupSize(cfg, rnd) : 2) : Math.max(1, Math.min(100, Math.round(cfg.trades))),
      tickets: [],
      openedAt: now,
      firstEndsAt: now,
      phase: "opening",
      F: 0,
      target: batchTarget(cfg, s.account.balance),
      depth: Math.max(0.01, cfg.maxFloating),
      nextOpenAt: now,
    };
    s = { ...s, engine: { ...s.engine, batch } };
  }
  let nb = s.engine.batch;
  if (!nb) return s;
  if (s.engine.status === "stopping") nb = { ...nb, toOpen: 0 };
  else if (cfg.mode === "auto" && nb.toOpen === 0 && autoCanRefill(cfg, s, nb.tickets)) {
    const drained = cfg.openStyle === "batch";
    nb = { ...nb, toOpen: autoGroupSize(cfg, rnd), tickets: nb.tickets.filter(t => s.positions.some(p => p.ticket === t)),
      ...(drained ? { nextOpenAt: Math.max(nb.nextOpenAt ?? now, now + autoBreather(cfg, rnd, tradePace(s.admin.markSpeed))) } : {}) };
  }
  let at = dueOpenAt(nb.nextOpenAt, now);
  let sequence = s.engine.entriesOpened ?? 0;
  while (nb.toOpen > 0 && at <= now) {
    const side = cfg.direction === "random" ? (rnd() < 0.5 ? "buy" : "sell") : nb.side;
    const res = scalpOpen(s, nb.symbol, side, Math.max(0.01, cfg.lot), at, rnd, tradeWins(sequence, "winlose"));
    s = res.state;
    if (res.ticket !== null) sequence++;
    nb = { ...nb, toOpen: nb.toOpen - 1, tickets: res.ticket !== null ? [...nb.tickets, res.ticket] : nb.tickets };
    at += cfg.mode === 'auto' ? autoGap(cfg, sequence, nb.toOpen, rnd, tradePace(s.admin.markSpeed)) : openGap(rnd, sequence, cfg.openingIntervalSeconds ?? 1.5, tradePace(s.admin.markSpeed));
  }
  nb = { ...nb, nextOpenAt: at };
  s = { ...s, engine: { ...s.engine, batch: nb, entriesOpened: sequence } };
  if (nb.toOpen <= 0 && (cfg.mode !== 'auto' || s.engine.status === 'stopping') && !s.positions.some((p) => nb.tickets.includes(p.ticket))) {
    s = log(s, `Batch #${nb.id} closed`, "Admin", now);
    s = { ...s, engine: { ...s.engine, batchesDone: s.engine.batchesDone + 1 } };
    return finishBatch(s, now);
  }
  return s;
}

/** Close all simulated positions immediately and stop. */
export function stopEngineNow(s: TerminalState, now: number): TerminalState {
  const tickets = s.positions.filter((p) => p.sim).map((p) => p.ticket);
  let st = closePositions(s, tickets, now).state;
  st = { ...st, engine: { ...st.engine, status: "idle", batch: null, nextBatchAt: null, startAt: null, endAt: null } };
  return log(st, "Simulation stopped", "Admin", now);
}
