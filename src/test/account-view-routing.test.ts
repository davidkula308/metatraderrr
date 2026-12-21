import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.resetModules(); localStorage.clear(); });

describe("a trade placed while the phone is switching accounts", () => {
  it("goes to the simulated account that is still on screen, not to FBSS", async () => {
    const store = await import("@/lib/trading/store");
    const snap = (await import("@/lib/trading/ops")).initialState();
    const reply = { accountId: "a", shared: snap, logs: [], full: true, serverTime: Date.now(), result: {} };
    const sent: unknown[] = [];
    store.setTransport({
      // The FBSS account never answers, so the simulated account stays on screen.
      sync: ((d: { broker?: unknown }) => (d.broker ? new Promise(() => undefined) : Promise.resolve(reply))) as never,
      send: ((d: unknown) => { sent.push(d); return Promise.resolve(reply); }) as never,
    });
    await store.syncNow();
    void store.switchAccount("fbs");
    await store.dispatch({ t: "close", tickets: [] });
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty("broker");
  });

  it("goes to FBSS while the FBSS account is on screen", async () => {
    const store = await import("@/lib/trading/store");
    const snap = (await import("@/lib/trading/ops")).initialState();
    const link = { broker: "fbs" as const, login: "1", server: "FBS-Live", name: "FBS account", leverage: 100 };
    const reply = { accountId: "a", shared: { ...snap, account: { ...snap.account, linkedBroker: link } }, logs: [], full: true, serverTime: Date.now(), result: {}, broker: { rev: 3, mark: 0 } };
    const sent: unknown[] = [];
    store.setTransport({ sync: (() => Promise.resolve(reply)) as never, send: ((d: unknown) => { sent.push(d); return Promise.resolve(reply); }) as never });
    await store.switchAccount("fbs");
    await store.dispatch({ t: "close", tickets: [] });
    expect(sent[0]).toMatchObject({ broker: { rev: 3 } });
  });
});
