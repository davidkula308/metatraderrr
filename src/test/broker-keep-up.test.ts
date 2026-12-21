import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPolling } from "@/lib/trading/poll";
import { BROKER_POLL_MS } from "@/components/mt5/Runner";
import { applySnapshot, getState } from "@/lib/trading/store";
import { toShared } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { brokerPositions, fbsAccountReply } from "@/lib/fbs/contract";

describe("keeping up with a linked broker", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("reads at least twice a second, one read at a time", async () => {
    let open = 0;
    let most = 0;
    let calls = 0;
    const poller = startPolling({
      run: () => { calls++; open++; most = Math.max(most, open); return new Promise<void>((done) => setTimeout(() => { open--; done(); }, 250)); },
      waitMs: () => BROKER_POLL_MS, giveUpMs: () => 12_000, paused: () => false,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    poller.stop();
    expect(calls).toBeGreaterThanOrEqual(20);
    expect(most).toBe(1);
  });
});

describe("one broker reading on screen", () => {
  const position = (ticket: string, profit: number) => ({
    ticket, symbol: "XAUUSD", type: "buy", volume: 0.01, openPrice: 3000, openTime: 1000, currentPrice: 3001,
    sl: 0, tp: 0, swap: 0, commission: 0, profit, origin: "flux-bot", requestId: null,
  });
  const reading = (rev: number, rows: unknown[]) => {
    const reply = fbsAccountReply.parse({
      ok: true, serverTime: 1, revision: rev, positions: rows,
      account: { name: "A", login: "24810487", server: "FBS-Live", balance: 1000, equity: 1000, margin: 0, freeMargin: 1000, marginLevel: 0, profit: 0 },
    });
    const base = initialState(0);
    const link = { broker: "fbs" as const, name: "A", login: "24810487", server: "FBS-Live", leverage: 100 };
    return {
      accountId: "acc", logs: [], full: false, serverTime: 1, result: null, broker: { rev, mark: 1 },
      shared: toShared({ ...base, account: { ...base.account, balance: 1000, linkedBroker: link }, positions: brokerPositions(reply).positions }),
    } as unknown as Parameters<typeof applySnapshot>[0];
  };

  it("shows every trade of a reading at once and drops the closed ones in the same update", () => {
    applySnapshot(reading(1, [position("t1", 1), position("t2", 2), position("t3", 3)]));
    expect(getState().positions.map((p) => p.brokerTicket)).toEqual(["t1", "t2", "t3"]);
    expect(getState().positions.map((p) => p.brokerProfit)).toEqual([1, 2, 3]);
    // Flux Bot closed two and replaced them in the same moment.
    applySnapshot(reading(2, [position("t2", 2), position("t4", 4), position("t5", 5)]));
    expect(getState().positions.map((p) => p.brokerTicket)).toEqual(["t2", "t4", "t5"]);
  });
});
