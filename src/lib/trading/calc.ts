import { getSpec, point, type SymbolSpec } from "@/lib/market/symbols";

export type Side = "buy" | "sell";

export interface PriceLike {
  bid: number;
  ask: number;
}

export type PriceMap = Record<string, PriceLike | undefined>;

/** USD value of one unit of `ccy`, using the available quotes. */
export function rateToUSD(ccy: string, prices: PriceMap): number {
  if (ccy === "USD") return 1;
  const direct = prices[`${ccy}USD`];
  if (direct && direct.bid > 0) return direct.bid;
  const inverse = prices[`USD${ccy}`];
  if (inverse && inverse.bid > 0) return 1 / inverse.bid;
  return 1;
}

/** Price at which a position of `side` would close right now. */
export function closePrice(side: Side, p: PriceLike): number {
  return side === "buy" ? p.bid : p.ask;
}

/** Price at which a new position of `side` opens. */
export function openPrice(side: Side, p: PriceLike): number {
  return side === "buy" ? p.ask : p.bid;
}

/** Smallest and largest distance of the shown price from the entry, as shares of the bid/ask gap. */
/** How far past a fresh entry the shared current price sits, as a share of the bid/ask gap. */
export const SHOWN_PRICE_LEAD = 0.6;
/** Smallest distance kept between the shared current price and any entry of its group. */
export const SHOWN_PRICE_CLEAR = 0.2;
/** Entries are placed up to this many points away from the quote they opened at. */
export const ENTRY_JITTER_POINTS = 15;

/**
 * Current price shown beside an open trade: the live market price, one value for every
 * open trade of the same pair and direction, moving tick by tick with the quote. Trades
 * heading for profit show it on the profit side of their entries (above for Buys, below
 * for Sells) by a small fixed distance; a short dip into red does not move it, and a
 * group heading for a loss shows the plain market price on the losing side.
 * Entries are never touched. Display only; fills and settlement never read it.
 */
export function shownTradePrice(
  pos: { symbol: string; type: Side; openPrice: number; markPrice?: number; brokerProfit?: number },
  positions: { symbol: string; type: Side; volume: number; openPrice: number; markPrice?: number; targetProfit?: number }[],
  quote: PriceLike | undefined,
  sameForBuyAndSell = false,
): number | undefined {
  // A linked broker's trade shows the broker's own current price.
  if (pos.brokerProfit !== undefined) return pos.markPrice;
  if (sameForBuyAndSell) {
    const spec = getSpec(pos.symbol);
    if (!quote) {
      return positions.find((x) => x.symbol === pos.symbol && x.markPrice !== undefined)?.markPrice ?? pos.markPrice;
    }
    return Number(quote.bid.toFixed(spec.digits));
  }
  if (!quote) return pos.markPrice;
  const live = closePrice(pos.type, quote);
  if (pos.markPrice === undefined) return live;
  const dir = pos.type === "buy" ? 1 : -1;
  let heading = 0;
  let planned = false;
  let moved = 0;
  let high = pos.openPrice;
  let low = pos.openPrice;
  for (const x of positions) {
    if (x.symbol !== pos.symbol || x.type !== pos.type || x.markPrice === undefined) continue;
    if (x.targetProfit !== undefined) { heading += x.targetProfit; planned = true; }
    moved += (x.markPrice - x.openPrice) * dir * x.volume;
    high = Math.max(high, x.openPrice);
    low = Math.min(low, x.openPrice);
  }
  // The side follows where the group is heading, so brief dips do not make the price jump.
  const winning = planned ? heading >= 0 : moved >= 0;
  const spec = getSpec(pos.symbol);
  const gap = Math.max(quote.ask - quote.bid, spec.spread * point(spec), point(spec));
  const clear = gap * SHOWN_PRICE_CLEAR;
  const up = winning === (dir > 0);
  // A fresh entry sits up to one gap plus its jitter from the live price on the opening side.
  const lead = winning ? gap * (1 + SHOWN_PRICE_LEAD) + ENTRY_JITTER_POINTS * point(spec) : 0;
  const shown = up ? Math.max(live + lead, high + clear) : Math.min(live - lead, low - clear);
  return Number(shown.toFixed(spec.digits));
}

export function positionProfit(
  pos: { symbol: string; type: Side; volume: number; openPrice: number; markPrice?: number; brokerProfit?: number },
  current: number,
  prices: PriceMap,
): number {
  // A linked broker reports each trade's profit itself; it is never recalculated here.
  if (pos.brokerProfit !== undefined) return pos.brokerProfit;
  const spec = getSpec(pos.symbol);
  const dir = pos.type === "buy" ? 1 : -1;
  return ((pos.markPrice ?? current) - pos.openPrice) * dir * pos.volume * spec.contract * rateToUSD(spec.quote, prices);
}

/** USD margin required for a position, standard MT5 forex formula. */
export function marginFor(spec: SymbolSpec, volume: number, price: number, leverage: number, prices: PriceMap) {
  const baseUSD = spec.quote === "USD" ? price : rateToUSD(spec.base, prices);
  return (volume * spec.contract * baseUSD) / leverage;
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export interface AccountSummary {
  balance: number;
  profit: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number | null;
}

export function summarize(
  balance: number,
  positions: { symbol: string; type: Side; volume: number; openPrice: number; swap: number; commission?: number; markPrice?: number; brokerProfit?: number; brokerMargin?: number }[],
  prices: PriceMap,
  leverage: number,
): AccountSummary {
  let profit = 0;
  let margin = 0;
  for (const p of positions) {
    if (p.brokerProfit !== undefined) {
      profit += p.brokerProfit + p.swap + (p.commission ?? 0);
      margin += p.brokerMargin ?? 0;
      continue;
    }
    const q = prices[p.symbol];
    if (!q) continue;
    profit += positionProfit(p, closePrice(p.type, q), prices) + p.swap + (p.commission ?? 0);
    margin += marginFor(getSpec(p.symbol), p.volume, p.openPrice, leverage, prices);
  }
  const equity = balance + profit;
  return {
    balance,
    profit,
    equity,
    margin,
    freeMargin: equity - margin,
    marginLevel: margin > 0 ? (equity / margin) * 100 : null,
  };
}

/** "1 000.00" style money formatting used by MT5. */
export function fmtMoney(n: number, digits = 2): string {
  const neg = n < 0;
  const fixed = Math.abs(n).toFixed(digits);
  const [int, dec] = fixed.split(".");
  const spaced = (int ?? "0").replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${neg ? "-" : ""}${spaced}${dec !== undefined ? "." + dec : ""}`;
}

export function fmtPrice(n: number, digits: number, spaced = false): string {
  return spaced ? fmtMoney(n, digits) : n.toFixed(digits);
}
