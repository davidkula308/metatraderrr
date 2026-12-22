import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "@/lib/trading/store";
import type { LogEntry } from "@/lib/trading/commands";

afterEach(() => { vi.restoreAllMocks(); vi.resetModules(); localStorage.clear(); });

describe("a phone left on a removed FBSS account", () => {
  it.each(["removed on another phone", "revoked by FBSS", "reopened after removal", "storage write blocked"])("reloads default history when %s", async (scenario) => {
    localStorage.setItem("mt5sim:accountView", "fbs");
    if (scenario === "storage write blocked") vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const store = await import("@/lib/trading/store");
    const { initialState } = await import("@/lib/trading/ops");
    const base = initialState();
    const closed = { ticket: 11, symbol: "BTCUSD", type: "buy" as const, volume: 0.03, openPrice: 45000, openTime: 1, sl: 0, tp: 0, swap: 0, commission: 0, closePrice: 45010, closeTime: 2, profit: 0.3 };
    const logs: LogEntry[] = [{ id: 10, kind: "history", data: closed }];
    const local: Snapshot = { accountId: "a", shared: base, logs, full: true, serverTime: Date.now(), result: null };
    if (scenario !== "reopened after removal") store.applySnapshot({ ...local, shared: { ...base, account: { ...base.account, linkedBroker: { broker: "fbs", login: "24810487", server: "FBS-Live", name: "FBS", leverage: 100 } } }, broker: { rev: 7, mark: 5 }, logs: [] });
    const asked: { since: number; broker: boolean }[] = [];
    store.setTransport({
      sync: async (d) => {
        asked.push({ since: d.since, broker: Boolean(d.broker) });
        // A removed link returns no overlay. Broker requests suppress local logs at the server;
        // revocation instead already returns a full local snapshot from withBroker().
        return d.broker && scenario !== "revoked by FBSS" ? { ...local, logs: [], full: false } : { ...local, full: d.since === 0, logs: logs.filter((r) => r.id > d.since) };
      },
      send: async () => { throw new Error("No manual command should be needed"); },
    });
    await store.syncNow();
    await vi.waitFor(() => expect(store.getState().history.map((p) => p.ticket)).toEqual([11]));
    expect(asked.slice(0, 2)).toEqual([{ since: 0, broker: true }, { since: 0, broker: false }]);
    expect(store.showsBroker()).toBe(false);
    expect(store.getState().account.linkedBroker).toBeUndefined();
    if (scenario !== "storage write blocked") expect(localStorage.getItem("mt5sim:accountView")).toBe("sim");
    logs.push({ id: 12, kind: "history", data: { ...closed, ticket: 12 } });
    await store.syncNow();
    expect(asked.at(-1)).toEqual({ since: 10, broker: false });
    expect(store.getState().history.map((p) => p.ticket)).toEqual([12, 11]);
  });
});