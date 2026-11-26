import { webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { applyCommand, fromShared, toShared } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { brokerActionSchema, brokerAuthorized, brokerView } from "@/lib/trading/broker-feed.server";

vi.stubGlobal("crypto", webcrypto);
const now = 1_800_000_000_000;
const requestId = "12345678-1234-4234-8234-123456789012";
const deposit = { t: "brokerDeposit" as const, amount: 100, requestId };
const view = (state: ReturnType<typeof initialState>) => brokerView({ shared: toShared(state), logs: [], full: true, result: null, serverTime: now });

describe("Exness shared deposit connection", () => {
  it("an Exness 100 deposit adds exactly 100 to MT5 funding and balance", () => {
    const state = applyCommand(initialState(now), deposit, now).state;
    expect(view(state).account).toMatchObject({ deposit: 1100, balance: 1100, closedProfit: 0 });
  });
  it("retries after reload credit the same request ID only once", () => {
    const first = applyCommand(initialState(now), deposit, now).state;
    const reloaded = fromShared(toShared(first), now + 1);
    const retried = applyCommand(reloaded, deposit, now + 2).state;
    expect(retried.account.balance).toBe(1100);
    expect(retried.deals).toHaveLength(0);
  });
  it("a reused receipt ID with a different amount is rejected", () => {
    const first = applyCommand(initialState(now), deposit, now).state;
    expect(() => applyCommand(first, { ...deposit, amount: 200 }, now + 1)).toThrow("deposit_request_conflict");
    expect(first.account.balance).toBe(1100);
  });
  it("MT5 Admin deposit changes read back to Exness without losing closed profit or withdrawals", () => {
    let state = initialState(now);
    state = { ...state, account: { ...state.account, balance: 1050 } };
    state = applyCommand(state, { t: "withdraw", amount: 100 }, now).state;
    state = applyCommand(state, { t: "setDeposit", value: 3000 }, now + 1).state;
    expect(view(state).account).toMatchObject({ deposit: 3000, withdrawal: 100, balance: 2950, closedProfit: 50 });
    state = applyCommand(state, deposit, now + 2).state;
    expect(view(state).account).toMatchObject({ deposit: 3100, balance: 3050, closedProfit: 50 });
  });
  it("invalid deposits cannot become broker commands", () => {
    for (const amount of [0, -100, 0.001, Infinity]) {
      expect(brokerActionSchema.safeParse({ action: "deposit", amount, requestId }).success).toBe(false);
    }
    expect(brokerActionSchema.safeParse({ action: "deposit", amount: 100 }).success).toBe(false);
    expect(brokerActionSchema.safeParse({ action: "deposit", amount: 100, requestId }).success).toBe(true);
  });
  it("a read-only Bearer key cannot authorize the broker write credential", async () => {
    const request = new Request("https://example.test/api/public/broker", { headers: { Authorization: "Bearer test-read-key" } });
    expect(await brokerAuthorized(request, "test-write-key")).toBe(false);
    expect(await brokerAuthorized(request, "test-read-key")).toBe(true);
  });
});