import { getSpec, point } from "@/lib/market/symbols";
import { rateToUSD } from "./calc";
import { closePositions, openPosition } from "./ops";
import type { Side } from "./calc";
import type { Position, TerminalState } from "./types";

/** Simulated trades stay open briefly, but long enough to appear on a live screen. */
export const MAX_LIFE_MS = 4600;
export const MIN_LIFE_MS = 3400;
export const LOSS_PHASE_MS = 150;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Simulation convention: $0.60–$1.60 per 0.01 lot, without a dollar cap. */
export function scalpTarget(lot: number, rnd: () => number = Math.random, min = 0.6, max = 1.6): number {
  return round2((min + Math.max(0, Math.min(1, rnd())) * (max - min)) * lot / 0.01);
}

/** Small stagger lets early trades close while later ones are still opening. */
export function openGap(rnd: () => number = Math.random, opened = 1, intervalSeconds = 1.5): number {
  const interval = intervalSeconds === 1.5 ? 1100 + rnd() * 800 : intervalSeconds * 1000;
  return opened % 2 === 1 ? 100 : Math.round(Math.max(200, interval) - 100);
}

/** Continuous groups overlap; no active-position count or wave-drain gate. */
export function rollingGroupSize(rnd: () => number = Math.random): number { return rnd() < 0.5 ? 2 : 3; }
export function rollingGap(rnd: () => number = Math.random): number { return 500 + Math.round(rnd() * 500); }
export function rollingLife(rnd: () => number = Math.random): number { return 1500 + Math.round(rnd() * 500); }

/** Five profitable fills followed by one smaller loss, independent of batch boundaries. */
export function tradeWins(sequence: number): boolean { return sequence % 6 !== 5; }

function priceFor(s: TerminalState, p: Position, profit: number, digits?: number): number {
  const spec = getSpec(p.symbol);
  const units = p.volume * spec.contract * rateToUSD(spec.quote, s.display);
  const dir = p.type === "buy" ? 1 : -1;
  const price = p.openPrice + (dir * (profit - p.swap - p.commission)) / Math.max(1e-9, units);
  return digits === undefined ? price : Number(price.toFixed(digits));
}

/** Open one rapid simulated trade at its own price with its own close deadline. */
export function scalpOpen(
  s: TerminalState, symbol: string, side: Side, lot: number, at: number,
  rnd: () => number = Math.random, win = true, extra: Partial<Position> = {},
): { state: TerminalState; ticket: number | null } {
  const res = openPosition(s, symbol, side, lot, at, true);
  if (res.ticket === null) return res;
  const spec = getSpec(symbol);
  const jitter = (Math.floor(rnd() * 31) - 15) * point(spec);
  const cfg = s.engine.config;
  const target = scalpTarget(lot, rnd, cfg.profitMin ?? 0.6, cfg.profitMax ?? 1.6);
  const hold = cfg.holdSeconds ?? 4;
  const life = cfg.mode === 'auto' ? rollingLife(rnd) : hold === 4 ? MIN_LIFE_MS + Math.round(rnd() * (MAX_LIFE_MS - MIN_LIFE_MS)) : hold * 1000;
  const entryPrice = Number(((res.state.positions.find((p) => p.ticket === res.ticket)?.openPrice ?? 0) + jitter).toFixed(spec.digits));
  const state = { ...res.state,
    orders: res.state.orders.map((o) => o.ticket === res.ticket ? { ...o, price: entryPrice } : o),
    deals: res.state.deals.map((d) => d.order === res.ticket && d.entry === "in" ? { ...d, price: entryPrice } : d),
    positions: res.state.positions.map((p) => {
    if (p.ticket !== res.ticket) return p;
    const openPrice = entryPrice;
    return { ...p, ...extra, openPrice, markPrice: openPrice,
      closeAt: at + life,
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
      return { ...p, closeAt: now + (s.engine.config.mode === 'auto' ? rollingLife(rnd) : (s.engine.config.holdSeconds ?? 4) * 1000), targetProfit: scalpTarget(p.volume, rnd, s.engine.config.profitMin ?? 0.6, s.engine.config.profitMax ?? 1.6), openTime: Math.min(p.openTime, now) };
    }
    return p;
  }) };
  const due = s.positions.filter((p) => p.sim && (p.closeAt ?? Infinity) <= now).sort((a, b) => (a.closeAt ?? 0) - (b.closeAt ?? 0));
  for (const p of due) {
    const spec = getSpec(p.symbol);
    const marked = { ...s, positions: s.positions.map((x) => x.ticket === p.ticket ? { ...x, markPrice: priceFor(s, x, x.targetProfit ?? 0.1, spec.digits) } : x) };
    const res = closePositions(marked, [p.ticket], Math.min(now, p.closeAt ?? now));
    s = res.state;
    profit += res.profit;
  }
  s = { ...s, positions: s.positions.map((p) => {
    if (!p.sim || p.closeAt === undefined || p.targetProfit === undefined) return p;
    const life = Math.max(1, p.closeAt - p.openTime);
    const age = Math.max(0, now - p.openTime);
    const progress = Math.min(1, Math.max(0, (age - LOSS_PHASE_MS) / (life - LOSS_PHASE_MS)));
    // Brief dip right after opening, then into profit well before closing.
    const t = Math.abs(p.targetProfit);
    const base = p.targetProfit > 0
      ? (age < LOSS_PHASE_MS ? -t * 0.12 : t * (0.15 + 0.85 * progress))
      : -t * Math.max(0.15, progress);
    const pnl = base * (0.95 + rnd() * 0.1);
    return { ...p, markPrice: priceFor(s, p, pnl) };
  }) };
  return { state: s, profit: round2(profit) };
}
