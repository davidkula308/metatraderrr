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
export const SHOWN_PRICE_NEAR = 0.6;
export const SHOWN_PRICE_FAR = 1;

/**
 * Current price shown beside an open trade. Trades being marked share one price per pair
 * and direction, placed on the side of the entry that their combined profit says: above
 * the entry for Buys in profit and below it for Sells (the reverse while in loss), by a
 * small distance of about the bid/ask gap that moves only by points as profit changes.
 * Display only; fills and settlement never read it.
 */
export function shownTradePrice(
  pos: { symbol: string; type: Side; openPrice: number; markPrice?: number },
  positions: { symbol: string; type: Side; volume: number; openPrice: number; markPrice?: number }[],
  quote: PriceLike | undefined,
): number | undefined {
  if (pos.markPrice === undefined) return quote ? closePrice(pos.type, quote) : undefined;
  const dir = pos.type === "buy" ? 1 : -1;
  let sum = 0;
  let lots = 0;
  let high = pos.openPrice;
  let low = pos.openPrice;
  for (const x of positions) {
    if (x.symbol !== pos.symbol || x.type !== pos.type || x.markPrice === undefined) continue;
    sum += (x.markPrice - x.openPrice) * dir * x.volume;
    lots += x.volume;
    high = Math.max(high, x.openPrice);
    low = Math.min(low, x.openPrice);
  }
  // Combined profit of the group as a price distance; positive means in profit.
  const move = lots > 0 ? sum / lots : (pos.markPrice - pos.openPrice) * dir;
  if (move === 0) return pos.openPrice;
  const spec = getSpec(pos.symbol);
  const spread = Math.max(quote ? quote.ask - quote.bid : 0, spec.spread * point(spec));
  const gap = spread > 0 ? spread : Math.max(Math.abs(move) * 0.3, point(spec));
  const distance = gap * (SHOWN_PRICE_NEAR + (SHOWN_PRICE_FAR - SHOWN_PRICE_NEAR) * Math.tanh(Math.abs(move) / (2 * gap)));
  // Measured from the entry furthest that way, so every row of the group sits on the right side of its own entry.
  const up = (move > 0) === (dir > 0);
  return Number(((up ? high : low) + (up ? distance : -distance)).toFixed(spec.digits));
}

export function positionProfit(
  pos: { symbol: string; type: Side; volume: number; openPrice: number; markPrice?: number },
  current: number,
  prices: PriceMap,
): number {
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
  positions: { symbol: string; type: Side; volume: number; openPrice: number; swap: number; commission?: number; markPrice?: number }[],
  prices: PriceMap,
  leverage: number,
): AccountSummary {
  let profit = 0;
  let margin = 0;
  for (const p of positions) {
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
