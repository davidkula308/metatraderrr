import type { SyntheticRow, Timeframe } from "./symbols";

/** Deriv's public feed (no login). */
export const DERIV_FEED_URL = "wss://api.derivws.com/trading/v1/options/ws/public";

export interface DerivTick {
  code: string;
  bid: number;
  ask: number;
  time: number;
}
export interface DerivCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

const digitsOf = (pip: number) => Math.max(0, Math.min(8, Math.round(-Math.log10(pip))));

/** Keeps the synthetic indices from an `active_symbols` reply. */
export function parseActiveSymbols(rows: unknown): SyntheticRow[] {
  if (!Array.isArray(rows)) return [];
  const out: SyntheticRow[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (r["market"] !== "synthetic_index") continue;
    const name = r["underlying_symbol_name"];
    const code = r["underlying_symbol"];
    const pip = Number(r["pip_size"]);
    if (typeof name !== "string" || typeof code !== "string" || !name.trim() || !code || !(pip > 0) || pip > 1) continue;
    out.push({ name: name.trim(), code, digits: digitsOf(pip) });
  }
  return out;
}

/** Bid and ask from one `tick` message. */
export function parseTick(message: unknown): DerivTick | null {
  const t = (message as { tick?: Record<string, unknown> } | null)?.tick;
  if (!t || typeof t["symbol"] !== "string") return null;
  const bid = Number(t["bid"]);
  const ask = Number(t["ask"]);
  if (!(bid > 0) || !(ask > 0) || ask < bid) return null;
  return { code: t["symbol"], bid, ask, time: Number(t["epoch"]) * 1000 || 0 };
}

export function parseCandles(message: unknown): DerivCandle[] {
  const rows = (message as { candles?: unknown } | null)?.candles;
  if (!Array.isArray(rows)) return [];
  const out: DerivCandle[] = [];
  for (const raw of rows) {
    const r = raw as Record<string, unknown>;
    const c = { time: Number(r["epoch"]), open: Number(r["open"]), high: Number(r["high"]), low: Number(r["low"]), close: Number(r["close"]) };
    if (Object.values(c).every((v) => Number.isFinite(v)) && c.close > 0) out.push(c);
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Deriv serves bars up to one day; weeks and months are built from days. */
export const DERIV_GRANULARITY: Record<Timeframe, number> = {
  M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400, W1: 86400, MN: 86400,
};

export function groupDays(days: DerivCandle[], tf: "W1" | "MN"): DerivCandle[] {
  const bucket = (t: number) => {
    const d = new Date(t * 1000);
    if (tf === "MN") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    const day = Math.floor(t / 86400);
    return (day - ((day + 3) % 7)) * 86400; // weeks start on Monday
  };
  const out: DerivCandle[] = [];
  for (const c of days) {
    const time = bucket(c.time);
    const last = out.at(-1);
    if (last && last.time === time) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    } else out.push({ ...c, time });
  }
  return out;
}
