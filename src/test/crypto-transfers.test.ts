import { describe, expect, it } from "vitest";
import { withRealQuotes } from "@/lib/trading/commands";
import type { TerminalState } from "@/lib/trading/types";
import { initialState } from "@/lib/trading/ops";
import { cryptoRequestIdSchema, debitState, deliverDue, verificationView, withdrawCrypto, type BinanceeClient, type Transfer, type TransferStore } from "@/lib/crypto/transfers";
import { brokerActionSchema } from "@/lib/trading/broker-feed.server";

const now = Date.UTC(2026, 10, 25, 9, 0);
const fresh = () => withRealQuotes({ ...initialState(now), positions: [] }, [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);
const dest = (o: Partial<{ asset: string; network: string; address: string }> = {}) => ({ type: "crypto" as const, asset: "USDT", network: "TRC20", address: "TKnownWalletAddress123", ...o });
const id = "7f9c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

function memStore(start: TerminalState) {
  let state = start;
  const rows = new Map<string, Transfer>();
  let debits = 0;
  const store: TransferStore = {
    async find(i) { return rows.get(i) ?? null; },
    async debit(input) {
      const ex = rows.get(input.transferId);
      if (ex) return { kind: "exists", transfer: ex };
      const d = debitState(state, input.amount, now);
      if (!d) return { kind: "insufficient" };
      state = d.state; debits++;
      const t: Transfer = { transferId: input.transferId, sourceAccount: "1", address: input.address, walletId: input.walletId, debitUsd: input.amount, creditUsdt: input.amount, status: "debited", delivery: "pending", attempts: 0, createdAt: input.createdAt };
      rows.set(t.transferId, t);
      return { kind: "ok", transfer: t };
    },
    async updateDelivery(i, p) { const t = rows.get(i); if (!t) throw new Error("Missing transfer"); rows.set(i, { ...t, delivery: p.delivery, attempts: p.attempts }); },
    async duePending() { return [...rows.values()].filter((t) => t.delivery === "pending"); },
  };
  return { store, rows, balance: () => state.account.balance, debits: () => debits };
}
function client(opts: { up?: () => boolean } = {}): BinanceeClient & { receipts: number } {
  const c = {
    receipts: 0,
    async authorize() { return { ok: true as const }; },
    async resolve(address: string) { return address === "TKnownWalletAddress123" ? { kind: "ok" as const, walletId: "w1" } : { kind: "rejected" as const }; },
    async sendReceipt() {
      if (opts.up && !opts.up()) return { status: 503, body: null };
      c.receipts++; return { status: 200, body: { ok: true, receiptId: "r1", status: "credited", duplicate: false } };
    },
  };
  return c;
}

describe("crypto transfers", () => {
  it('verification exposes pending until a 200 credited acknowledgement, including status-only replies', async () => {
    const m = memStore(fresh()), c = client();
    c.sendReceipt = async () => ({ status: 200, body: { status: 'approved' } });
    await withdrawCrypto({ amount: 26.55, requestId: id, destination: dest() }, m.store, c, now);
    const pending = m.rows.get(id);
    if (!pending) throw new Error('Missing pending transfer');
    expect(verificationView(pending).delivery).toBe('pending');
    c.sendReceipt = async () => ({ status: 200, body: { status: 'credited' } });
    await deliverDue(m.store, c, now + 10_000);
    const delivered = m.rows.get(id);
    if (!delivered) throw new Error('Missing delivered transfer');
    expect(verificationView(delivered).delivery).toBe('delivered');
    expect(m.debits()).toBe(1);
  });
  it('temporary identity/permission failures keep receipts pending without a second debit', async () => {
    const m = memStore(fresh()), c = client();
    c.sendReceipt = async () => ({ status: 403, body: { error: 'administrator_review_required' } });
    const response = await withdrawCrypto({ amount: 26.55, requestId: id, destination: dest() }, m.store, c, now);
    expect(response.body['transfer']).toMatchObject({ delivery: 'pending' });
    await deliverDue(m.store, c, now + 10_000);
    expect(m.rows.get(id)?.delivery).toBe('pending');
    expect(m.debits()).toBe(1);
  });
  it("does not debit an unauthorized customer", async () => {
    const m = memStore(fresh()); const before = m.balance(); const c = client();
    c.authorize = async () => ({ ok: false, status: 403, error: "customer_mismatch" });
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    expect(r.status).toBe(403);
    expect(m.balance()).toBe(before);
    expect(m.debits()).toBe(0);
    expect(c.receipts).toBe(0);
  });
  it("a fractional-cent amount never debits", async () => {
    const m = memStore(fresh());
    const r = await withdrawCrypto({ amount: 26.555, requestId: id, destination: dest() }, m.store, client(), now);
    expect(r.body["error"]).toBe("invalid_amount_precision");
    expect(m.debits()).toBe(0);
  });
  it("a simultaneous double click commits exactly one debit", async () => {
    const m = memStore(fresh()); const before = m.balance(); const c = client();
    const replies = await Promise.all([1, 2].map(() => withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now)));
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect(m.debits()).toBe(1);
    expect(m.balance()).toBeCloseTo(before - 100, 6);
  });
  it("receipt persistence outage leaves a committed debit pending instead of reporting a failed debit", async () => {
    const m = memStore(fresh());
    const update = m.store.updateDelivery;
    m.store.updateDelivery = async () => { throw new Error("storage unavailable"); };
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, client(), now);
    expect(r.status).toBe(200);
    expect(r.body["transfer"]).toMatchObject({ delivery: "pending" });
    m.store.updateDelivery = update;
    await deliverDue(m.store, client(), now + 10_000);
    expect(m.rows.get(id)?.delivery).toBe("delivered");
    expect(m.debits()).toBe(1);
  });
  it("Binance parameter conflicts remain pending without reversing or repeating the debit", async () => {
    const m = memStore(fresh()); const c = client();
    c.sendReceipt = async () => ({ status: 409, body: { ok: false, error: "verification_mismatch" } });
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    expect(r.body["transfer"]).toMatchObject({ delivery: "pending", status: "debited" });
    await deliverDue(m.store, c, now + 10_000);
    expect(m.rows.get(id)?.delivery).toBe("pending");
    expect(m.debits()).toBe(1);
  });
  it("accepts the unchanged Exness intent ID in broker actions and verification", async () => {
    const requestId = "withdrawal_1ec95743f6564e0bafc1af1a33e6a00b";
    const action = { action: "withdraw", amount: 26.55, requestId, destination: dest() };
    expect(brokerActionSchema.safeParse(action).success).toBe(true);
    expect(cryptoRequestIdSchema.safeParse(requestId).success).toBe(true);
    const m = memStore(fresh()); const before = m.balance();
    const r = await withdrawCrypto(action, m.store, client(), now);
    expect(r.body["transfer"]).toMatchObject({ transferId: requestId, debitUsd: 26.55 });
    expect(m.balance()).toBeCloseTo(before - 26.55, 6);
  });
  it("preserves plain withdraw without a crypto request ID", () => {
    expect(brokerActionSchema.parse({ action: "withdraw", amount: 100 })).toEqual({ action: "withdraw", amount: 100 });
  });
  it("rejects invalid request IDs without debiting", async () => {
    const m = memStore(fresh());
    expect((await withdrawCrypto({ amount: 100, requestId: "../invalid", destination: dest() }, m.store, client(), now)).status).toBe(400);
    expect(m.debits()).toBe(0);
  });
  it("rejects changed amount or destination under an existing ID without a second debit", async () => {
    const m = memStore(fresh()); const c = client();
    await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    for (const input of [
      { amount: 101, requestId: id, destination: dest() },
      { amount: 100, requestId: id, destination: dest({ address: "TOtherWalletAddress999" }) },
    ]) {
      const r = await withdrawCrypto(input, m.store, c, now);
      expect(r.status).toBe(409);
      expect(r.body["error"]).toBe("request_id_conflict");
    }
    expect(m.debits()).toBe(1);
  });
  it("approval alone is not delivery confirmation", async () => {
    const m = memStore(fresh()); const c = client();
    c.sendReceipt = async () => ({ status: 200, body: { ok: true, receiptId: "r1", status: "approved", duplicate: false } });
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    expect(r.body["transfer"]).toMatchObject({ delivery: "pending" });
  });
  it("409 does not imply credited and retries without a second debit", async () => {
    const m = memStore(fresh()); const c = client();
    c.sendReceipt = async () => ({ status: 409, body: { ok: true, receiptId: "r1", status: "credited", duplicate: false } });
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    expect(r.body["transfer"]).toMatchObject({ delivery: "pending" });
    await deliverDue(m.store, client(), now + 10_000);
    expect(m.rows.get(id)?.delivery).toBe("delivered");
    expect(m.debits()).toBe(1);
  });
  it("100 USD debits exactly 100 and credits 100 USDT", async () => {
    const m = memStore(fresh()); const before = m.balance();
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, client(), now);
    expect(r.status).toBe(200);
    expect(m.balance()).toBeCloseTo(before - 100, 6);
    expect(r.body["transfer"]).toMatchObject({ debitUsd: 100, creditUsdt: 100, status: "debited", delivery: "delivered" });
  });
  it("same requestId twice debits once", async () => {
    const m = memStore(fresh()); const before = m.balance(); const c = client();
    await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    const again = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    expect(again.status).toBe(200);
    expect(m.debits()).toBe(1);
    expect(m.balance()).toBeCloseTo(before - 100, 6);
  });
  it("unknown address, wrong network and insufficient funds never debit", async () => {
    const m = memStore(fresh()); const before = m.balance();
    expect((await withdrawCrypto({ amount: 100, requestId: id, destination: dest({ address: "TUnknownAddress999999" }) }, m.store, client(), now)).status).toBe(422);
    expect((await withdrawCrypto({ amount: 100, requestId: id, destination: dest({ network: "ERC20" }) }, m.store, client(), now)).status).toBe(422);
    const r = await withdrawCrypto({ amount: before + 1, requestId: id, destination: dest() }, m.store, client(), now);
    expect(r.body["error"]).toBe("insufficient_funds");
    expect(m.debits()).toBe(0);
    expect(m.balance()).toBe(before);
  });
  it("stays pending during a Binancee outage and is delivered once later", async () => {
    let up = false;
    const m = memStore(fresh()); const c = client({ up: () => up });
    const r = await withdrawCrypto({ amount: 100, requestId: id, destination: dest() }, m.store, c, now);
    expect(r.body["transfer"]).toMatchObject({ delivery: "pending" });
    await deliverDue(m.store, c, now + 10_000);
    expect(m.rows.get(id)?.delivery).toBe("pending");
    up = true;
    await deliverDue(m.store, c, now + 60_000);
    await deliverDue(m.store, c, now + 120_000);
    expect(m.rows.get(id)?.delivery).toBe("delivered");
    expect(c.receipts).toBe(1);
    expect(m.debits()).toBe(1);
  });
});
