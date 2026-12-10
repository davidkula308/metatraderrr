import { SYMBOLS, TF_SECONDS, getSpec, type Timeframe } from "./symbols";

const UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36";

export interface RealQuote {
  symbol: string;
  price: number;
  /** Real ask, when the source quotes both sides (Deriv indices). */
  ask?: number;
  prevClose: number;
  high: number;
  low: number;
  time: number;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

type SparkEntry = {
  close?: (number | null)[];
  timestamp?: number[];
  previousClose?: number;
  chartPreviousClose?: number;
};

let quoteCache: { at: number; data: RealQuote[] } | null = null;
const candleCache = new Map<string, { at: number; data: Candle[] }>();

async function fetchJson<T>(url: string, timeoutMs = 4000): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchSpot(metal: "XAU" | "XAG"): Promise<number | null> {
  const d = await fetchJson<{ price?: number }>(`https://api.gold-api.com/price/${metal}`);
  return d && typeof d.price === "number" && d.price > 0 ? d.price : null;
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** TradingView ticker for each app symbol (primary live source, no key needed). */
function tvTicker(name: string): string {
  if (name === "XAUUSD") return "OANDA:XAUUSD";
  if (name === "XAGUSD") return "TVC:SILVER";
  if (name === "BTCUSD") return "BITSTAMP:BTCUSD";
  return `FX_IDC:${name}`;
}

async function fetchTradingView(): Promise<RealQuote[]> {
  try {
    const tickers = SYMBOLS.map((s) => tvTicker(s.name));
    const res = await fetch("https://scanner.tradingview.com/global/scan", {
      method: "POST",
      signal: AbortSignal.timeout(4000),
      headers: { "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({ symbols: { tickers }, columns: ["close", "high", "low", "change"] }),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { s: string; d: (number | null)[] }[] };
    const byTicker = new Map((json.data ?? []).map((r) => [r.s, r.d]));
    const out: RealQuote[] = [];
    for (const spec of SYMBOLS) {
      const d = byTicker.get(tvTicker(spec.name));
      const close = d?.[0];
      if (typeof close !== "number" || !(close > 0)) continue;
      const high = typeof d?.[1] === "number" ? d[1] : close;
      const low = typeof d?.[2] === "number" ? d[2] : close;
      const change = typeof d?.[3] === "number" ? d[3] : 0;
      out.push({ symbol: spec.name, price: close, prevClose: close / (1 + change / 100), high, low, time: Date.now() });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchYahooQuotes(names: Set<string>): Promise<RealQuote[]> {
  const specs = SYMBOLS.filter((s) => names.has(s.name));
  if (specs.length === 0) return [];
  const groups = chunk(specs, 10);
  const [sparks, xau, xag] = await Promise.all([
    Promise.all(
      groups.map((g) =>
        fetchJson<Record<string, SparkEntry>>(
          `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${encodeURIComponent(
            g.map((s) => s.yahoo).join(","),
          )}&range=1d&interval=5m`,
        ),
      ),
    ),
    specs.some((s) => s.spot === "XAU") ? fetchSpot("XAU") : Promise.resolve(null),
    specs.some((s) => s.spot === "XAG") ? fetchSpot("XAG") : Promise.resolve(null),
  ]);
  const merged: Record<string, SparkEntry> = Object.assign({}, ...sparks.map((s) => s ?? {}));
  const out: RealQuote[] = [];
  for (const spec of specs) {
    const e = merged[spec.yahoo];
    const closes = (e?.close ?? []).filter((c): c is number => typeof c === "number");
    const last = closes.at(-1);
    const spot = spec.spot === "XAU" ? xau : spec.spot === "XAG" ? xag : null;
    if (last === undefined) {
      if (spot) out.push({ symbol: spec.name, price: spot, prevClose: spot, high: spot, low: spot, time: Date.now() });
      continue;
    }
    const shift = spot ? spot - last : 0;
    const prev = (e?.previousClose ?? e?.chartPreviousClose ?? closes[0] ?? last) + shift;
    out.push({
      symbol: spec.name,
      price: last + shift,
      prevClose: prev,
      high: Math.max(...closes) + shift,
      low: Math.min(...closes) + shift,
      time: Date.now(),
    });
  }
  return out;
}

type SwissquoteRow = { spreadProfilePrices?: { bid?: number; ask?: number }[] };

/** Live bid of a currency or metal pair from Swissquote's public tick feed (no key needed). */
async function fetchSwissquoteBid(name: string): Promise<number | null> {
  const rows = await fetchJson<SwissquoteRow[]>(
    `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${name.slice(0, 3)}/${name.slice(3)}`,
    2500,
  );
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    const bid = row?.spreadProfilePrices?.[0]?.bid;
    if (typeof bid === "number" && bid > 0) return bid;
  }
  return null;
}

/** Live bitcoin bid from the exchange's public ticker, with a second exchange as backup. */
async function fetchBitcoinBid(): Promise<number | null> {
  const a = await fetchJson<{ bid?: string }>("https://api.exchange.coinbase.com/products/BTC-USD/ticker", 2500);
  const first = Number(a?.bid);
  if (first > 0) return first;
  const b = await fetchJson<{ bid?: string }>("https://www.bitstamp.net/api/v2/ticker/btcusd/", 2500);
  const second = Number(b?.bid);
  return second > 0 ? second : null;
}

/** Latest tick per pair. Only settled values are shared between requests, never a pending request:
 *  on the server a request cannot wait for work another request started. */
const tickCache = new Map<string, { bid: number; at: number }>();
const tickAsked = new Map<string, number>();
let statsAsked = 0;

/** A pair an account is trading or showing is re-read this often. */
export const PRIORITY_TICK_MS = 200;
/** Every other pair is re-read in turn, a few per request. */
const ROTATE_TICK_MS = 1500;
const ROTATE_BATCH = 6;
/** Day high, low and previous close change slowly. */
const STATS_MS = 5000;
/** Longest a reading waits for the price feeds before answering with the prices it already has. */
export const QUOTE_WAIT_MS = 600;

async function refreshTick(name: string): Promise<void> {
  const spec = SYMBOLS.find((s) => s.name === name);
  if (!spec) return;
  const bid = spec.kind === "crypto" ? (spec.name === "BTCUSD" ? await fetchBitcoinBid() : null) : await fetchSwissquoteBid(spec.name);
  if (bid !== null) tickCache.set(name, { bid, at: Date.now() });
}

/** Tick-by-tick bids for every listed pair; a pair the feed does not answer for is simply absent. */
export async function fetchLiveBids(): Promise<Map<string, number>> {
  await Promise.all(SYMBOLS.map((spec) => refreshTick(spec.name)));
  return new Map([...tickCache].map(([name, t]) => [name, t.bid]));
}

/** The scanner's last price lags the market by seconds to minutes: it supplies day statistics, the tick feed the price. */
export function withLiveBids(quotes: RealQuote[], live: Map<string, number>, now: number): RealQuote[] {
  const out = quotes.map((q) => {
    const bid = live.get(q.symbol);
    return bid === undefined ? q : { ...q, price: bid, high: Math.max(q.high, bid), low: Math.min(q.low, bid), time: now };
  });
  for (const [symbol, bid] of live) {
    if (!out.some((q) => q.symbol === symbol)) out.push({ symbol, price: bid, prevClose: bid, high: bid, low: bid, time: now });
  }
  return out;
}

async function refreshStats(): Promise<void> {
  const primary = await fetchTradingView();
  const missing = new Set(SYMBOLS.map((s) => s.name).filter((n) => !primary.some((q) => q.symbol === n) && !tickCache.has(n)));
  const backup = missing.size > 0 ? await fetchYahooQuotes(missing) : [];
  const fresh = [...primary, ...backup];
  if (fresh.length === 0) return;
  // A partial provider failure must not discard other pairs' last real prices.
  const bySymbol = new Map((quoteCache?.data ?? []).map((q) => [q.symbol, q]));
  for (const q of fresh) bySymbol.set(q.symbol, q);
  quoteCache = { at: Date.now(), data: [...bySymbol.values()] };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Live prices for every pair. `priority` names the pairs the caller is trading or showing: those are
 * re-read on every call, the rest in rotation. The call never waits longer than QUOTE_WAIT_MS once it
 * has prices to show, and never waits for another request's work.
 */
export async function fetchQuotes(priority: readonly string[] = []): Promise<RealQuote[]> {
  const now = Date.now();
  const cold = quoteCache === null && tickCache.size === 0;
  const due = (name: string, maxAge: number, gap: number) =>
    cold || (now - (tickCache.get(name)?.at ?? 0) >= maxAge && now - (tickAsked.get(name) ?? 0) >= gap);
  const listed = new Set(SYMBOLS.map((s) => s.name));
  const first = [...new Set(priority)].filter((n) => listed.has(n) && due(n, PRIORITY_TICK_MS, PRIORITY_TICK_MS));
  const rest = SYMBOLS.map((s) => s.name)
    .filter((n) => !first.includes(n) && due(n, ROTATE_TICK_MS, 1000))
    .sort((a, b) => (tickCache.get(a)?.at ?? 0) - (tickCache.get(b)?.at ?? 0))
    .slice(0, cold ? SYMBOLS.length : ROTATE_BATCH);
  for (const n of [...first, ...rest]) tickAsked.set(n, now);
  const firstWork = first.map(refreshTick);
  const restWork = rest.map(refreshTick);
  let statsWork: Promise<void> | null = null;
  if (cold || (now - (quoteCache?.at ?? 0) >= STATS_MS && now - statsAsked >= 2000)) {
    statsAsked = now;
    statsWork = refreshStats();
  }
  if (cold) await Promise.all([...firstWork, ...restWork, statsWork]);
  else {
    // Work still running when this answers either finishes during the rest of the request and is kept, or is dropped.
    const waitFor = firstWork.length ? firstWork : restWork;
    if (waitFor.length) await Promise.race([Promise.all(waitFor), pause(QUOTE_WAIT_MS)]);
  }
  const stats = quoteCache?.data ?? [];
  const statTime = new Map(stats.map((q) => [q.symbol, q.time]));
  const live = new Map<string, number>();
  // A tick is kept unless the scanner has since delivered a clearly newer reading.
  for (const [name, t] of tickCache) if (t.at > (statTime.get(name) ?? 0) - 10_000) live.set(name, t.bid);
  return withLiveBids(stats, live, Date.now());
}

const TF_QUERY: Record<Timeframe, { interval: string; range: string; group: number }> = {
  M1: { interval: "1m", range: "1d", group: 1 },
  M5: { interval: "5m", range: "5d", group: 1 },
  M15: { interval: "15m", range: "5d", group: 1 },
  M30: { interval: "30m", range: "1mo", group: 1 },
  H1: { interval: "60m", range: "1mo", group: 1 },
  H4: { interval: "60m", range: "3mo", group: 4 },
  D1: { interval: "1d", range: "2y", group: 1 },
  W1: { interval: "1wk", range: "5y", group: 1 },
  MN: { interval: "1mo", range: "10y", group: 1 },
};

type ChartResp = {
  chart?: {
    result?: {
      timestamp?: number[];
      indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] };
    }[];
  };
};

async function fetchYahooCandles(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const spec = getSpec(symbol);
  const q = TF_QUERY[tf];
  const [data, spot] = await Promise.all([
    fetchJson<ChartResp>(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.yahoo)}?interval=${q.interval}&range=${q.range}`,
    ),
    spec.spot ? fetchSpot(spec.spot) : Promise.resolve(null),
  ]);
  const r = data?.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const ind = r?.indicators?.quote?.[0];
  let candles: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = ind?.open?.[i];
    const h = ind?.high?.[i];
    const l = ind?.low?.[i];
    const c = ind?.close?.[i];
    if (o == null || h == null || l == null || c == null) continue;
    candles.push({ time: ts[i]!, open: o, high: h, low: l, close: c });
  }
  if (q.group > 1) {
    const sec = 3600 * q.group;
    const grouped: Candle[] = [];
    for (const c of candles) {
      const t = Math.floor(c.time / sec) * sec;
      const last = grouped.at(-1);
      if (last && last.time === t) {
        last.high = Math.max(last.high, c.high);
        last.low = Math.min(last.low, c.low);
        last.close = c.close;
      } else grouped.push({ ...c, time: t });
    }
    candles = grouped;
  }
  const lastClose = candles.at(-1)?.close;
  if (spot && lastClose) {
    const shift = spot - lastClose;
    candles = candles.map((c) => ({
      time: c.time,
      open: c.open + shift,
      high: c.high + shift,
      low: c.low + shift,
      close: c.close + shift,
    }));
  }
  // de-duplicate / sort
  const map = new Map<number, Candle>();
  for (const c of candles) map.set(c.time, c);
  return [...map.values()].sort((a, b) => a.time - b.time).slice(-400);
}

const BINANCE_TF: Record<Timeframe, string> = {
  M1: "1m",
  M5: "5m",
  M15: "15m",
  M30: "30m",
  H1: "1h",
  H4: "4h",
  D1: "1d",
  W1: "1w",
  MN: "1M",
};
const BINANCE_PAIR: Record<string, string> = { XAUUSD: "PAXGUSDT", BTCUSD: "BTCUSDT" };

async function fetchBinanceCandles(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const pair = BINANCE_PAIR[symbol];
  if (!pair) return [];
  const rows = await fetchJson<(string | number)[][]>(
    `https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${BINANCE_TF[tf]}&limit=400`,
  );
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    time: Math.floor(Number(r[0]) / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
  }));
}

const DUKA_TF: Record<Timeframe, string> = {
  M1: "1MIN",
  M5: "5MIN",
  M15: "15MIN",
  M30: "30MIN",
  H1: "1HOUR",
  H4: "4HOUR",
  D1: "1DAY",
  W1: "1WEEK",
  MN: "1MONTH",
};

/** Parses Dukascopy's `_cb([[ms, open, high, low, close, volume], ...]);` reply into ascending candles. */
export function parseDukascopy(text: string, keepIdle: boolean): Candle[] {
  const start = text.indexOf("(");
  const end = text.lastIndexOf(")");
  if (start < 0 || end <= start) return [];
  let rows: unknown;
  try {
    rows = JSON.parse(text.slice(start + 1, end));
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const map = new Map<number, Candle>();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const [ms, open, high, low, close, volume] = r.map(Number);
    if (ms === undefined || open === undefined || high === undefined || low === undefined || close === undefined) continue;
    if (![ms, open, high, low, close].every((v) => Number.isFinite(v)) || !(close > 0)) continue;
    // Closed-market filler bars carry no volume; real markets never print them.
    if (!keepIdle && !(Number(volume) > 0)) continue;
    const time = Math.floor(ms / 1000);
    map.set(time, { time, open, high, low, close });
  }
  return [...map.values()].sort((a, b) => a.time - b.time);
}

async function fetchDukascopyRaw(symbol: string, tf: Timeframe, limit: number): Promise<Candle[]> {
  const spec = getSpec(symbol);
  const instrument = `${spec.base}/${spec.quote}`;
  const url =
    `https://freeserv.dukascopy.com/2.0/?path=chart/json3&instrument=${instrument}&offer_side=B` +
    `&interval=${DUKA_TF[tf]}&splits=true&stocks=true&limit=${limit}&time_direction=P&timestamp=${Date.now()}&jsonp=_cb`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Referer: "https://freeserv.dukascopy.com/2.0/?path=chart/index" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    return parseDukascopy(await res.text(), spec.kind === "crypto");
  } catch {
    return [];
  }
}

/** The feed only returns finished bars; the bar still forming is rebuilt from this finer timeframe. */
const FINER: Partial<Record<Timeframe, { tf: Timeframe; limit: number }>> = {
  M5: { tf: "M1", limit: 12 },
  M15: { tf: "M1", limit: 30 },
  M30: { tf: "M5", limit: 12 },
  H1: { tf: "M5", limit: 24 },
  H4: { tf: "M15", limit: 32 },
  D1: { tf: "H1", limit: 48 },
  W1: { tf: "H4", limit: 84 },
  MN: { tf: "D1", limit: 62 },
};

/** Appends the bars still forming after the last finished one, built from finer real bars. */
export function appendForming(done: Candle[], finer: Candle[], tf: Timeframe): Candle[] {
  const last = done.at(-1);
  if (!last) return done;
  const sec = TF_SECONDS[tf];
  const bucketOf = (t: number) => {
    if (tf === "MN") {
      const d = new Date(t * 1000);
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    }
    return last.time + Math.floor((t - last.time) / sec) * sec;
  };
  const out = [...done];
  for (const c of finer) {
    const t = bucketOf(c.time);
    if (t <= last.time) continue;
    const tail = out.at(-1)!;
    if (tail.time === t) {
      tail.high = Math.max(tail.high, c.high);
      tail.low = Math.min(tail.low, c.low);
      tail.close = c.close;
    } else out.push({ ...c, time: t });
  }
  return out;
}

/** Real bank-feed bid candles for FX, metals and BTC; no key needed. */
async function fetchDukascopyCandles(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const finer = FINER[tf];
  const [done, fine] = await Promise.all([
    fetchDukascopyRaw(symbol, tf, 500),
    finer ? fetchDukascopyRaw(symbol, finer.tf, finer.limit) : Promise.resolve([]),
  ]);
  return appendForming(done, fine, tf).slice(-400);
}

/** Deterministic price history ending at the live price, used when no history source answers. */
function syntheticCandles(symbol: string, tf: Timeframe, price: number): Candle[] {
  const spec = getSpec(symbol);
  const sec = TF_SECONDS[tf];
  const dailyVol = spec.kind === "crypto" ? 0.03 : spec.kind === "metal" ? 0.012 : 0.005;
  const sigma = dailyVol * Math.sqrt(sec / 86400);
  const n = 300;
  const lastStart = Math.floor(Date.now() / 1000 / sec) * sec;
  let seed = 0;
  for (const ch of symbol + tf) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = (t: number, k: number) => {
    let x = (seed ^ Math.imul(t, 2654435761) ^ Math.imul(k + 1, 40503)) >>> 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
  const out: Candle[] = [];
  let close = price;
  for (let i = 0; i < n; i++) {
    const t = lastStart - i * sec;
    const r = (rand(t, 0) - 0.5) * 2 * sigma;
    const open = close / (1 + r);
    const hi = Math.max(open, close) * (1 + rand(t, 1) * sigma * 0.6);
    const lo = Math.min(open, close) * (1 - rand(t, 2) * sigma * 0.6);
    out.push({ time: t, open, high: hi, low: lo, close });
    close = open;
  }
  return out.reverse();
}

function shiftTo(candles: Candle[], price: number | undefined): Candle[] {
  const last = candles.at(-1)?.close;
  if (!price || !last) return candles;
  const shift = price - last;
  return candles.map((c) => ({ time: c.time, open: c.open + shift, high: c.high + shift, low: c.low + shift, close: c.close + shift }));
}

export async function fetchCandles(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const key = `${symbol}:${tf}`;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.at < 10_000) return cached.data;

  if (getSpec(symbol).kind === "synthetic") {
    const { fetchDerivCandles } = await import("./deriv.server");
    const bars = await fetchDerivCandles(symbol, tf);
    if (bars.length > 0) candleCache.set(key, { at: Date.now(), data: bars });
    return bars.length > 0 ? bars : (cached?.data ?? []);
  }

  // Real market history first: exchange candles for BTCUSD, the bank feed for everything else.
  let out = symbol === "BTCUSD" ? await fetchBinanceCandles(symbol, tf) : [];
  if (out.length < 20) out = await fetchDukascopyCandles(symbol, tf);
  if (out.length < 20) out = await fetchYahooCandles(symbol, tf);
  if (out.length < 20) {
    const [bin, quotes] = await Promise.all([fetchBinanceCandles(symbol, tf), fetchQuotes()]);
    const live = quotes.find((q) => q.symbol === symbol)?.price;
    if (bin.length >= 20) out = shiftTo(bin, live);
    else if (live) {
      console.error(`[market] no real candle source answered for ${symbol} ${tf}`);
      out = syntheticCandles(symbol, tf, live);
    }
  }
  if (out.length > 0) candleCache.set(key, { at: Date.now(), data: out });
  return out;
}

export interface NewsItem {
  id: string;
  title: string;
  publisher: string;
  link: string;
  time: number;
}

let newsCache: { at: number; data: NewsItem[] } | null = null;

export async function fetchNews(): Promise<NewsItem[]> {
  if (newsCache && Date.now() - newsCache.at < 300_000) return newsCache.data;
  const qs = ["EURUSD=X", "GC=F", "GBPUSD=X", "USDJPY=X", "AUDUSD=X"];
  type R = { news?: { uuid: string; title: string; publisher: string; link: string; providerPublishTime: number }[] };
  const res = await Promise.all(
    qs.map((q) =>
      fetchJson<R>(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&newsCount=10&quotesCount=0`),
    ),
  );
  const map = new Map<string, NewsItem>();
  for (const r of res)
    for (const n of r?.news ?? [])
      map.set(n.uuid, { id: n.uuid, title: n.title, publisher: n.publisher, link: n.link, time: n.providerPublishTime * 1000 });
  const data = [...map.values()].sort((a, b) => b.time - a.time);
  if (data.length) newsCache = { at: Date.now(), data };
  return data;
}

export interface CalendarEvent {
  title: string;
  country: string;
  date: string;
  impact: string;
  forecast: string;
  previous: string;
}

let calCache: { at: number; data: CalendarEvent[] } | null = null;

export async function fetchCalendar(): Promise<CalendarEvent[]> {
  if (calCache && Date.now() - calCache.at < 1_800_000) return calCache.data;
  const d = await fetchJson<CalendarEvent[]>("https://nfs.faireconomy.media/ff_calendar_thisweek.json");
  if (d && Array.isArray(d)) {
    calCache = { at: Date.now(), data: d };
    return d;
  }
  return calCache?.data ?? [];
}
