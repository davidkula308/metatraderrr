export type SymbolKind = "fx" | "metal" | "crypto" | "synthetic" | "broker";

export interface SymbolSpec {
  name: string;
  description: string;
  yahoo: string;
  digits: number;
  contract: number;
  spread: number; // in points
  base: string;
  quote: string;
  kind: SymbolKind;
  spot?: "XAU" | "XAG";
  /** Deriv feed code of a synthetic index. */
  feed?: string;
  /** Smallest lot the symbol accepts (0.01 when absent). */
  minLot?: number;
}

const fx = (name: string, description: string, digits: number, spread: number): SymbolSpec => ({
  name,
  description,
  yahoo: `${name}=X`,
  digits,
  contract: 100000,
  spread,
  base: name.slice(0, 3),
  quote: name.slice(3, 6),
  kind: "fx",
});

export const SYMBOLS: SymbolSpec[] = [
  fx("AUDCAD", "Australian Dollar vs Canadian Dollar", 5, 16),
  fx("AUDCHF", "Australian Dollar vs Swiss Franc", 5, 11),
  fx("AUDJPY", "Australian Dollar vs Japanese Yen", 3, 16),
  fx("AUDNZD", "Australian Dollar vs New Zealand Dollar", 5, 12),
  fx("AUDUSD", "Australian Dollar vs US Dollar", 5, 11),
  fx("CADCHF", "Canadian Dollar vs Swiss Franc", 5, 12),
  fx("CADJPY", "Canadian Dollar vs Japanese Yen", 3, 19),
  fx("CHFJPY", "Swiss Franc vs Japanese Yen", 3, 17),
  fx("EURAUD", "Euro vs Australian Dollar", 5, 18),
  fx("EURGBP", "Euro vs Great Britain Pound", 5, 12),
  fx("EURJPY", "Euro vs Japanese Yen", 3, 15),
  fx("EURUSD", "Euro vs US Dollar", 5, 12),
  fx("GBPJPY", "Great Britain Pound vs Japanese Yen", 3, 22),
  fx("GBPUSD", "Great Britain Pound vs US Dollar", 5, 15),
  fx("NZDUSD", "New Zealand Dollar vs US Dollar", 5, 18),
  fx("USDCAD", "US Dollar vs Canadian Dollar", 5, 18),
  fx("USDCHF", "US Dollar vs Swiss Franc", 5, 16),
  fx("USDJPY", "US Dollar vs Japanese Yen", 3, 14),
  {
    name: "XAGUSD",
    description: "Silver vs US Dollar",
    yahoo: "SI=F",
    digits: 3,
    contract: 5000,
    spread: 30,
    base: "XAG",
    quote: "USD",
    kind: "metal",
    spot: "XAG",
  },
  {
    name: "XAUUSD",
    description: "Gold vs US Dollar",
    yahoo: "GC=F",
    digits: 2,
    contract: 100,
    spread: 50,
    base: "XAU",
    quote: "USD",
    kind: "metal",
    spot: "XAU",
  },
  {
    name: "BTCUSD",
    description: "Bitcoin vs US Dollar",
    yahoo: "BTC-USD",
    digits: 2,
    contract: 1,
    spread: 1500,
    base: "BTC",
    quote: "USD",
    kind: "crypto",
  },
];

export const SYMBOL_MAP: Record<string, SymbolSpec> = Object.fromEntries(
  SYMBOLS.map((s) => [s.name, s]),
);

/** A Deriv synthetic index as listed by Deriv's public feed. */
export interface SyntheticRow {
  name: string;
  code: string;
  digits: number;
}

/** Deriv MT5 minimum lot for a synthetic index, by its Deriv name. */
export function syntheticMinLot(name: string): number {
  const pick = (table: Record<string, number>, key: string | undefined) => (key !== undefined ? table[key] : undefined) ?? 0.01;
  let m = /^Volatility (\d+) \(1s\) Index$/.exec(name);
  if (m) return pick({ "10": 0.5, "25": 0.005, "50": 0.005, "75": 0.05, "100": 1, "150": 1, "250": 10 }, m[1]);
  m = /^Volatility (\d+) Index$/.exec(name);
  if (m) return pick({ "10": 0.5, "25": 0.5, "50": 4, "75": 0.01, "100": 1 }, m[1]);
  m = /^(?:Boom|Crash) (\d+) Index$/.exec(name);
  if (m) return m[1] === "300" ? 0.5 : 0.2;
  if (/^Step Index\b/.test(name)) return 0.1;
  m = /^Jump (\d+) Index$/.exec(name);
  if (m) return m[1] === "100" ? 0.1 : 0.01;
  return 0.01;
}

/** Last list read from Deriv's feed, so a server that cannot reach Deriv still knows the indices. */
const SYNTHETIC_SEED: [name: string, code: string, digits: number][] = [
  ["Volatility 10 Index", "R_10", 3], ["Volatility 25 Index", "R_25", 3], ["Volatility 50 Index", "R_50", 4],
  ["Volatility 75 Index", "R_75", 4], ["Volatility 100 Index", "R_100", 2],
  ["Volatility 10 (1s) Index", "1HZ10V", 2], ["Volatility 15 (1s) Index", "1HZ15V", 3], ["Volatility 25 (1s) Index", "1HZ25V", 2],
  ["Volatility 30 (1s) Index", "1HZ30V", 3], ["Volatility 50 (1s) Index", "1HZ50V", 2], ["Volatility 75 (1s) Index", "1HZ75V", 2],
  ["Volatility 90 (1s) Index", "1HZ90V", 3], ["Volatility 100 (1s) Index", "1HZ100V", 2],
  ["Boom 50 Index", "BOOM50", 3], ["Boom 99 Index", "BOOM99", 3], ["Boom 100 Index", "BOOM100", 3], ["Boom 150 Index", "BOOM150N", 5],
  ["Boom 200 Index", "BOOM200", 3], ["Boom 300 Index", "BOOM300N", 3], ["Boom 500 Index", "BOOM500", 3], ["Boom 600 Index", "BOOM600", 3],
  ["Boom 900 Index", "BOOM900", 3], ["Boom 1000 Index", "BOOM1000", 3],
  ["Crash 50 Index", "CRASH50", 3], ["Crash 99 Index", "CRASH99", 3], ["Crash 100 Index", "CRASH100", 3], ["Crash 150 Index", "CRASH150N", 5],
  ["Crash 200 Index", "CRASH200", 3], ["Crash 300 Index", "CRASH300N", 3], ["Crash 500 Index", "CRASH500", 3], ["Crash 600 Index", "CRASH600", 3],
  ["Crash 900 Index", "CRASH900", 3], ["Crash 1000 Index", "CRASH1000", 3],
  ["Jump 10 Index", "JD10", 2], ["Jump 25 Index", "JD25", 2], ["Jump 50 Index", "JD50", 2], ["Jump 75 Index", "JD75", 2], ["Jump 100 Index", "JD100", 2],
  ["Step Index 100", "stpRNG", 1], ["Step Index 200", "stpRNG2", 1], ["Step Index 300", "stpRNG3", 1], ["Step Index 400", "stpRNG4", 1],
  ["Step Index 500", "stpRNG5", 1],
  ["Range Break 100 Index", "RB100", 1], ["Range Break 200 Index", "RB200", 1],
  ["Bear Market Index", "RDBEAR", 4], ["Bull Market Index", "RDBULL", 4],
  ["AUD Basket", "WLDAUD", 3], ["EUR Basket", "WLDEUR", 3], ["GBP Basket", "WLDGBP", 3], ["USD Basket", "WLDUSD", 3], ["Gold Basket", "WLDXAU", 3],
];

const synthetic = new Map<string, SymbolSpec>();
const aliases = new Map<string, string>();
const symbolListeners = new Set<() => void>();
let symbolsVersion = 0;

function syntheticSpec(row: SyntheticRow): SymbolSpec {
  return {
    name: row.name,
    description: "Deriv synthetic index",
    yahoo: "",
    digits: row.digits,
    contract: 1,
    spread: 0,
    base: "USD",
    quote: "USD",
    kind: "synthetic",
    feed: row.code,
    minLot: syntheticMinLot(row.name),
  };
}

/** Add or update Deriv indices; pairs keep their names. Returns true when anything changed. */
export function registerSynthetic(rows: SyntheticRow[]): boolean {
  let changed = false;
  for (const row of rows) {
    const name = row.name.trim();
    if (!name || !row.code || SYMBOL_MAP[name] || !Number.isInteger(row.digits) || row.digits < 0 || row.digits > 8) continue;
    const old = synthetic.get(name);
    if (old && old.feed === row.code && old.digits === row.digits) continue;
    synthetic.set(name, syntheticSpec({ ...row, name }));
    aliases.set(name.toLowerCase(), name);
    aliases.set(row.code.toLowerCase(), name);
    changed = true;
  }
  if (changed) {
    symbolsVersion++;
    symbolListeners.forEach((l) => l());
  }
  return changed;
}
registerSynthetic(SYNTHETIC_SEED.map(([name, code, digits]) => ({ name, code, digits })));
for (const s of SYMBOLS) aliases.set(s.name.toLowerCase(), s.name);

/** Deriv indices in reading order (Boom 50, Boom 99, Boom 100 …). */
export function syntheticSymbols(): SymbolSpec[] {
  return [...synthetic.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}
export function syntheticRows(names?: Iterable<string>): SyntheticRow[] {
  const specs = names ? [...new Set(names)].map((n) => synthetic.get(n)).filter((s): s is SymbolSpec => !!s) : [...synthetic.values()];
  return specs.map((s) => ({ name: s.name, code: s.feed ?? "", digits: s.digits }));
}
export function subscribeSymbols(l: () => void) {
  symbolListeners.add(l);
  return () => { symbolListeners.delete(l); };
}
export const getSymbolsVersion = () => symbolsVersion;

/** Instruments a linked broker trades that this app does not list, under the broker's own names. */
const brokerOnly = new Map<string, SymbolSpec>();
const BROKER_ONLY_MAX = 300;

/** True for a pair or index this app prices, charts and trades itself. */
export const isListed = (name: string) => Boolean(SYMBOL_MAP[name] ?? synthetic.get(name));

/**
 * Remember a broker's instrument this app does not list, so its trades can be shown under the broker's
 * own name with the broker's own numbers. It is display only: never priced, charted, offered in a
 * picker or accepted from a controller, and never mapped to another instrument.
 */
export function registerBrokerSymbol(raw: string, digits: number): string {
  const name = raw.trim().replace(/\s+/g, " ").slice(0, 60) || "Unknown";
  if (isListed(name)) return name;
  const d = Math.max(0, Math.min(8, Number.isFinite(digits) ? Math.round(digits) : 2));
  const old = brokerOnly.get(name);
  if (old && old.digits >= d) return name;
  if (!old && brokerOnly.size >= BROKER_ONLY_MAX) { const first = brokerOnly.keys().next().value; if (first !== undefined) brokerOnly.delete(first); }
  brokerOnly.set(name, { name, description: "FBSS instrument", yahoo: "", digits: d, contract: 1, spread: 0, base: "USD", quote: "USD", kind: "broker" });
  return name;
}

export function findSpec(name: string): SymbolSpec | undefined {
  return SYMBOL_MAP[name] ?? synthetic.get(name) ?? brokerOnly.get(name);
}

/** The app's own name for what a controller sent (exact name, any letter case, or the Deriv feed code). */
export function resolveSymbol(input: string): string | null {
  const text = input.trim().replace(/\s+/g, " ");
  return (isListed(text) ? text : null) ?? aliases.get(text.toLowerCase()) ?? null;
}

export class UnknownSymbolError extends Error {
  constructor(public readonly symbol: string) {
    super(`Unknown symbol "${symbol.slice(0, 60)}"`);
  }
}

/** An unknown name is refused, never priced as another instrument. */
export function getSpec(name: string): SymbolSpec {
  const spec = findSpec(name);
  if (!spec) throw new UnknownSymbolError(name);
  return spec;
}

export const isSynthetic = (name: string) => findSpec(name)?.kind === "synthetic";

/** Smallest lot a symbol accepts. */
export const minLot = (name: string) => findSpec(name)?.minLot ?? 0.01;
/** A requested lot below a Deriv index's minimum is raised to it; pairs are left as requested. */
export function acceptedLot(name: string, lot: number): number {
  const min = findSpec(name)?.minLot;
  return min !== undefined && lot < min ? min : lot;
}

export const point = (spec: SymbolSpec) => Math.pow(10, -spec.digits);

export const TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TF_SECONDS: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
  W1: 604800,
  MN: 2592000,
};

const COUNTRY: Record<string, string> = {
  AUD: "au",
  CAD: "ca",
  CHF: "ch",
  JPY: "jp",
  NZD: "nz",
  USD: "us",
  EUR: "eu",
  GBP: "gb",
};

export function flagUrl(ccy: string): string | null {
  const c = COUNTRY[ccy];
  return c ? `https://flagcdn.com/w80/${c}.png` : null;
}

/** Ask price as shown on screen: the same ask a Buy fills at, so entries match what is quoted. */
export function shownAsk(q: { symbol: string; bid: number; ask: number }): number {
  return q.ask;
}
