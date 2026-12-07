import { acceptedLot, getSpec, point, SYMBOLS } from "@/lib/market/symbols";
import { closePrice, marginFor, openPrice, positionProfit, rateToUSD, round2, summarize, type PriceMap, type Side } from "./calc";
import type { AdminConfig, Position, Quote, TerminalState } from "./types";
import { accountFunding } from "./funding";

export const DEFAULT_ADMIN: AdminConfig = {
  executionRevision: 2,
  symbol: "XAUUSD",
  trades: 6,
  lot: 0.01,
  holdSeconds: 4,
  openingIntervalSeconds: 1.5,
  profitMin: 0.6,
  profitMax: 1.6,
  direction: "random",
  closeOn: "profit",
  targetType: "amount",
  useTarget: false,
  targetValue: 2,
  maxFloating: 6,
  firstPhase: { value: 30, unit: "seconds" },
  mode: "auto",
  runFor: "untilPaused",
  runDuration: { value: 30, unit: "minutes" },
  startMode: "now",
  startRelative: { value: 10, unit: "seconds" },
  startTz: "Africa/Nairobi",
  startDate: "",
  startTime: "",
  batchDelay: { value: 10, unit: "seconds" },
  useTpSl: false,
};

export function initialState(now = Date.now()): TerminalState {
  const first = 54_812_000 + Math.floor((now / 1000) % 100000);
  return {
    remote: null,
    hydrated: false,
    real: {},
    display: {},
    offsets: {},
    account: { name: "David Mbuvi", login: "6541308", server: "Headway-Demo", leverage: 2000, balance: 1000, deposit: 1000, withdrawal: 0 },
    positions: [],
    history: [],
    deals: [
      {
        ticket: first,
        order: 0,
        time: now,
        symbol: null,
        type: "balance",
        entry: null,
        volume: 0,
        price: 0,
        profit: 1000,
        comment: DEPOSIT_CAPTION,
      },
    ],
    orders: [],
    journal: [],
    quotesList: SYMBOLS.map((s) => s.name),
    chart: { symbol: "XAUUSD", tf: "M5", lot: 0.01 },
    settings: { advancedMode: true, oneClick: true, orderSounds: true, vibration: true, notifications: true },
    admin: { ...DEFAULT_ADMIN },
    engine: {
      status: "idle",
      startAt: null,
      endAt: null,
      nextBatchAt: null,
      batch: null,
      batchesDone: 0,
      totalProfit: 0,
      config: { ...DEFAULT_ADMIN },
    },
    nextTicket: first + 1,
    epoch: 1,
    lastTick: now,
  };
}

/** Recompute the displayed quotes (real price + simulation offset). */
export function computeDisplay(s: Pick<TerminalState, "real" | "display" | "offsets">): Record<string, Quote> {
  const out: Record<string, Quote> = {};
  for (const [sym, r] of Object.entries(s.real)) {
    const spec = getSpec(sym);
    const bid = Number((r.bid + (s.offsets[sym] ?? 0)).toFixed(spec.digits));
    const prev = s.display[sym];
    const dir: 1 | -1 | 0 = prev ? (bid > prev.bid ? 1 : bid < prev.bid ? -1 : prev.dir) : 0;
    out[sym] = {
      symbol: sym,
      bid,
      ask: Number((bid + (r.ask !== undefined ? Math.max(0, r.ask - r.bid) : spec.spread * point(spec))).toFixed(spec.digits)),
      prevClose: r.prevClose,
      high: Math.max(r.high, bid),
      low: Math.min(r.low, bid),
      time: r.time,
      dir,
    };
  }
  return out;
}

export function priceMap(s: TerminalState): PriceMap {
  return s.display;
}

export function log(s: TerminalState, message: string, source = "Trades", time = Date.now()): TerminalState {
  const journal = [{ time, source, message }, ...s.journal].slice(0, 400);
  return { ...s, journal };
}

/** Small per-trade price difference (a few points either way) so trades in one batch never share exact prices. */
export function slip(price: number, digits: number, rnd: () => number = Math.random): number {
  const pts = Math.floor(rnd() * 13) - 6 || 1;
  return Number((price + pts * Math.pow(10, -digits)).toFixed(digits));
}

export function openPosition(
  s: TerminalState,
  symbol: string,
  side: Side,
  requested: number,
  now: number,
  sim = false,
): { state: TerminalState; ticket: number | null } {
  // An unknown name is refused here; it is never priced as another instrument.
  const spec = getSpec(symbol);
  const q = s.display[symbol];
  if (!q || requested <= 0) return { state: s, ticket: null };
  const volume = acceptedLot(symbol, requested);
  const price = slip(openPrice(side, q), spec.digits);
  const summary = summarize(s.account.balance, s.positions, s.display, s.account.leverage);
  const required = marginFor(spec, volume, price, s.account.leverage, s.display);
  if (!Number.isFinite(required) || required > summary.freeMargin || summary.balance <= 0) {
    return { state: log(s, "Order rejected: insufficient free margin", "Trades", now), ticket: null };
  }
  const order = s.nextTicket;
  const deal = s.nextTicket + 1;
  const pos: Position = {
    ticket: order,
    symbol,
    type: side,
    volume,
    openPrice: price,
    openTime: now,
    sl: 0,
    tp: 0,
    swap: 0,
    commission: 0,
    sim,
  };
  let st: TerminalState = {
    ...s,
    positions: [...s.positions, pos],
    orders: [{ ticket: order, time: now, doneTime: now, symbol, type: side, volume, price }, ...s.orders],
    deals: [
      { ticket: deal, order, time: now, symbol, type: side, entry: "in", volume, price, profit: 0, comment: "" },
      ...s.deals,
    ],
    nextTicket: s.nextTicket + 2,
  };
  const login = s.account.login;
  st = log(st, `'${login}': market ${side} ${volume.toFixed(2)} ${symbol}`, "Trades", now);
  st = log(
    st,
    `'${login}': order #${order} ${side} ${volume.toFixed(2)} at market done in ${40 + Math.floor(Math.random() * 90)} ms`,
    "Trades",
    now,
  );
  return { state: st, ticket: order };
}

export function targetClosePrice(s: TerminalState, p: Position, profit: number, digits?: number): number {
  const spec = getSpec(p.symbol);
  const units = p.volume * spec.contract * rateToUSD(spec.quote, s.display);
  const dir = p.type === "buy" ? 1 : -1;
  // The target is price profit; settlement adds swap and commission separately.
  const price = p.openPrice + (dir * profit) / Math.max(1e-9, units);
  return digits === undefined ? price : Number(price.toFixed(digits));
}

export function closePositions(s: TerminalState, tickets: number[], now: number): { state: TerminalState; profit: number } {
  const set = new Set(tickets);
  const closing = s.positions.filter((p) => set.has(p.ticket));
  if (closing.length === 0) return { state: s, profit: 0 };
  const prices = priceMap(s);
  let total = 0;
  let ticket = s.nextTicket;
  const deals = [...s.deals];
  const orders = [...s.orders];
  const history = [...s.history];
  let st = s;
  for (const p of closing) {
    const q = prices[p.symbol];
    if (!q) continue;
    const spec = getSpec(p.symbol);
    const base = p.markPrice ?? closePrice(p.type, q);
    // Assigned simulated outcomes survive automatic, manual and stopped settlement.
    // Unmarked simulations retain varied drift without identical batch profits.
    const step = Math.pow(10, -spec.digits);
    const dir = p.type === "buy" ? 1 : -1;
    const factor = 0.85 + Math.random() * 0.3;
    const cp = p.sim && p.targetProfit !== undefined
      ? targetClosePrice(s, p, p.targetProfit, spec.digits)
      : p.sim
      ? Number((p.openPrice + (base - p.openPrice) * factor + dir * (1 + Math.floor(Math.random() * 4)) * step).toFixed(spec.digits))
      : slip(base, spec.digits);
    const profit = round2(positionProfit({ ...p, markPrice: cp }, cp, prices));
    total += profit + p.swap + p.commission;
    const closeSide: Side = p.type === "buy" ? "sell" : "buy";
    orders.unshift({ ticket, time: now, doneTime: now, symbol: p.symbol, type: closeSide, volume: p.volume, price: cp });
    deals.unshift({
      ticket: ticket + 1,
      order: ticket,
      time: now,
      symbol: p.symbol,
      type: closeSide,
      entry: "out",
      volume: p.volume,
      price: cp,
      profit,
      comment: "",
    });
    history.unshift({ ...p, closePrice: cp, closeTime: now, profit });
    st = log(
      st,
      `'${s.account.login}': position #${p.ticket} ${p.type} ${p.volume.toFixed(2)} ${p.symbol} closed at ${cp.toFixed(spec.digits)}, profit ${profit.toFixed(2)}`,
      "Trades",
      now,
    );
    ticket += 2;
  }
  total = round2(total);
  st = {
    ...st,
    positions: s.positions.filter((p) => !set.has(p.ticket)),
    deals,
    orders,
    history,
    nextTicket: ticket,
    account: { ...s.account, balance: round2(s.account.balance + total) },
    engine: { ...s.engine, totalProfit: round2(s.engine.totalProfit + total) },
  };
  return { state: st, profit: total };
}

export const DEPOSIT_CAPTION = "Deposit-USDT(Tron)-CPS-APP";
export const WITHDRAWAL_CAPTION = "Withdrawal-USDT(Tron)-CPS-APP";

export function balanceOperation(s: TerminalState, amount: number, now: number, comment?: string): TerminalState {
  if (!Number.isFinite(amount) || amount === 0) return s;
  const funding = accountFunding(s.account);
  amount = round2(amount);
  return {
    ...s,
    deals: [
      {
        ticket: s.nextTicket,
        order: 0,
        time: now,
        symbol: null,
        type: "balance",
        entry: null,
        volume: 0,
        price: 0,
        profit: round2(amount),
        comment: comment ?? (amount > 0 ? DEPOSIT_CAPTION : WITHDRAWAL_CAPTION),
      },
      ...s.deals,
    ],
    nextTicket: s.nextTicket + 1,
    account: {
      ...s.account, balance: round2(s.account.balance + amount),
      deposit: round2(funding.deposit + Math.max(0, amount)),
      withdrawal: round2(funding.withdrawal + Math.max(0, -amount)),
    },
  };
}

/** Replace the funding baseline without erasing trading P/L or treating reductions as withdrawals. */
export function setAccountDeposit(s: TerminalState, value: number, now: number): TerminalState {
  const funding = accountFunding(s.account);
  const deposit = round2(value);
  const next = balanceOperation(s, deposit - funding.deposit, now, DEPOSIT_CAPTION);
  return { ...next, account: { ...next.account, deposit, withdrawal: funding.withdrawal },
    remote: next.remote ? { ...next.remote, config: { ...next.remote.config, historyDeposit: deposit, balance: next.account.balance } } : null };
}
