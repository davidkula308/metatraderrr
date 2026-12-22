import { useSyncExternalStore } from "react";
import { applyCommand, mergeLogs, type Command, type CommandResult, type LogEntry, type SharedState } from "./commands";
import { initialState } from "./ops";
import { scalpMark } from "./scalp";
import type { Account, AdminConfig, Position, Quote, TerminalState } from "./types";
import { findSpec, registerSynthetic, type SyntheticRow } from "@/lib/market/symbols";
import { brokerDeposit, brokerPositions, brokerRows, knowBrokerSymbols, type FbsAccountReply } from "@/lib/fbs/contract";

/**
 * Client copy of the shared terminal. The account, trades and admin settings come from the
 * server (shared by every phone); the quotes list, chart choice and UI switches stay on this phone.
 */

const LOCAL_KEY = "mt5sim:local:v2";
const ADMIN_KEY = "mt5sim:adminCode";
const ADMIN_CODE = "4030";

const neutralState = (): TerminalState => {
  const initial = initialState(0);
  return { ...initial, account: { name: '', login: '', server: '', leverage: initial.account.leverage, balance: 0, deposit: 0, withdrawal: 0 }, deals: [] };
};
let state: TerminalState = neutralState();
const serverState = state;
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let clockSkew = 0;

export function nowMs() {
  return Date.now() + clockSkew;
}

export function setClockSkew(ms: number) {
  clockSkew = ms;
}

let bestTrip = Infinity;
/** Keep the server-clock estimate from the quickest reply; slow replies would shift every step. */
export function learnClock(skew: number, tripMs: number) {
  if (tripMs <= bestTrip || Math.abs(skew - clockSkew) > 1500) {
    clockSkew = skew;
    bestTrip = tripMs;
  } else {
    bestTrip *= 1.02; // let a changed network be re-learned gradually
  }
}

function persistLocal() {
  if (typeof window === "undefined") return;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ quotesList: state.quotesList, chart: state.chart, settings: state.settings }));
    } catch {
      /* storage full or disabled */
    }
  }, 500);
}

export function getState() {
  return state;
}

/** Change local view state (chart, quotes list, switches). */
export function setState(updater: (s: TerminalState) => TerminalState) {
  const next = updater(state);
  if (next === state) return;
  state = next;
  persistLocal();
  listeners.forEach((l) => l());
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useTerminal(): TerminalState {
  return useSyncExternalStore(subscribe, getState, () => serverState);
}

/** Load this phone's own view preferences. */
export function hydrate() {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return;
    const loaded = JSON.parse(raw) as Partial<Pick<TerminalState, "quotesList" | "chart" | "settings">>;
    setState((s) => ({
      ...s,
      quotesList: Array.isArray(loaded.quotesList) && loaded.quotesList.length ? loaded.quotesList : s.quotesList,
      chart: { ...s.chart, ...(loaded.chart ?? {}) },
      settings: { ...s.settings, ...(loaded.settings ?? {}) },
    }));
  } catch {
    /* ignore broken storage */
  }
}

/* ---------------- server sync ---------------- */

export interface Snapshot {
  accountId?: string;
  shared: SharedState;
  logs: LogEntry[];
  full: boolean;
  serverTime: number;
  result: CommandResult | null;
  symbols?: SyntheticRow[];
  broker?: BrokerSync;
  /** The broker could not be read: nothing on screen changes. */
  brokerFault?: { code: LinkFault; retryAfter?: number };
}
/** "relink": the broker refused this link (401 or 403), so the account card asks to link again. */
type LinkFault = "relink" | "not_found" | "offline";
/** What this phone holds of the linked broker account: the broker's revision and its newest deal time. */
type BrokerSync = { rev: number; mark: number };

interface Transport {
  sync: (d: { since: number; epoch: number; watch?: string[]; broker?: BrokerSync }) => Promise<Snapshot>;
  send: (d: { since: number; epoch: number; cmd: Command; code?: string; watch?: string[]; broker?: BrokerSync }) => Promise<Snapshot>;
  speed?: (d: { code: string }) => Promise<SpeedSent>;
}
export type SpeedSent = { ok: true; synced: boolean; forwarded: boolean; speed: number } | { ok: false; error: string };

/**
 * After a speed save: pass it on to the linked broker when that is the account on screen.
 * Null means this phone shows the simulated account, which has nobody to tell.
 */
export async function sendSpeedToBroker(): Promise<SpeedSent | null> {
  if (!state.account.linkedBroker || !transport?.speed) return null;
  try { return await transport.speed({ code: getAdminCode() ?? "" }); } catch { return { ok: false, error: "FBSS did not answer" }; }
}

const extraWatch = new Map<string, number>();
/** Keep a symbol priced while a screen outside the quotes list and chart shows it (the order ticket). */
export function watchSymbol(name: string) {
  extraWatch.set(name, (extraWatch.get(name) ?? 0) + 1);
  return () => {
    const left = (extraWatch.get(name) ?? 1) - 1;
    if (left > 0) extraWatch.set(name, left);
    else extraWatch.delete(name);
  };
}
/** Deriv indices this phone is showing; the account's own instrument and positions are priced anyway. */
export function watchedSynthetics(): string[] {
  const names = new Set([...state.quotesList, state.chart.symbol, ...extraWatch.keys()]);
  return [...names].filter((n) => findSpec(n)?.kind === "synthetic").slice(0, 40);
}
const watchField = () => {
  const watch = watchedSynthetics();
  return watch.length ? { watch } : {};
};

let transport: Transport | null = null;
let cursor = 0;
let snapshotAccount: string | undefined;
let pending = 0;
let mutationSeq = 0;
let queue: Promise<unknown> = Promise.resolve();

// Which of the customer's accounts this phone shows is a choice of this phone alone.
const VIEW_KEY = "mt5sim:accountView";
// A phone that cannot keep the choice (private mode, blocked storage) holds it until it is closed.
let viewHeld: string | null = null;
const viewChoice = (): string | null => {
  try { return viewHeld ?? localStorage.getItem(VIEW_KEY); } catch { return viewHeld; }
};
const NOTHING_HELD: BrokerSync = { rev: -1, mark: 0 };
let brokerSync = NOTHING_HELD;
// Deals are asked for again at least this often, even when the broker reports no change.
const HISTORY_EVERY_MS = 10_000;
let historyAt = 0;
const viewField = (): { broker?: BrokerSync } => {
  if (viewChoice() !== "fbs") return {};
  return { broker: Date.now() - historyAt >= HISTORY_EVERY_MS ? { rev: -1, mark: brokerSync.mark } : brokerSync };
};

/** How the link to the broker is doing: when it last answered and what stopped it, if anything. */
export type LinkHealth = { at: number; fault: "" | LinkFault; retryMs: number };
let health: LinkHealth = { at: 0, fault: "", retryMs: 0 };
const healthListeners = new Set<() => void>();
const setHealth = (next: LinkHealth) => { health = next; healthListeners.forEach((l) => l()); };
export const getLinkHealth = () => health;
export function useLinkHealth(): LinkHealth {
  return useSyncExternalStore((l) => { healthListeners.add(l); return () => healthListeners.delete(l); }, getLinkHealth, getLinkHealth);
}
/** Save which account this phone shows; false when it already shows it. */
function chooseView(view: "sim" | "fbs"): boolean {
  if (viewChoice() === view) return false;
  viewHeld = view;
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* kept in memory only */ }
  return true;
}
/** Show the simulated account or the linked FBSS account on this phone. */
export async function switchAccount(view: "sim" | "fbs") {
  viewHeld = view;
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* kept in memory only */ }
  brokerSync = NOTHING_HELD;
  historyAt = 0;
  pushed = null;
  askedRev = -1;
  seen = { rev: -1, at: 0 };
  behindUntil = 0;
  setHealth({ at: 0, fault: "", retryMs: 0 });
  // An answer for the account being left must not be shown after the switch.
  mutationSeq++;
  // A broker that never answers must not leave the Accounts screen waiting: the regular refresh carries on.
  await Promise.race([syncNow().catch(() => undefined), new Promise<void>((done) => setTimeout(done, 6000))]);
}

/* ---------------- live broker feed ---------------- */

// While the held connection to the broker is delivering, its newest reading is the account on screen.
let live = false;
let pushed: { reading: FbsAccountReply; at: number } | null = null;
let askedRev = -1;
// The newest broker revision on screen, whichever way it arrived. The feed and the readings in turns can
// disagree for a moment; the older of the two must never replace the newer one.
let seen = { rev: -1, at: 0 };
/** A lower revision is trusted again after this long without a newer one (the broker restarted its count). */
const REV_RESET_MS = 10_000;
const outdated = (rev: number) => rev < seen.rev && Date.now() - seen.at < REV_RESET_MS;
const noteRev = (rev: number) => { if (!outdated(rev)) seen = { rev, at: Date.now() }; };
/** How long the app goes back to reading in quick turns after a reading was ahead of the feed. */
export const FEED_BEHIND_MS = 30_000;
let behindUntil = 0;
/** True while the feed is connected and no reading in turns has been ahead of it lately. */
export const brokerFeedKeepsUp = () => live && Date.now() >= behindUntil;
const changeListeners = new Set<() => void>();
export const isBrokerLive = () => live;
export function setBrokerLive(on: boolean) {
  live = on;
  if (!on) pushed = null;
}
/** True while this phone shows the linked broker account. */
export function showsBroker(): boolean {
  return viewChoice() === "fbs" && Boolean(state.account.linkedBroker);
}
/** Called when the broker reports a change this phone has not read the deals for yet. */
export function onBrokerChange(l: () => void) {
  changeListeners.add(l);
  return () => { changeListeners.delete(l); };
}
// Keep the values this phone is already showing so the trade numbers ease toward the new ones at the
// saved speed instead of jumping.
const keepShown = (next: Position[], shown: Position[]) => next.map((p) => {
  if (p.brokerMark === undefined) return p;
  const held = shown.find((x) => x.ticket === p.ticket);
  return held && held.brokerMark !== undefined && held.markPrice !== undefined && held.brokerProfit !== undefined
    ? { ...p, markPrice: held.markPrice, brokerProfit: held.brokerProfit }
    : p;
});
const pushedAccount = (account: Account, reading: FbsAccountReply): Account => {
  const { hiddenTrades: _hidden, ...rest } = account;
  return {
    ...rest, balance: reading.account.balance,
    name: reading.account.name?.trim() || rest.name, login: reading.account.login || rest.login, server: reading.account.server?.trim() || rest.server,
  };
};
/**
 * The broker sent the account as it is this instant: show its balance and every open trade at once,
 * drop the ones that closed, and fetch the new deals when something other than prices changed.
 */
export function applyBrokerPush(reading: FbsAccountReply) {
  if (!showsBroker()) return;
  // A feed that is behind what a reading already showed must not put closed trades back or hide new ones.
  if (outdated(reading.revision)) return;
  noteRev(reading.revision);
  pushed = { reading, at: Date.now() };
  setHealth({ at: pushed.at, fault: "", retryMs: 0 });
  const { positions } = brokerPositions(reading);
  setState((s) => {
    if (!s.account.linkedBroker) return s;
    const account = { ...pushedAccount(s.account, reading), deposit: brokerDeposit(reading.account.balance, s.history) };
    return scalpMark({ ...s, account, positions: keepShown(positions, s.positions) }, nowMs());
  });
  if (reading.revision !== brokerSync.rev && reading.revision !== askedRev) {
    askedRev = reading.revision;
    changeListeners.forEach((l) => l());
  }
}

// A trade goes to the account this phone is showing, even while a switch to the other one is still loading.
const shownField = () => (state.account.linkedBroker ? { broker: brokerSync } : {});

export function setTransport(t: Transport) {
  transport = t;
}

export function clearClientAccount() {
  mutationSeq++;
  cursor = 0;
  snapshotAccount = undefined;
  setState(s => ({ ...neutralState(), chart: s.chart, settings: s.settings, quotesList: s.quotesList }));
}

const snapshotListeners = new Set<() => void>();

/** Called after each server update has been applied. */
export function onServerSnapshot(l: () => void) {
  snapshotListeners.add(l);
  return () => { snapshotListeners.delete(l); };
}

/** Customer-facing parts of the last server update, kept on the device for an instant reopen. */
export type SavedView = Pick<
  TerminalState,
  "account" | "positions" | "real" | "display" | "offsets" | "lastTick" | "deals" | "orders" | "history" | "journal"
>;

/** Show what was saved last time until the server answers; never replaces a server update. */
export function restoreSavedView(input: SavedView) {
  let saved = input;
  if (snapshotAccount !== undefined || state.hydrated) return false;
  // A linked account's saved trades keep the broker's own names for instruments this app does not list.
  if (saved.account?.linkedBroker) knowBrokerSymbols([...(saved.positions ?? []), ...(saved.deals ?? []), ...(saved.orders ?? []), ...(saved.history ?? [])]);
  // A saved symbol this version does not know yet waits for the server's answer.
  const known = <V>(rec: Record<string, V> | undefined) => Object.fromEntries(Object.entries(rec ?? {}).filter(([k]) => findSpec(k)));
  saved = { ...saved, positions: (saved.positions ?? []).filter((p) => findSpec(p.symbol)), real: known(saved.real), display: known(saved.display), offsets: known(saved.offsets) };
  setState((s) => ({
    ...s,
    account: { ...s.account, ...saved.account },
    positions: saved.positions ?? [],
    real: saved.real ?? {},
    display: saved.display ?? {},
    offsets: saved.offsets ?? {},
    lastTick: saved.lastTick ?? s.lastTick,
    deals: saved.deals ?? [],
    orders: saved.orders ?? [],
    history: saved.history ?? [],
    journal: saved.journal ?? [],
  }));
  return true;
}

export function applySnapshot(snap: Snapshot, askedAt = Date.now()) {
  // The broker did not answer: keep the saved link and everything on screen, and say what is wrong.
  if (snap.brokerFault) {
    setHealth({ at: health.at, fault: snap.brokerFault.code, retryMs: (snap.brokerFault.retryAfter ?? 0) * 1000 });
    return;
  }
  // Admin deleted the default account's card, so the linked FBSS account is the only one this customer
  // has: every phone shows it, including one that never opened it itself (a second phone, or one that
  // was on the default account when it was deleted). Otherwise that phone keeps showing the deleted
  // account, where no FBSS trade or balance ever appears.
  const only = snap.shared.account;
  // Another phone removed the link (or FBSS revoked it). The broker request suppressed simulator
  // logs, so return to the default account and ask again from zero rather than keeping that request
  // on every refresh. This also repairs a stale saved choice when the app is reopened.
  if (!snap.broker && !only.linkedBroker && only.other?.kind !== "fbs" && viewChoice() === "fbs" && chooseView("sim")) {
    cursor = 0;
    void switchAccount("sim");
    return;
  }
  if (!snap.broker && only.manageHidden && only.other?.kind === "fbs" && chooseView("fbs")) {
    void switchAccount("fbs");
    return;
  }
  if (snap.broker) setHealth({ at: Date.now(), fault: "", retryMs: 0 });
  else if (health.at || health.fault) setHealth({ at: 0, fault: "", retryMs: 0 });
  // The live feed delivered after this reading was asked for: its trades and balance are the newer ones,
  // so a trade it already closed is not shown again. The reading still brings the deals.
  // Whichever of the two holds the higher broker revision wins; an unfinished deal read carries none.
  const rev = snap.broker?.rev ?? -1;
  const ahead = pushed !== null && (rev < 0 ? pushed.at >= askedAt : pushed.reading.revision > rev || (pushed.reading.revision === rev && pushed.at >= askedAt));
  if (snap.broker && live && pushed && ahead && snap.shared.account.linkedBroker) {
    const { positions } = brokerPositions(pushed.reading);
    snap = { ...snap, shared: { ...snap.shared, positions, account: pushedAccount(snap.shared.account, pushed.reading) } };
  } else if (snap.broker && rev >= 0) {
    // This reading knew of a change the feed has not delivered: the feed is late, so read in quick turns.
    if (live && (!pushed || pushed.reading.revision < rev)) behindUntil = Date.now() + FEED_BEHIND_MS;
    noteRev(rev);
  }
  // Linking or unlinking a broker swaps the whole account view, exactly like another customer signing in.
  const relinked = Boolean(snap.shared.account.linkedBroker) !== Boolean(state.account.linkedBroker);
  const switched = (snap.accountId !== undefined && snap.accountId !== snapshotAccount) || relinked;
  if (switched) cursor = 0;
  brokerSync = snap.broker ?? NOTHING_HELD;
  snapshotAccount = snap.accountId;
  if (snap.symbols?.length) registerSynthetic(snap.symbols);
  // A broker trade in an instrument this app does not list is shown under the broker's own name.
  if (snap.broker) knowBrokerSymbols([...snap.shared.positions, ...snap.logs.map((r) => r.data)]);
  setState((s) => {
    // Watched Deriv prices are not part of the saved account: keep the last one through a missed refresh
    // and work out the tick direction against what this phone showed before.
    const display: Record<string, Quote> = { ...snap.shared.display };
    const real = { ...snap.shared.real };
    for (const sym of watchedSynthetics()) {
      const before = s.display[sym];
      const now = display[sym];
      if (!before) continue;
      if (!now) { display[sym] = before; if (s.real[sym]) real[sym] = s.real[sym]; }
      else if (now.dir === 0) display[sym] = { ...now, dir: now.bid > before.bid ? 1 : now.bid < before.bid ? -1 : before.dir };
    }
    const base = snap.full || switched ? { deals: [], orders: [], history: [], journal: [] } : s;
    const logs = mergeLogs(base, snap.broker ? brokerRows(snap.logs, base) : snap.logs);
    // The broker sends no deposit records: its deposit is the balance less what the closed trades made.
    const account = snap.broker ? { ...snap.shared.account, deposit: brokerDeposit(snap.shared.account.balance, logs.history) } : snap.shared.account;
    const positions = snap.broker ? keepShown(snap.shared.positions, s.positions) : snap.shared.positions;
    snap = { ...snap, shared: { ...snap.shared, account, display, real } };
    // The server marked these trades at its own moment; re-mark for this phone's current step so a
    // late reply never flashes an older value between two steps of the saved speed.
    return scalpMark({ ...s, ...snap.shared, positions, ...logs, hydrated: true }, nowMs());
  });
  let max = snap.full ? 0 : cursor;
  for (const r of snap.logs) if (r.id > max) max = r.id;
  // Broker rows are tracked by `brokerSync`; the simulator's own history is read afresh on switching back.
  cursor = snap.broker ? 0 : max;
  snapshotListeners.forEach((l) => l());
}

/** Pull the latest shared account from the server (skipped while this phone is saving a change). */
let syncGen = 0;
let appliedGen = 0;
export async function syncNow() {
  if (!transport || pending > 0) return;
  const seq = mutationSeq;
  const gen = ++syncGen;
  const sent = Date.now();
  const view = viewField();
  const snap = await transport.sync({ since: cursor, epoch: state.epoch, ...watchField(), ...view });
  // A late answer is still shown, unless a newer one already was: slow replies must never leave the
  // screen without updates, and an old one must never overwrite a newer one.
  if (pending > 0 || seq !== mutationSeq || gen < appliedGen) return;
  appliedGen = gen;
  learnClock(snap.serverTime - (sent + Date.now()) / 2, Date.now() - sent);
  applySnapshot(snap, sent);
  // The deals were read in full just now: the next reading of them can wait.
  if (view.broker && snap.broker && snap.broker.rev >= 0 && snap.broker.rev !== view.broker.rev) historyAt = Date.now();
}

function send(cmd: Command): Promise<CommandResult | null> {
  pending++;
  mutationSeq++;
  const run = async () => {
    try {
      if (!transport) throw new Error("Not connected");
      const code = getAdminCode();
      const asked = Date.now();
      const snap = await transport.send({ since: cursor, epoch: state.epoch, cmd, ...(code ? { code } : {}), ...watchField(), ...shownField() });
      mutationSeq++;
      applySnapshot(snap, asked);
      return snap.result ?? {};
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      pending--;
    }
  };
  const p = queue.then(run, run);
  queue = p;
  return p;
}

/** Apply a change on this phone right away and save it for every phone. */
export function dispatch(cmd: Command): Promise<CommandResult | null> {
  // A linked broker decides fills and closes itself; nothing is guessed on the phone first.
  if (state.account.linkedBroker && (cmd.t === "open" || cmd.t === "close")) return send(cmd);
  setState((s) => {
    const r = applyCommand(s, cmd, nowMs());
    // History lists only ever come from the server, so they never show twice.
    return { ...r.state, deals: s.deals, orders: s.orders, history: s.history, journal: s.journal };
  });
  return send(cmd);
}

let adminPatch: Partial<AdminConfig> = {};
let accountPatch: Partial<Account> = {};
let patchTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePatch() {
  if (patchTimer) clearTimeout(patchTimer);
  else pending++;
  patchTimer = setTimeout(() => {
    patchTimer = null;
    const a = adminPatch;
    const b = accountPatch;
    adminPatch = {};
    accountPatch = {};
    if (Object.keys(a).length) void send({ t: "admin", patch: a });
    if (Object.keys(b).length) void send({ t: "account", patch: b as Extract<Command, { t: "account" }>["patch"] });
    pending--;
  }, 600);
}

/** Edit admin settings (typing-friendly: saved shortly after the last change). */
export function patchAdmin(p: Partial<AdminConfig>) {
  setState((s) => applyCommand(s, { t: "admin", patch: p }, nowMs()).state);
  adminPatch = { ...adminPatch, ...p };
  schedulePatch();
}

export function patchAccount(p: Partial<Pick<Account, "name" | "login" | "server" | "leverage">>) {
  setState((s) => ({ ...s, account: { ...s.account, ...p } }));
  accountPatch = { ...accountPatch, ...p };
  schedulePatch();
}

/* ---------------- admin access ---------------- */

function getAdminCode(): string | null {
  return typeof window === "undefined" ? null : sessionStorage.getItem(ADMIN_KEY);
}

export function isAdminUnlocked() {
  return getAdminCode() === ADMIN_CODE;
}

export function unlockAdmin(code: string) {
  if (code === ADMIN_CODE) {
    if (typeof window !== "undefined") sessionStorage.setItem(ADMIN_KEY, code);
    return true;
  }
  return false;
}
