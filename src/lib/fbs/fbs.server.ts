import type { z } from "zod";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { sha } from "@/lib/licensing/crypto";
import { decryptLicenseKey, encryptLicenseKey } from "@/lib/licensing/key-vault.server";
import { round2 } from "@/lib/trading/calc";
import { clampMarkSpeed } from "@/lib/trading/scalp";
import type { Command, CommandResult } from "@/lib/trading/commands";
import { runCycle, type TerminalSnapshot } from "@/lib/trading/terminal.server";
import type { Account, BrokerLink } from "@/lib/trading/types";
import {
  FBS_ORIGIN, brokerLogs, brokerPositions, fbsAccountReply, fbsCloseReply, fbsHistoryReply, fbsLinkReply,
  fbsOrderReply, fbsProfileReply, fbsSpeedReply, refusal, ticketNumber, type FbsDeal, type FbsProfile, type fbsLinkInput,
} from "./contract";
import { brokerReadings } from "./stream";

/** The broker refused or could not be reached. Carries only a short code, never its reply. */
export class FbsError extends Error {
  constructor(public status: number, public code: string, public retryAfter?: number) { super(refusal(code)); }
}

const base = () => (process.env["FBS_BROKER_URL"] ?? "https://fbsbroker.lovable.app/api/public/mt5").replace(/\/+$/, "");
const vault = (accountId: string) => `fbs-link:${accountId}`;

/** One request to the broker. The link key and the customer's token travel only in headers, server to server. */
async function call(path: string, method: "GET" | "POST" | "PATCH" | "DELETE", token?: string, body?: unknown, timeoutMs = 10_000): Promise<unknown> {
  const key = process.env["MT5_SIMULATOR_LINK_KEY"];
  if (!key) throw new FbsError(503, "link_key_missing");
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`, Accept: "application/json",
        ...(token ? { "X-Account-Token": token } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { throw new FbsError(503, "broker_unreachable"); }
  const json = (await res.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null;
  if (res.ok && json?.ok === true) return json;
  const code = typeof json?.error === "string" && /^[a-z_]{3,40}$/.test(json.error) ? json.error : res.status >= 500 ? "broker_unreachable" : "broker_error";
  // "Retry-After: 5" — how long the broker asks to be left alone.
  const wait = Number(res.headers.get("Retry-After"));
  throw new FbsError(res.status, code, Number.isFinite(wait) && wait > 0 ? Math.min(wait, 60) : undefined);
}

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value);
  // Only the failing field names are logged: replies can hold balances and tokens.
  if (!parsed.success) { console.error("[fbs] unexpected reply", parsed.error.issues.slice(0, 5).map((i) => i.path.join("."))); throw new FbsError(502, "broker_error"); }
  return parsed.data;
}

async function savedToken(accountId: string): Promise<string | null> {
  const { data, error } = await db.from("fbs_account_links").select("encrypted_token").eq("account_id", accountId).maybeSingle();
  if (error) throw new Error("Could not read the broker link");
  return data ? decryptLicenseKey(data.encrypted_token, vault(accountId)) : null;
}

async function forget(accountId: string) {
  await runCycle({ accountId, cmd: { t: "linkBroker", link: null }, noLogs: true });
  await db.from("fbs_account_links").delete().eq("account_id", accountId);
}

/** Check the customer's FBSS login with the broker and keep only the token it returns, encrypted. */
export async function linkBroker(accountId: string, input: z.infer<typeof fbsLinkInput>): Promise<BrokerLink> {
  const previous = await savedToken(accountId);
  // The password is forwarded once and never stored or logged here.
  const reply = parse(fbsLinkReply, await call("/link", "POST", undefined, {
    login: input.login, server: input.server, password: input.password,
    installationId: (await sha(`fbs-installation:${accountId}`)).slice(0, 32),
  }));
  const link: BrokerLink = { broker: "fbs", login: reply.account.login, server: reply.account.server, name: reply.account.name?.trim() || "FBS account", leverage: reply.account.leverage };
  const saved = await db.from("fbs_account_links").upsert({
    account_id: accountId, encrypted_token: await encryptLicenseKey(reply.accountToken, vault(accountId)),
    login: link.login, server: link.server, linked_at: new Date().toISOString(),
  });
  if (saved.error) {
    await call("/link", "DELETE", reply.accountToken).catch(() => undefined);
    throw new Error("Could not save the broker link");
  }
  await runCycle({ accountId, cmd: { t: "linkBroker", link }, noLogs: true });
  if (previous && previous !== reply.accountToken) await call("/link", "DELETE", previous).catch(() => undefined);
  return link;
}

/** Remove the link here and ask the broker to revoke its token. The simulated account comes back unchanged. */
export async function unlinkBroker(accountId: string) {
  const token = await savedToken(accountId);
  await forget(accountId);
  if (token) await call("/link", "DELETE", token).catch(() => undefined);
}

/** How many pages of deals one refresh may read, and for how long; a long history arrives over the next refreshes. */
const HISTORY_PAGES = 6;
const HISTORY_BUDGET_MS = 4000;
/** Never fails: a slow or broken history read returns what it has, and the next refresh carries on from there. */
async function history(token: string, from: number): Promise<{ deals: FbsDeal[]; done: boolean }> {
  const deals: FbsDeal[] = [];
  const started = Date.now();
  // Every page of one read asks for the same window.
  const window = { from: String(Math.max(0, Math.floor(from))), to: String(started + 60_000) };
  let cursor: string | undefined;
  try {
    for (let page = 0; page < HISTORY_PAGES; page++) {
      // The account and its open trades were read first and must not be held back by a long history.
      const left = HISTORY_BUDGET_MS - (Date.now() - started);
      if (page > 0 && left < 500) return { deals, done: false };
      const query = new URLSearchParams({ ...window, ...(cursor ? { cursor } : {}) });
      const reply = parse(fbsHistoryReply, await call(`/history?${query}`, "GET", token, undefined, Math.max(1500, left)));
      deals.push(...reply.deals);
      if (reply.nextCursor === null || reply.nextCursor === undefined || !reply.deals.length) return { deals, done: true };
      cursor = String(reply.nextCursor);
    }
  } catch (error) {
    if (!(error instanceof FbsError)) throw error;
    console.warn("[fbs] history read cut short", error.status, error.code);
  }
  return { deals, done: false };
}

/** What the phone already holds of the broker account: the broker's revision and its newest deal time. */
export type BrokerView = { rev: number; mark: number };

export type BrokerReading = { token: string | null; reply?: unknown; error?: unknown };

/**
 * The broker's account as it is right now. Never rejects, so it can be started alongside the account's
 * own refresh instead of after it: a new trade reaches the phone one database round trip sooner.
 */
export function readBroker(accountId: string): Promise<BrokerReading> {
  return (async (): Promise<BrokerReading> => {
    const token = await savedToken(accountId);
    if (!token) return { token };
    try { return { token, reply: await call("/account", "GET", token) }; } catch (error) { return { token, error }; }
  })().catch((error: unknown) => ({ token: null, error }));
}

/**
 * A held connection to the broker for one linked account: the broker sends the account the moment
 * anything on it changes. Returns a refusal when there is no link or the broker offers no live feed,
 * in which case the phone keeps reading the account in turns.
 */
export async function brokerStream(accountId: string): Promise<ReadableStream<Uint8Array> | { status: number; code: string }> {
  const key = process.env["MT5_SIMULATOR_LINK_KEY"];
  const token = await savedToken(accountId).catch(() => null);
  if (!key || !token) return { status: 409, code: "not_linked" };
  // Only the opening is timed: once the broker answers, the connection is kept for as long as the phone listens.
  const opening = new AbortController();
  const timer = setTimeout(() => opening.abort(), 10_000);
  let res: Response;
  try {
    res = await fetch(`${base()}/stream`, {
      headers: { Authorization: `Bearer ${key}`, "X-Account-Token": token, Accept: "text/event-stream" },
      signal: opening.signal,
    });
  } catch { return { status: 503, code: "broker_unreachable" }; } finally { clearTimeout(timer); }
  const live = res.ok && res.body && (res.headers.get("content-type") ?? "").includes("text/event-stream");
  if (!live || !res.body) {
    await res.body?.cancel().catch(() => undefined);
    // Any answer that is not a feed means the broker cannot offer one (yet).
    return res.ok || res.status === 404 || res.status === 405 ? { status: 404, code: "no_stream" } : { status: 503, code: "broker_error" };
  }
  return res.body.pipeThrough(brokerReadings());
}

/**
 * A linked customer has two accounts side by side. Without `want`, the reply is the simulated account
 * and only names the broker one; with it, the reply is the broker's account, trades and new history.
 * Reply only: nothing read from the broker is ever saved here or sent back to it.
 */
export async function withBroker(accountId: string, snap: TerminalSnapshot, want?: BrokerView, early?: Promise<BrokerReading>): Promise<TerminalSnapshot> {
  const link = snap.shared.account.linkedBroker;
  if (!link) return snap;
  const { linkedBroker: _link, hiddenTrades: _hidden, ...own } = snap.shared.account;
  if (!want) return { ...snap, shared: { ...snap.shared, account: { ...own, other: { kind: "fbs", name: link.name, login: link.login, server: link.server, ...(link.icon ? { icon: link.icon } : {}) } } } };
  const local = async () => { await forget(accountId); return runCycle({ accountId }); };
  const read = await (early ?? readBroker(accountId));
  if (!read.token) { if (read.error) throw read.error; return local(); }
  const token = read.token;
  let reply;
  try { if (read.error) throw read.error; reply = parse(fbsAccountReply, read.reply); } catch (error) {
    if (!(error instanceof FbsError)) throw error;
    // Only the broker saying this token was revoked removes the link; anything else keeps it and is tried again.
    if (error.status === 403 && error.code === "token_revoked") return local();
    console.warn("[fbs] account read failed", error.status, error.code);
    const code = error.status === 401 ? "unauthorized" : error.status === 404 ? "not_found" : "offline";
    return { ...snap, brokerFault: { code, ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}) } };
  }
  const { positions, hidden } = brokerPositions(reply);
  const first = want.mark <= 0;
  // Deals are read when the broker says something changed or the phone asks again (it sends no revision
  // every ten seconds), from a minute before the newest deal it holds so a late-booked one is not missed.
  const past = want.rev !== reply.revision ? await history(token, first ? 0 : want.mark - 60_000) : null;
  const mark = (past?.deals ?? []).reduce((max, d) => Math.max(max, d.time), want.mark);
  const account: Account = {
    name: reply.account.name?.trim() || link.name, login: reply.account.login || link.login, server: reply.account.server?.trim() || link.server,
    leverage: link.leverage, balance: reply.account.balance, withdrawal: 0, linkedBroker: link,
    other: { kind: "sim", name: own.name, login: own.login, server: own.server, balance: own.balance, ...(own.manageHidden ? { manageHidden: true } : {}) }, ...(hidden ? { hiddenTrades: hidden } : {}),
  };
  return {
    ...snap, shared: { ...snap.shared, account, positions }, logs: past ? brokerLogs(past.deals) : [], full: first,
    broker: { rev: past && !past.done ? -1 : reply.revision, mark }, serverTime: Date.now(),
  };
}

/**
 * Admin → Save speed, while the phone shows the linked account: the speed saved in this app is sent to
 * the broker, which passes it on to its bot. `synced` is false when the broker has no way to take it yet.
 */
export async function sendBrokerSpeed(accountId: string): Promise<{ synced: boolean; forwarded: boolean; speed: number }> {
  const [token, snap] = await Promise.all([savedToken(accountId), runCycle({ accountId, noLogs: true })]);
  if (!token || !snap.shared.account.linkedBroker) throw new FbsError(404, "token_revoked");
  const speed = clampMarkSpeed(snap.shared.admin.markSpeed);
  try {
    const told = parse(fbsSpeedReply, await call("/account/settings", "PATCH", token, { requestId: crypto.randomUUID(), markSpeed: speed }));
    return { synced: true, forwarded: told.forwarded === true, speed };
  } catch (error) {
    if (!(error instanceof FbsError) || (error.status !== 404 && error.status !== 405) || error.code === "token_revoked") throw error;
    return { synced: false, forwarded: false, speed };
  }
}

/**
 * Admin → FBSS account: rename the linked account, change its number, server or picture.
 * The broker is asked first; `synced` is false when it has no way to take the change yet,
 * in which case the labels are kept here only. Any other refusal changes nothing.
 */
export async function saveBrokerProfile(accountId: string, input: FbsProfile): Promise<{ synced: boolean }> {
  const token = await savedToken(accountId);
  const link = (await runCycle({ accountId, noLogs: true })).shared.account.linkedBroker;
  if (!token || !link) throw new FbsError(404, "token_revoked");
  let synced = true;
  let next = { name: input.name, login: input.login, server: input.server };
  try {
    const told = parse(fbsProfileReply, await call("/account/profile", "PATCH", token, { requestId: crypto.randomUUID(), ...input })).account;
    next = { name: told?.name?.trim() || next.name, login: told?.login || next.login, server: told?.server?.trim() || next.server };
  } catch (error) {
    if (!(error instanceof FbsError) || (error.status !== 404 && error.status !== 405) || error.code === "token_revoked") throw error;
    synced = false;
  }
  const { icon: _old, ...kept } = link;
  await runCycle({ accountId, cmd: { t: "linkBroker", link: { ...kept, ...next, ...(input.icon ? { icon: input.icon } : {}) } }, noLogs: true });
  await db.from("fbs_account_links").update({ login: next.login, server: next.server }).eq("account_id", accountId);
  return { synced };
}

const BLOCKED = new Set<Command["t"]>(["start", "resume", "setBalance", "setDeposit", "reset", "account", "balanceRecord", "withdraw", "brokerDeposit"]);
const LINKED = "FBSS keeps this account's balance and trades. Switch to your other account in Manage Accounts to use the simulator.";

/** Refuse simulator-only history edits while the phone shows the broker's records. */
export function refuseOnBroker(): never {
  throw new Error(LINKED);
}

/** Opens and closes always retry with the same request ID, so the broker can never act twice. */
async function once(path: string, token: string, body: Record<string, unknown>) {
  const request = { requestId: crypto.randomUUID(), ...body };
  try { return await call(path, "POST", token, request); } catch (error) {
    if (!(error instanceof FbsError) || error.status < 500) throw error;
    return call(path, "POST", token, request);
  }
}

/**
 * While the phone shows the broker account, send a trade to the broker instead of the simulator.
 * Returns null when the account is not linked or the command is not a trade.
 */
export async function brokerCommand(accountId: string, cmd: Command): Promise<CommandResult | null> {
  if (cmd.t !== "open" && cmd.t !== "close" && !BLOCKED.has(cmd.t)) return null;
  const token = await savedToken(accountId);
  if (!token) return null;
  if (cmd.t !== "open" && cmd.t !== "close") throw new Error(LINKED);
  try {
    if (cmd.t === "open") {
      const reply = parse(fbsOrderReply, await once("/orders", token, { symbol: cmd.symbol, side: cmd.side, volume: cmd.volume, origin: FBS_ORIGIN }));
      return { ticket: ticketNumber(reply.position.ticket) };
    }
    const open = parse(fbsAccountReply, await call("/account", "GET", token)).positions;
    const wanted = new Set(cmd.tickets);
    const targets = open.filter((p) => wanted.has(ticketNumber(p.ticket)));
    let profit = 0;
    let count = 0;
    let failed = "";
    // A few at a time: one slow close must not hold up the rest, and the broker is not flooded.
    for (let i = 0; i < targets.length; i += 5) {
      const done = await Promise.allSettled(targets.slice(i, i + 5).map((p) => once(`/positions/${encodeURIComponent(p.ticket)}/close`, token, {})));
      for (const r of done) {
        if (r.status === "fulfilled") { profit += parse(fbsCloseReply, r.value).deal.profit; count++; }
        else if (r.reason instanceof FbsError && r.reason.code !== "not_found") failed = r.reason.message;
      }
    }
    return { profit: round2(profit), count, ...(failed && !count ? { error: failed } : {}) };
  } catch (error) {
    if (error instanceof FbsError) return { ticket: null, count: 0, error: error.message };
    throw error;
  }
}

/** Change the stop loss and take profit of one broker trade (0 clears). */
export async function modifyBrokerPosition(accountId: string, ticket: number, sl: number, tp: number) {
  const token = await savedToken(accountId);
  if (!token) throw new FbsError(404, "not_found");
  const open = parse(fbsAccountReply, await call("/account", "GET", token)).positions;
  const target = open.find((p) => ticketNumber(p.ticket) === ticket);
  if (!target) throw new FbsError(404, "not_found");
  await call(`/positions/${encodeURIComponent(target.ticket)}`, "PATCH", token, { requestId: crypto.randomUUID(), sl, tp });
}
