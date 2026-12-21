import { acceptedLot, getSpec, point } from "@/lib/market/symbols";
import { closePositions, openPosition, targetClosePrice } from "./ops";
import type { Side } from "./calc";
import type { AdminConfig, Position, TerminalState } from "./types";

/** Simulated trades stay open briefly, but long enough to appear on a live screen. */
export const MAX_LIFE_MS = 5400;
export const MIN_LIFE_MS = 4000;
/** Winning trades show profit from their first mark unless Admin sets a loss phase. */
export const LOSS_PHASE_MS = 0;

/** Standard pace: an open trade shows a new profit value about 14 times a second. */
export const BASE_MARK_MS = 70;
export const MARK_SPEED_MIN = 10;
export const MARK_SPEED_MAX = 300;
export const clampMarkSpeed = (pct: number | undefined) =>
  Math.max(MARK_SPEED_MIN, Math.min(MARK_SPEED_MAX, Math.round(Number.isFinite(pct) ? (pct as number) : 100)));
/** Milliseconds each profit value stays on screen at the saved speed percentage. */
export const markInterval = (pct: number | undefined) => Math.round(BASE_MARK_MS * 100 / clampMarkSpeed(pct));
/** A speed below 100% also stretches automatic trade timing (gaps and time open) by the same factor; above 100% never shortens it. */
export const tradePace = (pct: number | undefined) => Math.max(1, 100 / clampMarkSpeed(pct));
/**
 * How often the phone reads a linked broker at the saved speed. 100% is once a second, as before;
 * a faster speed asks the broker sooner, a slower one waits longer. The broker's own numbers are
 * never guessed between readings.
 */
export const brokerPollMs = (pct: number | undefined) =>
  Math.max(400, Math.min(4000, Math.round(1000 * 100 / clampMarkSpeed(pct))));
/** Repeatable 0–1 value per trade and time step, so every screen and the server agree. */
export function markSwing(ticket: number, step: number): number {
  let h = (Math.imul(ticket | 0, 0x9e3779b1) ^ Math.imul((step % 0x7fffffff) | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Simulation convention: $0.60–$1.60 per 0.01 lot, without a dollar cap. */
export function scalpTarget(lot: number, rnd: () => number = Math.random, min = 0.6, max = 1.6): number {
  return round2((min + Math.max(0, Math.min(1, rnd())) * (max - min)) * lot / 0.01);
}

/** Small stagger lets early trades close while later ones are still opening. */
export function openGap(rnd: () => number = Math.random, opened = 1, intervalSeconds = 1.5, pace = 1): number {
  const interval = intervalSeconds === 1.5 ? (1100 + rnd() * 800) * pace : intervalSeconds * 1000;
  return opened % 2 === 1 ? 100 : Math.round(Math.max(200, interval) - 100);
}

/** Continuous groups overlap; no active-position count or wave-drain gate. */
export function rollingGroupSize(rnd: () => number = Math.random): number { return rnd() < 0.5 ? 2 : 3; }
export function rollingGap(rnd: () => number = Math.random, pace = 1): number { return Math.round((500 + Math.round(rnd() * 500)) * pace); }

/** Entries per continuous group: a whole batch, or 2–3 overlapping rolling entries. */
export function autoGroupSize(cfg: AdminConfig, rnd: () => number = Math.random): number {
  return cfg.openStyle === "batch" ? Math.max(1, Math.min(50, Math.round(cfg.batchSize ?? 6))) : rollingGroupSize(rnd);
}

/** A due time that fell behind (the account was not refreshed for a while) restarts from now: missed entries are skipped, never made up in a burst. */
export const OPEN_LAG_LIMIT_MS = 1_000;
export function dueOpenAt(nextOpenAt: number | undefined, now: number): number {
  return nextOpenAt === undefined || now - nextOpenAt > OPEN_LAG_LIMIT_MS ? now : nextOpenAt;
}

/** With no cooldown saved, every group is followed by a short automatic pause so profit builds at a calmer rate. */
export function autoBreather(cfg: AdminConfig, rnd: () => number = Math.random, pace = 1): number {
  return Math.round(cfg.cooldownAfter ?? 0) > 0 ? 0 : Math.round((500 + Math.round(rnd() * 500)) * pace);
}

/** Delay after an entry; batches open together, and a cooldown follows every N entries. */
export function autoGap(cfg: AdminConfig, opened: number, left: number, rnd: () => number = Math.random, pace = 1): number {
  let gap = left > 0 ? (cfg.openStyle === "batch" ? 0 : 100) : rollingGap(rnd, pace) + autoBreather(cfg, rnd, pace);
  const every = Math.round(cfg.cooldownAfter ?? 0);
  if (every > 0 && opened > 0 && opened % every === 0) gap += Math.max(0, cfg.cooldownSeconds ?? 7) * 1000;
  return gap;
}

/** Batch mode waits for the previous batch to close; rolling refills immediately. */
export function autoCanRefill(cfg: AdminConfig, s: TerminalState, tickets: number[]): boolean {
  return cfg.openStyle !== "batch" || !s.positions.some((p) => tickets.includes(p.ticket));
}

/** Trade life from configured loss/profit phases, when both are set. */
export function phasedLife(cfg: AdminConfig): { life: number; lossMs: number } | null {
  if (cfg.lossSeconds === undefined || cfg.profitSeconds === undefined || cfg.profitSeconds <= 0) return null;
  const lossMs = Math.max(0, cfg.lossSeconds) * 1000;
  return { lossMs, life: Math.max(200, lossMs + cfg.profitSeconds * 1000) };
}
export function rollingLife(rnd: () => number = Math.random, pace = 1): number { return Math.round((2200 + Math.round(rnd() * 800)) * pace); }

/**
 * Only an explicit mixed outcome selects losses: three wins then one small loss by default,
 * or the controller's lossesPerGroup spread evenly through every group of six.
 */
export function tradeWins(sequence: number, outcome?: "win" | "winlose", lossesPerGroup?: number): boolean {
  if (outcome !== "winlose") return true;
  if (lossesPerGroup === undefined) return sequence % 4 < 3;
  const losses = Math.max(1, Math.min(5, Math.round(lossesPerGroup)));
  const slot = ((sequence % 6) + 6) % 6;
  return Math.floor(((slot + 1) * losses) / 6) === Math.floor((slot * losses) / 6);
}

/** Open one rapid simulated trade at its own price with its own close deadline. */
export function scalpOpen(
  s: TerminalState, symbol: string, side: Side, requestedLot: number, at: number,
  rnd: () => number = Math.random, win = true, extra: Partial<Position> = {},
): { state: TerminalState; ticket: number | null } {
  const lot = acceptedLot(symbol, requestedLot);
  const res = openPosition(s, symbol, side, lot, at, true);
  if (res.ticket === null) return res;
  const spec = getSpec(symbol);
  const cfg = s.engine.config;
  const jitter = cfg.openStyle === "batch" && cfg.mode === "auto" ? 0 : (Math.floor(rnd() * 31) - 15) * point(spec);
  const target = scalpTarget(lot, rnd, cfg.profitMin ?? 0.6, cfg.profitMax ?? 1.6);
  const hold = cfg.holdSeconds ?? 4;
  const phased = phasedLife(cfg);
  const pace = tradePace(s.admin.markSpeed);
  const life = phased ? phased.life : cfg.mode === 'auto' ? rollingLife(rnd, pace) : hold === 4 ? Math.round((MIN_LIFE_MS + Math.round(rnd() * (MAX_LIFE_MS - MIN_LIFE_MS))) * pace) : hold * 1000;
  const q = res.state.display[symbol];
  // A batch enters together at the same quoted price for each side.
  const batchPrice = cfg.openStyle === "batch" && cfg.mode === "auto" && q ? (side === "buy" ? q.ask : q.bid) : null;
  const entryPrice = Number(((batchPrice ?? res.state.positions.find((p) => p.ticket === res.ticket)?.openPrice ?? 0) + jitter).toFixed(spec.digits));
  const state = { ...res.state,
    orders: res.state.orders.map((o) => o.ticket === res.ticket ? { ...o, price: entryPrice } : o),
    deals: res.state.deals.map((d) => d.order === res.ticket && d.entry === "in" ? { ...d, price: entryPrice } : d),
    positions: res.state.positions.map((p) => {
    if (p.ticket !== res.ticket) return p;
    const openPrice = entryPrice;
    // A new trade is valued on the opposite side of the quote, so it starts down by the spread.
    const gap = q ? Math.max(0, q.ask - q.bid) : spec.spread * point(spec);
    const markPrice = Number((openPrice + (side === "buy" ? -gap : gap)).toFixed(spec.digits));
    return { ...p, ...extra, openPrice, markPrice,
      closeAt: at + life, ...(phased ? { lossMs: phased.lossMs } : {}),
      targetProfit: win ? target : -round2(target * (0.1 + rnd() * 0.15)) };
  }) };
  return { state, ticket: res.ticket };
}

/** Move every fast simulated trade towards its own result and close the ones whose time is up, one by one. */
export function scalpStep(input: TerminalState, now: number, rnd: () => number = Math.random): { state: TerminalState; profit: number } {
  let s = input;
  let profit = 0;
  s = { ...s, positions: s.positions.map((p) => {
    if (!p.sim) return p;
    if (p.closeAt === undefined || p.targetProfit === undefined) {
      return { ...p, closeAt: now + (s.engine.config.mode === 'auto' ? rollingLife(rnd, tradePace(s.admin.markSpeed)) : (s.engine.config.holdSeconds ?? 4) * 1000), targetProfit: scalpTarget(p.volume, rnd, s.engine.config.profitMin ?? 0.6, s.engine.config.profitMax ?? 1.6), openTime: Math.min(p.openTime, now) };
    }
    return p;
  }) };
  const due = s.positions.filter((p) => p.sim && (p.closeAt ?? Infinity) <= now).sort((a, b) => (a.closeAt ?? 0) - (b.closeAt ?? 0));
  for (const p of due) {
    const spec = getSpec(p.symbol);
    const marked = { ...s, positions: s.positions.map((x) => x.ticket === p.ticket ? { ...x, markPrice: targetClosePrice(s, x, x.targetProfit ?? 0.1, spec.digits) } : x) };
    const res = closePositions(marked, [p.ticket], Math.min(now, p.closeAt ?? now));
    s = res.state;
    profit += res.profit;
  }
  s = scalpMark(s, now);
  return { state: s, profit: round2(profit) };
}

/** A winning trade shows a loss for one burst in every DIP_CYCLE, each burst DIP_STEPS marks long, never in its final stretch. */
export const DIP_CYCLE = 3;
export const DIP_STEPS = 4;
export const DIP_FREE_TAIL = 0.15;

/**
 * Re-mark every open fast trade: winners jump between profit values with short dips into
 * loss (no slow drift through zero), small losers between small loss values. Display only:
 * closes still settle at the assigned result. Safe to run between server updates.
 */
/** Profit values flick on this phone only once the server has answered: a just-reopened screen shows
 *  saved trades without the saved speed, and would otherwise race at the default pace. */
export function flickReady(s: Pick<TerminalState, "hydrated" | "positions">): boolean {
  return s.hydrated === true && s.positions.some((p) => p.sim);
}
export function scalpMark(s: TerminalState, now: number): TerminalState {
  if (!s.positions.some((p) => p.sim && p.closeAt !== undefined && p.targetProfit !== undefined)) return s;
  // Values change once per step of the saved speed, whoever asks and however often.
  const every = markInterval(s.admin.markSpeed);
  const step = Math.floor(now / every);
  return { ...s, positions: s.positions.map((p) => {
    if (!p.sim || p.closeAt === undefined || p.targetProfit === undefined) return p;
    const life = Math.max(1, p.closeAt - p.openTime);
    const age = Math.max(0, now - p.openTime);
    const lossMs = Math.min(life - 1, p.lossMs ?? LOSS_PHASE_MS);
    const t = Math.abs(p.targetProfit);
    const swing = 0.3 + 0.7 * markSwing(p.ticket, step);
    // Winners dip into the red in short bursts and come back; the last stretch stays in profit.
    const dip = step * every - p.openTime < life * (1 - DIP_FREE_TAIL) && (Math.floor(step / DIP_STEPS) + Math.floor(markSwing(p.ticket, 0) * DIP_CYCLE)) % DIP_CYCLE === DIP_CYCLE - 1;
    const pnl = p.targetProfit > 0 ? (age < lossMs ? -t * 0.4 * swing : dip ? -t * 0.45 * swing : t * swing) : -t * swing;
    return { ...p, markPrice: targetClosePrice(s, p, pnl) };
  }) };
}

/** Steps of the saved speed it takes a linked broker's shown value to cover half its remaining gap. */
const EASE_HALF_STEPS = 4;

/**
 * Ease a linked broker's shown price and profit toward the broker's latest reported values, one step
 * per tick of the saved speed. The broker's own numbers are always the target: nothing is invented
 * past them, and a value that has caught up stays exactly where the broker put it.
 */
export function brokerEase(s: TerminalState): TerminalState {
  if (!s.positions.some((p) => p.brokerMark !== undefined)) return s;
  const k = 1 - Math.pow(0.5, 1 / EASE_HALF_STEPS);
  return { ...s, positions: s.positions.map((p) => {
    if (p.brokerMark === undefined || p.brokerTargetProfit === undefined || p.markPrice === undefined || p.brokerProfit === undefined) return p;
    const gap = p.brokerMark - p.markPrice;
    const pgap = p.brokerTargetProfit - p.brokerProfit;
    return {
      ...p,
      markPrice: Math.abs(gap) < 1e-9 ? p.brokerMark : p.markPrice + gap * k,
      brokerProfit: Math.abs(pgap) < 0.005 ? p.brokerTargetProfit : p.brokerProfit + pgap * k,
    };
  }) };
}
