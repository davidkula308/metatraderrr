import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.resetModules(); localStorage.clear(); });

async function linked() {
  const store = await import("@/lib/trading/store");
  const { initialState } = await import("@/lib/trading/ops");
  const base = initialState();
  const link = { broker: "fbs" as const, login: "24810487", server: "FBS-Live", name: "FBS", leverage: 100 };
  const reply = (balance: number, rev: number, extra: object = {}) => ({
    accountId: "a", shared: { ...base, account: { ...base.account, balance, linkedBroker: link } }, logs: [], full: false,
    serverTime: Date.now(), result: null, broker: { rev, mark: 5 }, ...extra,
  });
  localStorage.setItem("mt5sim:accountView", "fbs");
  return { store, reply };
}

describe("the FBSS link on a phone", () => {
  it("keeps the account on screen and names the problem when the broker cannot be read", async () => {
    const { store, reply } = await linked();
    const answers: unknown[] = [reply(100, 7), { ...reply(0, 0), broker: undefined, brokerFault: { code: "offline", retryAfter: 5 } }, { ...reply(0, 0), broker: undefined, brokerFault: { code: "unauthorized" } }];
    store.setTransport({ sync: (() => Promise.resolve(answers.shift())) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    expect(store.getLinkHealth().fault).toBe("");
    const at = store.getLinkHealth().at;
    expect(at).toBeGreaterThan(0);
    await store.syncNow();
    expect(store.getLinkHealth()).toEqual({ at, fault: "offline", retryMs: 5000 });
    expect(store.getState().account.balance).toBe(100);
    expect(store.getState().account.linkedBroker).toBeTruthy();
    await store.syncNow();
    expect(store.getLinkHealth().fault).toBe("unauthorized");
    expect(store.getState().account.balance).toBe(100);
  });

  it("shows every reading even when the revision is unchanged, and asks for deals again after 10 seconds", async () => {
    vi.useFakeTimers();
    try {
      const { store, reply } = await linked();
      const asked: number[] = [];
      let balance = 100;
      store.setTransport({
        sync: ((d: { broker?: { rev: number } }) => { asked.push(d.broker?.rev ?? NaN); return Promise.resolve(reply(balance++, 7)); }) as never,
        send: (() => new Promise(() => undefined)) as never,
      });
      await store.syncNow();
      await store.syncNow();
      expect(store.getState().account.balance).toBe(101);
      vi.advanceTimersByTime(4000);
      await store.syncNow();
      vi.advanceTimersByTime(6001);
      await store.syncNow();
      expect(store.getState().account.balance).toBe(103);
      expect(asked).toEqual([-1, 7, 7, -1]);
    } finally { vi.useRealTimers(); }
  });

  it("shows a slow answer that arrives after the next reading was sent", async () => {
    const { store, reply } = await linked();
    const answers: ((v: unknown) => void)[] = [];
    store.setTransport({ sync: (() => new Promise((resolve) => { answers.push(resolve); })) as never, send: (() => new Promise(() => undefined)) as never });
    const slow = store.syncNow();
    const next = store.syncNow();
    answers[0]!(reply(250, 8));
    await slow;
    expect(store.getState().account.balance).toBe(250);
    answers[1]!(reply(260, 8));
    await next;
    expect(store.getState().account.balance).toBe(260);
  });
});
