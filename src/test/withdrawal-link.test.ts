import { describe, expect, it } from "vitest";
import { signWithdrawalLink, withdrawalLinkAuthorized, withdrawalLinkDebit, WITHDRAWAL_LINK_COMMENT, type WithdrawalLinkDeps } from "@/lib/crypto/withdrawal-link";
import { debitState, type Transfer } from "@/lib/crypto/transfers";
import { initialState } from "@/lib/trading/ops";

const KEY = "made-up-withdrawal-link-key-0001";
const NOW = 1_800_000_000_000;
const address = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE";
const body = { transferId: "wd_link_test_0001", sourceApp: "exness", amountUsd: 66.52, asset: "USDT", network: "TRC20", address };

async function signed(raw: string, over: Record<string, string> = {}, ts = String(NOW / 1000)) {
  return new Headers({ authorization: `Bearer ${KEY}`, "x-withdrawal-timestamp": ts, "x-withdrawal-signature": await signWithdrawalLink(KEY, ts, raw), ...over });
}

function account(balance: number, accountId = "33333333-3333-4333-8333-333333333333") {
  const db = { balance, transfers: [] as Transfer[], debits: 0 };
  const deps: WithdrawalLinkDeps = {
    accountId,
    find: async (id) => db.transfers.find((t) => t.transferId === id) ?? null,
    debit: async (i) => {
      if (i.amount > db.balance) return { kind: "insufficient" };
      db.balance = Math.round((db.balance - i.amount) * 100) / 100; db.debits++;
      const transfer: Transfer = { transferId: i.transferId, sourceAccount: "7001", address: i.address, walletId: i.walletId, debitUsd: i.amount, creditUsdt: i.amount, status: "debited", delivery: "pending", attempts: 0, createdAt: i.createdAt };
      db.transfers.push(transfer);
      return { kind: "ok", transfer };
    },
    totals: async () => ({ balance: db.balance, equity: db.balance, freeMargin: db.balance }),
  };
  return { db, deps };
}

describe("withdrawal link signature", () => {
  const raw = JSON.stringify(body);
  it("accepts a correctly signed fresh request", async () => {
    expect(await withdrawalLinkAuthorized(await signed(raw), raw, KEY, NOW)).toBe(true);
  });
  it("rejects a changed body, wrong bearer, stale timestamp and missing key", async () => {
    expect(await withdrawalLinkAuthorized(await signed(raw), raw.replace("66.52", "966.52"), KEY, NOW)).toBe(false);
    expect(await withdrawalLinkAuthorized(await signed(raw, { authorization: "Bearer other-made-up-key-000000000" }), raw, KEY, NOW)).toBe(false);
    expect(await withdrawalLinkAuthorized(await signed(raw, {}, String(NOW / 1000 - 301)), raw, KEY, NOW)).toBe(false);
    expect(await withdrawalLinkAuthorized(await signed(raw), raw, undefined, NOW)).toBe(false);
  });
});

describe("withdrawal link debit", () => {
  it("debits the amount once and returns the new totals", async () => {
    const { db, deps } = account(100);
    const r = await withdrawalLinkDebit(body, deps, NOW);
    expect(r).toEqual({ status: 200, body: { ok: true, transferId: body.transferId, status: "debited", accountId: deps.accountId, balance: 33.48, equity: 33.48, freeMargin: 33.48 } });
    expect(db.debits).toBe(1);
  });
  it("the same transferId replies again without a second debit", async () => {
    const { db, deps } = account(100);
    await withdrawalLinkDebit(body, deps, NOW);
    const again = await withdrawalLinkDebit(body, deps, NOW);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ ok: true, duplicate: true, balance: 33.48 });
    expect(db.debits).toBe(1);
  });
  it("the same transferId with different details is a conflict", async () => {
    const { db, deps } = account(100);
    await withdrawalLinkDebit(body, deps, NOW);
    expect((await withdrawalLinkDebit({ ...body, amountUsd: 10 }, deps, NOW)).status).toBe(409);
    expect(db.debits).toBe(1);
  });
  it("too little money is refused with insufficient_funds", async () => {
    const { db, deps } = account(50);
    expect(await withdrawalLinkDebit(body, deps, NOW)).toEqual({ status: 400, body: { ok: false, error: "insufficient_funds" } });
    expect(db.balance).toBe(50);
  });
  it("rejects bad amounts, assets, networks, addresses and source apps", async () => {
    const { db, deps } = account(100);
    for (const bad of [{ amountUsd: 0 }, { amountUsd: 1.234 }, { asset: "BTC" }, { network: "ERC20" }, { address: "0xabc" }, { sourceApp: "binance" }, { transferId: "short" }]) {
      expect((await withdrawalLinkDebit({ ...body, ...bad }, deps, NOW)).status).toBe(400);
    }
    expect(db.debits).toBe(0);
  });
  it("records the withdrawal in history with the link caption", () => {
    const s = initialState(NOW);
    const out = debitState({ ...s, account: { ...s.account, balance: 100, deposit: 100, withdrawal: 0 } }, 66.52, NOW, WITHDRAWAL_LINK_COMMENT);
    expect(out?.state.account.balance).toBe(33.48);
    expect(out?.state.deals[0]).toMatchObject({ type: "balance", profit: -66.52, comment: WITHDRAWAL_LINK_COMMENT });
  });
});
