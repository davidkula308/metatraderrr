import type { Side } from "./calc";
import type { TimeUnit } from "@/lib/time";
import type { Timeframe } from "@/lib/market/symbols";
import type { RemoteState } from "./remote-config";

export interface Position {
  ticket: number;
  symbol: string;
  type: Side;
  volume: number;
  openPrice: number;
  openTime: number;
  sl: number;
  tp: number;
  swap: number;
  commission: number;
  sim?: boolean;
  markPrice?: number;
  remoteSequence?: number;
  /** Fast simulated trades: when they close and the profit they close at. */
  closeAt?: number;
  targetProfit?: number;
  /** Milliseconds the trade stays in its brief loss phase before turning to profit. */
  lossMs?: number;
  /** Trades read from a linked broker: its own ticket, profit, margin share and which app opened it. */
  brokerTicket?: string;
  brokerProfit?: number;
  brokerMargin?: number;
  /** The broker's latest reported price and profit: what the shown values ease toward between readings. */
  brokerMark?: number;
  brokerTargetProfit?: number;
  origin?: string;
}

/** A broker account this customer linked; the broker stays the source of balances and trades. */
export interface BrokerLink {
  broker: "fbs";
  login: string;
  server: string;
  name: string;
  leverage: number;
  /** The picture Admin chose for this account; the default mark when absent. */
  icon?: string;
}

export interface ClosedPosition extends Position {
  closePrice: number;
  closeTime: number;
  profit: number;
}

export interface Deal {
  ticket: number;
  order: number;
  time: number;
  symbol: string | null;
  type: Side | "balance";
  entry: "in" | "out" | null;
  volume: number;
  price: number;
  profit: number;
  comment: string;
}

export interface OrderRec {
  ticket: number;
  time: number;
  doneTime: number;
  symbol: string;
  type: Side;
  volume: number;
  price: number;
}

export interface JournalEntry {
  time: number;
  source: string;
  message: string;
}

export interface RealQuote {
  bid: number;
  /** Real ask when the feed quotes both sides (Deriv indices); pairs use their fixed spread. */
  ask?: number;
  prevClose: number;
  high: number;
  low: number;
  time: number;
}

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  prevClose: number;
  high: number;
  low: number;
  time: number;
  dir: 1 | -1 | 0;
}

export interface Duration {
  value: number;
  unit: TimeUnit;
}

export interface AdminConfig {
  executionRevision?: number;
  symbol: string;
  trades: number;
  lot: number;
  direction: "random" | "buy" | "sell";
  holdSeconds?: number;
  openingIntervalSeconds?: number;
  profitMin?: number;
  profitMax?: number;
  /** Continuous opening style: overlapping rolling groups or whole batches at once. */
  openStyle?: "rolling" | "batch";
  batchSize?: number;
  /** Pause for cooldownSeconds after every cooldownAfter entries (0 = off). */
  cooldownAfter?: number;
  cooldownSeconds?: number;
  /** When set, each trade spends lossSeconds in loss then profitSeconds in profit before closing. */
  lossSeconds?: number;
  profitSeconds?: number;
  /** How fast open trades jump between profit values, as a percentage of the standard pace. */
  markSpeed?: number;
  closeOn: "profit" | "loss";
  targetType: "amount" | "percent";
  /** Optional account-wide accumulated profit/loss limit; never a per-trade target. */
  useTarget?: boolean;
  targetValue: number;
  maxFloating: number;
  firstPhase: Duration;
  mode: "once" | "auto";
  runFor: "duration" | "untilPaused";
  runDuration: Duration;
  startMode: "now" | "relative" | "clock";
  startRelative: Duration;
  startTz: string;
  startDate: string;
  startTime: string;
  batchDelay: Duration;
  useTpSl: boolean;
  /** Name shown under the icon on the phone home screen. */
  appName?: string;
  /** Home-screen icon as a PNG data URL (empty = default). */
  appIcon?: string;
}

export interface Batch {
  id: number;
  symbol: string;
  side: Side;
  toOpen: number;
  tickets: number[];
  openedAt: number;
  firstEndsAt: number;
  phase: "opening" | "first" | "second";
  F: number; // favourable floating P/L (positive = towards the close target)
  target: number;
  depth: number;
  /** Next staggered open time (ms). */
  nextOpenAt?: number;
}

export interface EngineState {
  /** Successful entries in this run; survives log retention and shared snapshots. */
  entriesOpened?: number;
  status: "idle" | "scheduled" | "running" | "stopping" | "finished";
  startAt: number | null;
  endAt: number | null;
  nextBatchAt: number | null;
  batch: Batch | null;
  batchesDone: number;
  totalProfit: number;
  /** Equity when this run started, used as the fixed percentage-target baseline. */
  startEquity?: number;
  config: AdminConfig;
}

export interface Account {
  company?: string;
  name: string;
  login: string;
  server: string;
  leverage: number;
  balance: number;
  /** Cumulative funding, independent of trade-history retention and live P/L. */
  deposit?: number;
  withdrawal?: number;
  /** Durable receipt IDs: retrying an Exness deposit must never credit twice. */
  brokerDeposits?: Record<string, number>;
  /** Set while the phone shows a linked broker account instead of the simulated one. */
  linkedBroker?: BrokerLink | null;
  /** Admin removed this account's card from Manage Accounts; its records and connections remain saved. */
  manageHidden?: boolean;
  /** The customer's other account, shown as a second card on Manage Accounts unless Admin removed it. */
  other?: { kind: "sim" | "fbs"; name: string; login: string; server: string; icon?: string; balance?: number; manageHidden?: boolean };
  /** Linked-broker trades in symbols this app does not list. */
  hiddenTrades?: number;
}

export interface UiSettings {
  advancedMode: boolean;
  oneClick: boolean;
  orderSounds: boolean;
  vibration: boolean;
  notifications: boolean;
}

export interface TerminalState {
  remote: RemoteState | null;
  hydrated: boolean;
  real: Record<string, RealQuote>;
  display: Record<string, Quote>;
  offsets: Record<string, number>;
  account: Account;
  positions: Position[];
  history: ClosedPosition[];
  deals: Deal[];
  orders: OrderRec[];
  journal: JournalEntry[];
  quotesList: string[];
  chart: { symbol: string; tf: Timeframe; lot: number };
  settings: UiSettings;
  admin: AdminConfig;
  engine: EngineState;
  nextTicket: number;
  /** Bumped when the account is reset, so every phone drops its old history. */
  epoch: number;
  /** Server time of the last simulation step. */
  lastTick: number;
}
