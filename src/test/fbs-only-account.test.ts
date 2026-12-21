import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.resetModules(); localStorage.clear(); });

describe("a phone whose default account was deleted in Admin", () => {
  it("opens the linked FBSS account by itself and shows its trades", async () => {
    const store = await import("@/lib/trading/store");
    const { initialState } = await import("@/lib/trading/ops");
    const base = initialState();
    const link = { broker: "fbs" as const, login: "24810487", server: "FBS-Live", name: "FBS", leverage: 100 };
    const trade = { ticket: 11, symbol: "BTCUSD", type: "buy" as const, volume: 0.03, openPrice: 45000, openTime: 1, sl: 0, tp: 0, swap: 0, commission: 0, markPrice: 45010, brokerTicket: "11", brokerProfit: 0.3, brokerMark: 45010, brokerTargetProfit: 0.3, brokerMargin: 1 };
    // This phone never opened the FBSS card: it asks for the default account, which Admin deleted.
    const deleted = { accountId: "a", shared: { ...base, account: { ...base.account, balance: 500, manageHidden: true, other: { kind: "fbs" as const, name: "FBS", login: link.login, server: link.server } } }, logs: [], full: false, serverTime: Date.now(), result: null };
    const fbs = { accountId: "a", shared: { ...base, positions: [trade], account: { ...base.account, balance: 9040.15, login: link.login, linkedBroker: link } }, logs: [], full: true, serverTime: Date.now(), result: null, broker: { rev: 915, mark: 5 } };
    const asked: boolean[] = [];
    store.setTransport({ sync: ((d: { broker?: unknown }) => { asked.push(Boolean(d.broker)); return Promise.resolve(d.broker ? fbs : deleted); }) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    await vi.waitFor(() => expect(store.getState().account.balance).toBe(9040.15));
    expect(asked).toEqual([false, true]);
    expect(localStorage.getItem("mt5sim:accountView")).toBe("fbs");
    expect(store.getState().positions.map((p) => p.brokerTicket)).toEqual(["11"]);
    expect(store.showsBroker()).toBe(true);
  });

  it("leaves a phone on the default account while that account still exists", async () => {
    const store = await import("@/lib/trading/store");
    const { initialState } = await import("@/lib/trading/ops");
    const base = initialState();
    const kept = { accountId: "a", shared: { ...base, account: { ...base.account, balance: 500, other: { kind: "fbs" as const, name: "FBS", login: "24810487", server: "FBS-Live" } } }, logs: [], full: false, serverTime: Date.now(), result: null };
    store.setTransport({ sync: (() => Promise.resolve(kept)) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    expect(store.getState().account.balance).toBe(500);
    expect(localStorage.getItem("mt5sim:accountView")).toBeNull();
  });
});
