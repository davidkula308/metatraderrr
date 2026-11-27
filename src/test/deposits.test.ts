import { webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { applyCommand, fromShared, needsAdmin, toShared, withRealQuotes } from "@/lib/trading/commands";
import { accountFunding, fundingFromDeals, liveAccountTotals } from "@/lib/trading/funding";
import { initialState } from "@/lib/trading/ops";
import { brokerView } from "@/lib/trading/broker-feed.server";
import { handleRemoteRequest } from "@/lib/trading/remote-receiver.server";
import { debitState } from "@/lib/crypto/transfers";
import { applyRemoteConfig } from "@/lib/trading/remote";

vi.stubGlobal("crypto", webcrypto);
const now = Date.UTC(2026, 10, 26, 9);
const key = "test-only-remote-key";
const gold = () => withRealQuotes(initialState(now), [
  { symbol: "XAUUSD", price: 3000, prevClose: 3000, high: 3010, low: 2990 },
], now, () => 0.5);

describe("shared deposits and live account arithmetic", () => {
  it("initial deposit is 1000, not zero, even without recent history logs", () => {
    const s = fromShared(toShared(gold()), now + 1);
    expect(s.deals).toHaveLength(0);
    expect(liveAccountTotals(s)).toMatchObject({ deposit: 1000, withdrawal: 0, balance: 1000, profit: 0 });
  });

  it("changing deposit to 3000 preserves 100 closed profit and 100 withdrawn", () => {
    let s = gold();
    s = { ...s, account: { ...s.account, balance: 1100 } };
    s = applyCommand(s, { t: "withdraw", amount: 100 }, now + 1).state;
    const originalHistory = s.history;
    const next = applyCommand(s, { t: "setDeposit", value: 3000 }, now + 2).state;
    expect(liveAccountTotals(next)).toMatchObject({ deposit: 3000, withdrawal: 100, closedProfit: 100, balance: 3000 });
    expect(next.history).toBe(originalHistory);
    expect(applyCommand(next, { t: "setDeposit", value: 3000 }, now + 3).state.deals).toHaveLength(next.deals.length);
  });

  it("reducing a deposit changes its baseline, not the withdrawal total", () => {
    const s = applyCommand(gold(), { t: "setDeposit", value: 500 }, now + 1).state;
    expect(liveAccountTotals(s)).toMatchObject({ deposit: 500, withdrawal: 0, balance: 500, closedProfit: 0 });
  });

  it("remote deposit 3000 is an absolute total, not an extra 3000 added to the existing deposit", () => {
    let s = applyRemoteConfig(gold(), { historyDeposit: 3000, version: 1 }, now + 1);
    expect(liveAccountTotals(s)).toMatchObject({ deposit: 3000, balance: 3000, withdrawal: 0 });
    s = applyRemoteConfig(s, { historyDeposit: 3000, charge: 100, version: 2 }, now + 2);
    expect(liveAccountTotals(s)).toMatchObject({ deposit: 3000, withdrawal: 100, balance: 2900, closedProfit: 0 });
    const count = s.deals.length;
    s = applyRemoteConfig(s, { historyDeposit: 3000, charge: 100, version: 3 }, now + 3);
    expect(s.account.balance).toBe(2900);
    expect(s.deals).toHaveLength(count);
  });

  it("live history balance equals deposit minus withdrawals plus closed and floating profit without changing settled balance", () => {
    let s = applyCommand(gold(), { t: "setDeposit", value: 3000 }, now).state;
    s = applyCommand(s, { t: "open", symbol: "XAUUSD", side: "buy", volume: 0.01 }, now + 1).state;
    s = { ...s, positions: s.positions.map(p => ({ ...p, markPrice: p.openPrice + 0.4 })) };
    expect(liveAccountTotals(s)).toMatchObject({ deposit: 3000, balance: 3000, floatingProfit: 0.4, profit: 0.4, equity: 3000.4 });
    s = { ...s, positions: s.positions.map(p => ({ ...p, markPrice: p.openPrice - 0.2 })) };
    expect(liveAccountTotals(s).equity).toBe(2999.8);
    expect(s.account.balance).toBe(3000);
  });

  it("funding survives closing history retention, account reset replaces it", () => {
    const s = applyCommand(gold(), { t: "withdraw", amount: 100 }, now + 1).state;
    expect(accountFunding(fromShared(toShared({ ...s, deals: [], history: [] }), now + 2).account)).toEqual({ deposit: 1000, withdrawal: 100 });
    const reset = applyCommand(s, { t: "reset", value: 3000 }, now + 3).state;
    expect(liveAccountTotals(reset)).toMatchObject({ deposit: 3000, withdrawal: 0, closedProfit: 0, balance: 3000 });
    expect(needsAdmin({ t: "setDeposit", value: 3000 })).toBe(true);
  });

  it("a crypto debit reduces balance by 100 and reports the same 100 withdrawal", () => {
    const s = debitState(gold(), 100, now + 1)?.state;
    expect(s).toBeDefined();
    if (!s) throw new Error("Expected debit");
    expect(liveAccountTotals(s)).toMatchObject({ deposit: 1000, withdrawal: 100, balance: 900, closedProfit: 0 });
  });

  it("legacy funding is reconstructed from deposits and withdrawals, ignoring trade profit", () => {
    expect(fundingFromDeals([
      { type: "balance", profit: 3000 }, { type: "balance", profit: -100 }, { type: "buy", profit: 50 },
    ])).toEqual({ deposit: 3000, withdrawal: 100 });
    const shared = toShared(gold());
    const { deposit: _d, withdrawal: _w, ...account } = shared.account;
    expect(fromShared({ ...shared, account }, now + 1).account.deposit).toBeUndefined();
  });

  it("broker view includes the real funding totals without changing settled balance", () => {
    const s = applyCommand(gold(), { t: "withdraw", amount: 100 }, now + 1).state;
    const view = brokerView({ shared: toShared(s), logs: [], full: true, result: null, serverTime: now });
    expect(view.account).toMatchObject({ deposit: 1000, withdrawal: 100, balance: 900, equity: 900, closedProfit: 0 });
  });
});

describe("remote account readback", () => {
  it("GET requires the remote Bearer key before returning deposit and withdrawal", async () => {
    const read = vi.fn().mockResolvedValue({ account: { deposit: 3000, withdrawal: 100 } });
    const url = "https://example.test/api/public/remote-config";
    expect((await handleRemoteRequest(new Request(url), key, vi.fn(), read)).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    const scope = "tenant:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const response = await handleRemoteRequest(new Request(url, { headers: { Authorization: `Bearer ${key}`, "X-Controller-Scope": scope, "X-Controller-Token": "A".repeat(64) } }), key, vi.fn(), read);
    expect(await response.json()).toEqual({ ok: true, isolationVersion: 1, scopeId: scope, account: { deposit: 3000, withdrawal: 100 } });
  });

  it("POST returns saved totals and an empty poll does not change settings", async () => {
    const save = vi.fn().mockResolvedValue({ deposit: 3000, withdrawal: 100 });
    const read = vi.fn().mockResolvedValue({ deposit: 3000, withdrawal: 100 });
    const scope = "tenant:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const req = (body: object) => new Request("https://example.test/api/public/remote-config", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Controller-Scope": scope, "X-Controller-Token": "A".repeat(64) },
      body: JSON.stringify({ ...body, scopeId: scope, isolationVersion: 1 }),
    });
    expect(await (await handleRemoteRequest(req({ lot: 0.01 }), key, save, read)).json()).toEqual({ ok: true, isolationVersion: 1, scopeId: scope, deposit: 3000, withdrawal: 100 });
    save.mockClear();
    expect(await (await handleRemoteRequest(req({}), key, save, read)).json()).toEqual({ ok: true, isolationVersion: 1, scopeId: scope, deposit: 3000, withdrawal: 100 });
    expect(save).not.toHaveBeenCalled();
  });
});