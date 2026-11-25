import { getSpec, point } from "@/lib/market/symbols";
import { rateToUSD } from "./calc";
import { closePositions, openPosition } from "./ops";
import type { Side } from "./calc";
import type { Position, TerminalState } from "./types";

/** Longest a simulated trade may stay open. */
export const MAX_LIFE_MS = 3000;
export const MIN_LIFE_MS = 700;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Close profit for one simulated trade: always 0.xx, scaled by lot size, different for every trade. */
export function scalpTarget(lot: number, rnd: () => number = Math.random): number {
  const base = Math.min(0.6, Math.max(0.05, lot * 10));
  return Math.min(0.99, Math.max(0.01, round2(base * (0.6 + rnd() * 0.8))));
}

/** Gap between two opens in the same batch (milliseconds). */
export function openGap(rnd: () => number = Math.random): number {
  return 80 + Math.floor(rnd() * 420);
}

function priceFor(s: TerminalState, p: Position, profit: number, digits?: number): number {
  const spec = getSpec(p.symbol);
  const units = p.volume * spec.contract * rateToUSD(spec.quote, s.display);
  const dir = p.type === "buy" ? 1 : -1;
  const price = p.openPrice + (dir * (profit - p.swap - p.commission)) / Math.max(1e-9, units);
  return digits === undefined ? price : Number(price.toFixed(digits));
}

/** Open one fast simulated trade at its own price that will close within three seconds. */
export function scalpOpen(
  s: TerminalState, symbol: string, side: Side, lot: number, at: number,
  rnd: () => number = Math.random, win = true, extra: Partial<Position> = {},
): { state: TerminalState; ticket: number | null } {
  const res = openPosition(s, symbol, side, lot, at, true);
  if (res.ticket === null) return res;
  const spec = getSpec(symbol);
  const jitter = (Math.floor(rnd() * 31) - 15) * point(spec);
  const target = scalpTarget(lot, rnd);
  const state = { ...res.state, positions: res.state.positions.map((p) => {
    if (p.ticket !== res.ticket) return p;
    const openPrice = Number((p.openPrice + jitter).toFixed(spec.digits));
    return { ...p, ...extra, openPrice, markPrice: openPrice,
      closeAt: at + MIN_LIFE_MS + Math.floor(rnd() * (MAX_LIFE_MS - MIN_LIFE_MS)),
      targetProfit: win ? target : -target };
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
      return { ...p, closeAt: now + MIN_LIFE_MS + Math.floor(rnd() * 1500), targetProfit: scalpTarget(p.volume, rnd), openTime: Math.min(p.openTime, now) };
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
    const progress = Math.min(1, Math.max(0, (now - p.openTime) / life));
    // Brief dip right after opening, then into profit well before closing.
    const t = Math.abs(p.targetProfit);
    const base = p.targetProfit > 0 ? t * (-0.2 + 1.2 * Math.sqrt(progress)) : -t * progress;
    const pnl = base + (rnd() - 0.5) * t * 0.2;
    return { ...p, markPrice: priceFor(s, p, pnl) };
  }) };
  return { state: s, profit: round2(profit) };
}
