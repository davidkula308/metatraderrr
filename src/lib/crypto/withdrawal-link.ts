import { z } from "zod";
import { round2 } from "@/lib/trading/calc";
import { cryptoRequestIdSchema, type DebitOutcome, type Transfer } from "./transfers";

export const WITHDRAWAL_LINK_COMMENT = "USDT TRC20 withdrawal to Binance";
export const WITHDRAWAL_LINK_WALLET = "withdrawal-link";
const MAX_SKEW_SECONDS = 300;

export const withdrawalLinkSchema = z.object({
  transferId: cryptoRequestIdSchema,
  sourceApp: z.literal("exness"),
  amountUsd: z.number().positive().max(1e9).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6),
  asset: z.literal("USDT"),
  network: z.literal("TRC20"),
  address: z.string().regex(/^T[1-9A-HJ-NP-Za-km-z]{33}$/),
});

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
/** Compare digests of both values so length and content never leak through timing. */
async function same(a: string, b: string) {
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= (p[i] ?? 0) ^ (q[i] ?? 0);
  return diff === 0;
}

export async function signWithdrawalLink(key: string, timestamp: string, rawBody: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `sha256=${hex(await crypto.subtle.sign("HMAC", k, enc.encode(`${timestamp}.${rawBody}`)))}`;
}

/** Bearer key, fresh timestamp and HMAC over the raw body must all match. */
export async function withdrawalLinkAuthorized(headers: Headers, rawBody: string, key: string | undefined, now: number) {
  if (!key || key.length < 16) return false;
  const timestamp = headers.get("x-withdrawal-timestamp") ?? "";
  const bearer = await same(headers.get("authorization") ?? "", `Bearer ${key}`);
  const signed = await same(headers.get("x-withdrawal-signature") ?? "", await signWithdrawalLink(key, timestamp, rawBody));
  const fresh = /^\d{1,12}$/.test(timestamp) && Math.abs(Math.floor(now / 1000) - Number(timestamp)) <= MAX_SKEW_SECONDS;
  return bearer && signed && fresh;
}

export interface WithdrawalLinkDeps {
  accountId: string;
  find(transferId: string): Promise<Transfer | null>;
  debit(input: { transferId: string; amount: number; address: string; walletId: string; createdAt: string; channel: "link"; comment: string }): Promise<DebitOutcome>;
  totals(): Promise<{ balance: number; equity: number; freeMargin: number }>;
}

/** Debits the verified account exactly once per transferId; never contacts Binance. */
export async function withdrawalLinkDebit(body: unknown, deps: WithdrawalLinkDeps, now: number): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = withdrawalLinkSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { ok: false, error: "invalid_request" } };
  const input = parsed.data;
  const amount = round2(input.amountUsd);
  const reply = async (transfer: Transfer, duplicate: boolean) => {
    if (transfer.debitUsd !== amount || transfer.address !== input.address) return { status: 409, body: { ok: false, error: "transfer_id_conflict" } };
    return { status: 200, body: { ok: true, transferId: transfer.transferId, status: "debited", accountId: deps.accountId, ...(await deps.totals()), ...(duplicate ? { duplicate: true } : {}) } };
  };
  const existing = await deps.find(input.transferId);
  if (existing) return reply(existing, true);
  const r = await deps.debit({ transferId: input.transferId, amount, address: input.address, walletId: WITHDRAWAL_LINK_WALLET, createdAt: new Date(now).toISOString(), channel: "link", comment: WITHDRAWAL_LINK_COMMENT });
  if (r.kind === "insufficient") return { status: 400, body: { ok: false, error: "insufficient_funds" } };
  return reply(r.transfer, r.kind === "exists");
}
