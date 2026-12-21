import { z } from "zod";
import { resolveSymbol } from "@/lib/market/symbols";
import { round2 } from "@/lib/trading/calc";
import type { LogEntry } from "@/lib/trading/commands";
import type { ClosedPosition, Deal, OrderRec, Position, TerminalState } from "@/lib/trading/types";

export const FBS_DEFAULT_SERVER = "FBS-Live";
/** This app's name for itself in FBSS trade labels. */
export const FBS_ORIGIN = "mt5-simulator";
/** Broker history rows are numbered far above the simulator's own, so the two never look alike. */
export const FBS_LOG_BASE = 2 ** 40;

const number = z.preprocess((v) => (v === null || v === undefined || v === "" ? 0 : v), z.coerce.number()).pipe(z.number().finite());
/** Milliseconds, or a date the broker wrote as text. */
const time = z.preprocess((v) => (typeof v === "string" && !/^\d+$/.test(v) ? Date.parse(v) : v), number);
const id = z.union([z.string().min(1).max(100), z.number()]).transform(String);
const label = z.preprocess((v) => (typeof v === "string" ? v.slice(0, 40) : undefined), z.string().optional());

export const fbsPosition = z.object({
  ticket: id, symbol: z.string().min(1).max(60), type: z.enum(["buy", "sell"]),
  volume: number, openPrice: number, openTime: time, currentPrice: number,
  sl: number, tp: number, swap: number, commission: number, profit: number, origin: label,
});
export type FbsPosition = z.infer<typeof fbsPosition>;

export const fbsAccountReply = z.object({
  revision: number,
  // The name, number and server are optional: when the broker sends them, they win over what this app holds.
  account: z.object({
    balance: number, equity: number, margin: number, freeMargin: number, profit: number,
    name: z.string().max(80).nullish(), login: id.nullish(), server: z.string().max(80).nullish(),
  }),
  // One trade this app cannot read must not hide the account and every other trade.
  positions: z.array(fbsPosition.nullable().catch(null)).max(2000).transform((rows) => rows.filter((p): p is FbsPosition => p !== null)),
});
export type FbsAccountReply = z.infer<typeof fbsAccountReply>;

export const fbsDeal = z.object({
  ticket: id, positionTicket: id, time, symbol: z.string().max(60).nullish(), type: z.string().max(20),
  entry: z.enum(["in", "out"]).nullish(), volume: number, price: number, profit: number,
  swap: number, commission: number, comment: z.preprocess((v) => (typeof v === "string" ? v.slice(0, 200) : null), z.string().nullable()), origin: label,
});
export type FbsDeal = z.infer<typeof fbsDeal>;
export const fbsHistoryReply = z.object({ deals: z.array(fbsDeal.nullable().catch(null)).max(5000).transform((rows) => rows.filter((d): d is FbsDeal => d !== null)), nextCursor: z.union([z.string().max(400), z.number()]).nullish() });

export const fbsLinkReply = z.object({
  accountToken: z.string().min(16).max(512),
  account: z.object({
    login: id, server: z.string().min(1).max(80), name: z.string().max(80).nullish(),
    leverage: z.preprocess((v) => (v ? v : 100), z.coerce.number().int().min(1).max(5000)),
  }),
});
export const fbsOrderReply = z.object({ position: fbsPosition });
export const fbsCloseReply = z.object({ deal: z.object({ profit: number }) });

/** A small picture: an HTTPS address or an embedded PNG, JPEG, WebP or GIF. Empty means the default mark. */
const icon = z.string().max(60_000).refine((value) => {
  if (!value) return true;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) return true;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
});
/** Admin → FBSS account: how the linked account is labelled here and at the broker. */
export const fbsProfileInput = z.object({
  name: z.string().trim().min(1).max(80), login: z.string().trim().min(1).max(40), server: z.string().trim().min(1).max(80), icon,
});
export type FbsProfile = z.infer<typeof fbsProfileInput>;
/** What the broker answers when it takes this app's saved trade speed (a percentage, 100 = standard). */
export const fbsSpeedReply = z.object({ markSpeed: z.number().nullish(), forwarded: z.boolean().nullish() });
export const fbsProfileReply = z.object({
  account: z.object({ name: z.string().max(80).nullish(), login: id.nullish(), server: z.string().max(80).nullish() }).nullish(),
});

/** What the customer types on Manage Accounts → plus. */
export const fbsLinkInput = z.object({
  login: z.string().trim().min(1).max(40), server: z.string().trim().min(1).max(80), password: z.string().min(1).max(128),
});

/** The broker's ticket is a long text ID; screens and close requests use this stable number for it. */
export function ticketNumber(ticket: string): number {
  if (/^\d{1,15}$/.test(ticket)) return Number(ticket);
  const hexDigits = ticket.replace(/[^a-f0-9]/gi, "").slice(0, 12);
  if (hexDigits.length >= 8) return parseInt(hexDigits, 16);
  let h = 2166136261;
  for (const c of ticket) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** This app's name for a broker symbol ("BTC/USD", "btcusdt"), or null when it lists nothing like it. */
export function localSymbol(raw: string): string | null {
  const plain = raw.replace(/[^A-Za-z0-9 ]/g, "").toUpperCase();
  return resolveSymbol(raw) ?? resolveSymbol(plain) ?? (plain.endsWith("USDT") ? resolveSymbol(plain.slice(0, -1)) : null);
}

/** Open trades exactly as the broker reports them; its margin is shared out so the totals add up to its own. */
export function brokerPositions(reply: FbsAccountReply): { positions: Position[]; hidden: number } {
  const known = reply.positions.flatMap((p) => {
    const symbol = localSymbol(p.symbol);
    return symbol ? [{ p, symbol }] : [];
  });
  const weight = known.reduce((sum, { p }) => sum + p.volume * p.openPrice, 0);
  const positions = known.map(({ p, symbol }): Position => ({
    ticket: ticketNumber(p.ticket), symbol, type: p.type, volume: p.volume, openPrice: p.openPrice, openTime: p.openTime,
    sl: p.sl, tp: p.tp, swap: p.swap, commission: p.commission, markPrice: p.currentPrice,
    brokerTicket: p.ticket, brokerProfit: p.profit,
    brokerMark: p.currentPrice, brokerTargetProfit: p.profit,
    brokerMargin: weight > 0 ? (reply.account.margin * p.volume * p.openPrice) / weight : reply.account.margin / known.length,
    ...(p.origin ? { origin: p.origin } : {}),
  }));
  return { positions, hidden: reply.positions.length - known.length };
}

/** The broker's deals as this app's History lists: closed positions, orders and deals. */
export function brokerLogs(deals: FbsDeal[]): LogEntry[] {
  const rows: { at: number; kind: LogEntry["kind"]; data: LogEntry["data"] }[] = [];
  const opened = new Map<string, FbsDeal>();
  for (const d of deals) if (d.entry === "in") opened.set(d.positionTicket, d);
  for (const d of deals) {
    const side = d.type === "buy" || d.type === "sell" ? d.type : null;
    const symbol = d.symbol ? localSymbol(d.symbol) : null;
    if (!side) {
      if (d.type === "balance") {
        const deal: Deal = { ticket: ticketNumber(d.ticket), order: 0, time: d.time, symbol: null, type: "balance", entry: null, volume: 0, price: 0, profit: d.profit, comment: d.comment ?? "" };
        rows.push({ at: d.time, kind: "deal", data: deal });
      }
      continue;
    }
    if (!symbol) continue;
    const order = ticketNumber(d.positionTicket);
    const deal: Deal = { ticket: ticketNumber(d.ticket), order, time: d.time, symbol, type: side, entry: d.entry ?? null, volume: d.volume, price: d.price, profit: d.profit, comment: d.comment ?? d.origin ?? "" };
    const rec: OrderRec = { ticket: ticketNumber(d.ticket), time: d.time, doneTime: d.time, symbol, type: side, volume: d.volume, price: d.price };
    rows.push({ at: d.time, kind: "deal", data: deal }, { at: d.time, kind: "order", data: rec });
    if (d.entry !== "out") continue;
    const entry = opened.get(d.positionTicket);
    // The closing deal of a Buy is a Sell; the position keeps the side it was opened with.
    const type = entry && (entry.type === "buy" || entry.type === "sell") ? entry.type : side === "buy" ? "sell" : "buy";
    const closed: ClosedPosition = {
      ticket: order, symbol, type, volume: d.volume, openPrice: entry?.price ?? d.price, openTime: entry?.time ?? 0,
      sl: 0, tp: 0, swap: d.swap, commission: d.commission, closePrice: d.price, closeTime: d.time, profit: d.profit,
      brokerTicket: d.positionTicket, ...(entry?.origin ?? d.origin ? { origin: entry?.origin ?? d.origin ?? "" } : {}),
    };
    rows.push({ at: d.time, kind: "history", data: closed });
  }
  rows.sort((a, b) => a.at - b.at);
  return rows.map((r, i) => ({ id: FBS_LOG_BASE + i, kind: r.kind, data: r.data }));
}

/**
 * Broker history arrives in small batches that can overlap what the phone already holds.
 * Drops rows it has, and gives a closed trade the opening price and time of its earlier opening deal.
 */
export function brokerRows(rows: LogEntry[], held: Pick<TerminalState, "deals" | "orders" | "history">): LogEntry[] {
  // A repeat is the same deal ticket on the same side of the trade: an opening and a closing deal are two rows.
  const dealKey = (d: Deal) => `${d.ticket}:${d.entry ?? ""}`;
  const orderKey = (o: OrderRec) => `${o.ticket}:${o.time}`;
  const deals = new Set(held.deals.map(dealKey));
  const orders = new Set(held.orders.map(orderKey));
  const closedKey = (h: ClosedPosition) => `${h.ticket}:${h.closeTime}`;
  const closed = new Set(held.history.map(closedKey));
  const opens = new Map<number, Deal>();
  for (const d of held.deals) if (d.entry === "in") opens.set(d.order, d);
  for (const r of rows) if (r.kind === "deal" && (r.data as Deal).entry === "in") opens.set((r.data as Deal).order, r.data as Deal);
  return rows.flatMap((r): LogEntry[] => {
    if (r.kind === "deal") return deals.has(dealKey(r.data as Deal)) ? [] : [r];
    if (r.kind === "order") return orders.has(orderKey(r.data as OrderRec)) ? [] : [r];
    if (r.kind !== "history") return [r];
    const h = r.data as ClosedPosition;
    if (closed.has(closedKey(h))) return [];
    if (h.openTime) return [r];
    const open = opens.get(h.ticket);
    return [{ ...r, data: open ? { ...h, openPrice: open.price, openTime: open.time } : { ...h, openTime: h.closeTime } }];
  });
}

/** What a linked account was funded with: its balance less everything its closed trades made. */
export const brokerDeposit = (balance: number, history: ClosedPosition[]) =>
  round2(balance - history.reduce((sum, h) => sum + h.profit + h.swap + h.commission, 0));

const REFUSALS: Record<string, string> = {
  invalid_credentials: "Wrong login, server or password",
  insufficient_margin: "Not enough free margin",
  invalid_request: "The broker did not accept this request",
  not_found: "This position is no longer open",
  request_conflict: "The broker already has a different request with this ID",
  login_taken: "That account number is already used at FBSS",
  token_revoked: "The broker link was removed. Link the account again",
  unauthorized: "The broker did not accept this app's link key",
  link_key_missing: "The FBSS link key has not been saved in this app yet",
  broker_unreachable: "The broker could not be reached, try again",
};
/** A broker refusal in words a customer can act on; never the broker's raw reply. */
export const refusal = (code: string) => REFUSALS[code] ?? "The broker could not complete this, try again";
