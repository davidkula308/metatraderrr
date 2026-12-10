import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.resetModules(); });

describe("a refresh that was given up on", () => {
  it("does not overwrite the newer refresh when its answer finally arrives", async () => {
    const store = await import("@/lib/trading/store");
    const applied: number[] = [];
    const answers: ((v: unknown) => void)[] = [];
    store.setTransport({
      sync: () => new Promise((resolve) => { answers.push(resolve); }) as never,
      send: () => new Promise(() => undefined) as never,
    });
    store.onServerSnapshot(() => applied.push(applied.length));
    const slow = store.syncNow();
    const next = store.syncNow();
    const snap = (await import("@/lib/trading/ops")).initialState();
    const reply = { accountId: "a", shared: snap, logs: [], full: true, serverTime: Date.now(), result: null };
    answers[1]!(reply);
    await next;
    expect(applied).toHaveLength(1);
    answers[0]!(reply);
    await slow;
    expect(applied).toHaveLength(1);
  });
});
