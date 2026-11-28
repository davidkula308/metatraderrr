import { z } from "zod";
import { applyCommand, toShared } from "@/lib/trading/commands";
import type { TerminalState } from "@/lib/trading/types";
import { round2, summarize } from "@/lib/trading/calc";

// Shared with Exness/Binance: retain the exact intent ID, including underscores.
export const cryptoRequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);

export const cryptoDestinationSchema = z.object({
  type: z.literal("crypto"),
  asset: z.string().max(20),
  network: z.string().max(20),
  address: z.string().trim().min(10).max(128).regex(/^[A-Za-z0-9]+$/),
});

export interface Transfer {
  transferId: string;
  sourceAccount: string;
  address: string;
  walletId: string;
  debitUsd: number;
  creditUsdt: number;
  status: "debited" | "reversed";
  delivery: "pending" | "delivered" | "failed_permanent";
  attempts: number;
  createdAt: string;
}

export type DebitOutcome = { kind: "ok"; transfer: Transfer } | { kind: "exists"; transfer: Transfer } | { kind: "insufficient" };

export interface TransferStore {
  find(id: string): Promise<Transfer | null>;
  /** Atomically records the transfer (delivery pending) and debits the account. */
  debit(input: { transferId: string; amount: number; address: string; walletId: string; createdAt: string }): Promise<DebitOutcome>;
  updateDelivery(id: string, patch: { delivery: Transfer["delivery"]; attempts: number; lastError: string | null; nextAttemptAt: string | null; deliveredAt: string | null }): Promise<void>;
  duePending(nowIso: string): Promise<Transfer[]>;
}

export type ResolveResult = { kind: "ok"; walletId: string } | { kind: "rejected" } | { kind: "unavailable" };
export type SendResult = { status: number; body: unknown } | { status: 0; error: string };

export interface BinanceeClient {
  authorize(input: { requestId: string; amount: number; address: string }): Promise<{ ok: true } | { ok: false; status: number; error: string }>;
  resolve(address: string): Promise<ResolveResult>;
  sendReceipt(body: unknown): Promise<SendResult>;
}

export const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000, 7_200_000, 14_400_000];
export const MAX_DELIVERY_WINDOW_MS = 24 * 3_600_000;

export function nextDelay(attempts: number): number {
  return RETRY_DELAYS_MS[Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)] ?? 14_400_000;
}

/** Debits exactly `amount` from the balance, or refuses when it exceeds balance or free margin. */
export function debitState(s: TerminalState, amount: number, now: number): { state: TerminalState } | null {
  const sh = toShared(s);
  const sum = summarize(sh.account.balance, sh.positions, sh.display, sh.account.leverage);
  const available = Math.min(sum.balance, sum.freeMargin);
  if (!(amount > 0) || amount > round2(available)) return null;
  return { state: applyCommand(s, { t: "withdraw", amount }, now).state };
}

export function publicTransfer(t: Transfer) {
  return {
    transferId: t.transferId, status: t.status, delivery: t.delivery, debitUsd: t.debitUsd, creditUsdt: t.creditUsdt,
    asset: "USDT", network: "TRC20", destination: { address: t.address, walletId: t.walletId }, createdAt: t.createdAt,
  };
}

export function verificationView(t: Transfer) {
  return {
    transferId: t.transferId, status: t.status, sourceAccount: t.sourceAccount, asset: "USDT", network: "TRC20",
    debitUsd: t.debitUsd, creditUsdt: t.creditUsdt, destination: { address: t.address, walletId: t.walletId }, createdAt: t.createdAt,
  };
}

export function receiptBody(t: Transfer) {
  return {
    type: "crypto_transfer.receipt", transferId: t.transferId, sourceApp: "mt5-simulator", sourceAccount: t.sourceAccount,
    destination: { address: t.address, walletId: t.walletId }, asset: "USDT", network: "TRC20",
    debitUsd: t.debitUsd, creditUsdt: t.creditUsdt, status: "debited", createdAt: t.createdAt,
  };
}

/** One delivery attempt. Never debits; only updates delivery status. */
export async function deliver(t: Transfer, store: TransferStore, client: BinanceeClient, now: number): Promise<Transfer["delivery"]> {
  if (t.delivery !== "pending" || t.status !== "debited") return t.delivery;
  const attempts = t.attempts + 1;
  let res: SendResult;
  try { res = await client.sendReceipt(receiptBody(t)); } catch (e) { res = { status: 0, error: e instanceof Error ? e.message : "network error" }; }
  const body = "body" in res ? (res.body as { ok?: unknown; status?: unknown } | null) : null;
  if (res.status === 200 && body?.ok === true && body.status === "credited") {
    await store.updateDelivery(t.transferId, { delivery: "delivered", attempts, lastError: null, nextAttemptAt: null, deliveredAt: new Date(now).toISOString() });
    return "delivered";
  }
  const error = `HTTP ${res.status}`;
  const conflictBody = "body" in res ? res.body as { error?: unknown; retryable?: unknown } | null : null;
  const parameterConflict = res.status === 409 && (conflictBody?.error === "request_id_conflict" || conflictBody?.error === "verification_mismatch" || conflictBody?.error === "wallet_mismatch");
  const permanent = parameterConflict || (res.status >= 400 && res.status < 500 && res.status !== 409) || now - Date.parse(t.createdAt) >= MAX_DELIVERY_WINDOW_MS;
  if (permanent) {
    console.error(`[crypto-transfer] ${t.transferId} delivery failed permanently: ${error}`);
    await store.updateDelivery(t.transferId, { delivery: "failed_permanent", attempts, lastError: error, nextAttemptAt: null, deliveredAt: null });
    return "failed_permanent";
  }
  await store.updateDelivery(t.transferId, { delivery: "pending", attempts, lastError: error, nextAttemptAt: new Date(now + nextDelay(attempts)).toISOString(), deliveredAt: null });
  return "pending";
}

export async function deliverDue(store: TransferStore, client: BinanceeClient, now: number): Promise<number> {
  const due = await store.duePending(new Date(now).toISOString());
  for (const t of due) {
    // A failed row must not prevent delivery for other accounts.
    try { await deliver(t, store, client, now); }
    catch { console.error("[crypto-transfer] delivery attempt could not be persisted"); }
  }
  return due.length;
}

type Reply = { status: number; body: Record<string, unknown> };

export async function withdrawCrypto(
  input: { amount: number; requestId: string; destination: z.infer<typeof cryptoDestinationSchema> },
  store: TransferStore, client: BinanceeClient, now: number,
): Promise<Reply> {
  if (!cryptoRequestIdSchema.safeParse(input.requestId).success) return { status: 400, body: { ok: false, error: "invalid_request_id" } };
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > 1e9 || Math.abs(input.amount * 100 - Math.round(input.amount * 100)) > 1e-6) return { status: 422, body: { ok: false, error: "invalid_amount_precision" } };
  if (input.destination.asset !== "USDT" || input.destination.network !== "TRC20") return { status: 422, body: { ok: false, error: "unsupported_asset_or_network" } };
  const amount = round2(input.amount);
  const existing = await store.find(input.requestId);
  const existingReply = (transfer: Transfer): Reply => {
    if (transfer.debitUsd !== amount || transfer.address !== input.destination.address) return { status: 409, body: { ok: false, error: "request_id_conflict" } };
    return { status: 200, body: { ok: true, transfer: publicTransfer(transfer) } };
  };
  if (existing) return existingReply(existing);
  const permission = await client.authorize({ requestId: input.requestId, amount, address: input.destination.address });
  if (!permission.ok) return { status: permission.status, body: { ok: false, error: permission.error } };
  const resolved = await client.resolve(input.destination.address);
  if (resolved.kind === "rejected") return { status: 422, body: { ok: false, error: "unknown_address" } };
  if (resolved.kind === "unavailable") return { status: 503, body: { ok: false, error: "binancee_unavailable" } };
  const r = await store.debit({ transferId: input.requestId, amount, address: input.destination.address, walletId: resolved.walletId, createdAt: new Date(now).toISOString() });
  if (r.kind === "insufficient") return { status: 422, body: { ok: false, error: "insufficient_funds" } };
  if (r.kind === "exists") return existingReply(r.transfer);
  // The debit/outbox already committed. A timeout persisting its acknowledgement
  // must not make the caller think the debit failed; the durable outbox will retry.
  let delivery: Transfer["delivery"] = "pending";
  try { delivery = await deliver(r.transfer, store, client, now); }
  catch { console.error("[crypto-transfer] committed transfer awaits delivery retry"); }
  return { status: 200, body: { ok: true, transfer: publicTransfer({ ...r.transfer, delivery }) } };
}
