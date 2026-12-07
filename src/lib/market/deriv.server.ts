import { DERIV_FEED_URL, DERIV_GRANULARITY, groupDays, parseActiveSymbols, parseCandles, parseTick, type DerivCandle } from "./deriv";
import { findSpec, registerSynthetic, type Timeframe } from "./symbols";
import type { Candle, RealQuote } from "./market.server";

type Message = Record<string, unknown>;

/**
 * One short connection to Deriv's public feed: send the requests, read replies until `done`
 * says so or time runs out. Server requests cannot share a socket, so every refresh reconnects.
 */
function session(requests: object[], done: (m: Message) => boolean, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let ws: WebSocket | undefined;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws?.close(); } catch { /* already closed */ }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      ws = new WebSocket(DERIV_FEED_URL);
    } catch {
      finish(false);
      return;
    }
    ws.addEventListener("open", () => { for (const r of requests) ws?.send(JSON.stringify(r)); });
    ws.addEventListener("message", (e) => {
      try { if (done(JSON.parse(String((e as MessageEvent).data)) as Message)) finish(true); } catch { /* skip an unreadable reply */ }
    });
    ws.addEventListener("error", () => finish(false));
    ws.addEventListener("close", () => finish(false));
  });
}

const echoed = (m: Message, key: string): unknown => (m["echo_req"] as Message | undefined)?.[key];

/* ---------------- index list ---------------- */

const LIST_TTL_MS = 6 * 3_600_000;
let listAt = 0;
let listTriedAt = 0;

/** Read Deriv's index list into the symbol registry; the bundled list stays when Deriv cannot be reached. */
export async function loadDerivSymbols(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - listAt < LIST_TTL_MS) return;
  if (now - listTriedAt < (force ? 20_000 : 300_000)) return;
  listTriedAt = now;
  for (let attempt = 0; attempt < 2 && listAt !== listTriedAt; attempt++) {
    await session([{ active_symbols: "brief" }], (m) => {
      if (m["msg_type"] !== "active_symbols") return Boolean(m["error"]);
      const rows = parseActiveSymbols(m["active_symbols"]);
      if (rows.length) { registerSynthetic(rows); listAt = listTriedAt; }
      return true;
    }, 4000);
  }
  if (listAt !== listTriedAt) console.error("[deriv] index list unavailable; using the saved list");
}

/* ---------------- live prices ---------------- */

interface Day { at: number; high: number; low: number; prevClose: number }
const ticks = new Map<string, { bid: number; ask: number; at: number }>();
const days = new Map<string, Day>();
const asked = new Map<string, number>();
const refused = new Map<string, number>();

/** A price is reused for this long; Deriv ticks once a second at most. */
export const DERIV_TICK_TTL_MS = 1000;
const TICK_MAX_AGE_MS = 60_000;
const DAY_TTL_MS = 60_000;

/** Live Deriv bid and ask for the named indices (cached, one connection per refresh, one retry). */
export async function fetchDerivQuotes(names: string[], timeoutMs = 2500): Promise<RealQuote[]> {
  const specs = [...new Set(names)].map((n) => findSpec(n)).filter((s) => s?.kind === "synthetic" && s.feed).map((s) => s!);
  if (specs.length === 0) return [];
  const started = Date.now();
  const stale = specs.filter((s) => started - (ticks.get(s.feed!)?.at ?? 0) >= DERIV_TICK_TTL_MS && started - (refused.get(s.feed!) ?? 0) > 30_000);
  // While another request is already refreshing a code, its recent price is shown instead of opening a second connection.
  const mine = stale.filter((s) => started - (asked.get(s.feed!) ?? 0) > 1500 || started - (ticks.get(s.feed!)?.at ?? 0) > 5000);
  if (mine.length > 0) {
    for (const s of mine) asked.set(s.feed!, started);
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = Math.max(0, timeoutMs - (Date.now() - started));
      if (attempt > 0 && left < 400) break;
      const waiting = new Set(mine.filter((s) => (ticks.get(s.feed!)?.at ?? 0) < started).map((s) => s.feed!));
      if (waiting.size === 0) break;
      const dayWanted = new Set(mine.filter((s) => Date.now() - (days.get(s.feed!)?.at ?? 0) > DAY_TTL_MS).map((s) => s.feed!));
      const requests = [
        // One subscription per code: Deriv refuses a whole list when one of its codes is unavailable.
        ...[...waiting].map((code) => ({ ticks: code, subscribe: 1 })),
        ...[...dayWanted].map((code) => ({ ticks_history: code, style: "candles", granularity: 86400, count: 2, end: "latest" })),
      ];
      await session(requests, (m) => {
        const tick = parseTick(m);
        if (tick) {
          ticks.set(tick.code, { bid: tick.bid, ask: tick.ask, at: Date.now() });
          waiting.delete(tick.code);
        } else if (m["msg_type"] === "candles") {
          const code = String(echoed(m, "ticks_history"));
          const c = parseCandles(m);
          const today = c.at(-1);
          if (today) days.set(code, { at: Date.now(), high: today.high, low: today.low, prevClose: c.at(-2)?.close ?? today.open });
          dayWanted.delete(code);
        } else if (m["error"]) {
          const code = String(echoed(m, "ticks") ?? echoed(m, "ticks_history") ?? "");
          if (echoed(m, "ticks") !== undefined) { refused.set(code, Date.now()); waiting.delete(code); }
          dayWanted.delete(code);
        }
        return waiting.size === 0 && dayWanted.size === 0;
      }, Math.max(400, left));
    }
  }
  const now = Date.now();
  const out: RealQuote[] = [];
  for (const s of specs) {
    const t = ticks.get(s.feed!);
    if (!t || now - t.at > TICK_MAX_AGE_MS) continue;
    const d = days.get(s.feed!);
    const round = (v: number) => Number(v.toFixed(s.digits));
    out.push({
      symbol: s.name, price: round(t.bid), ask: round(t.ask),
      prevClose: d?.prevClose ?? round(t.bid), high: Math.max(d?.high ?? t.bid, t.bid), low: Math.min(d?.low ?? t.bid, t.bid), time: t.at,
    });
  }
  return out;
}

/* ---------------- chart history ---------------- */

export async function fetchDerivCandles(name: string, tf: Timeframe): Promise<Candle[]> {
  const code = findSpec(name)?.feed;
  if (!code) return [];
  const grouped = tf === "W1" || tf === "MN";
  let out: DerivCandle[] = [];
  for (let attempt = 0; attempt < 2 && out.length === 0; attempt++) {
    await session(
      [{ ticks_history: code, style: "candles", granularity: DERIV_GRANULARITY[tf], count: grouped ? 1500 : 400, end: "latest" }],
      (m) => {
        if (m["msg_type"] === "candles") { out = parseCandles(m); return true; }
        return Boolean(m["error"]);
      },
      6000,
    );
  }
  return (grouped ? groupDays(out, tf) : out).slice(-400);
}
