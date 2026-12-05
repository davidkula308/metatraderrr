import { afterEach, describe, expect, it, vi } from "vitest";
import { applySnapshot, getState, learnClock, nowMs, setClockSkew, type Snapshot } from "@/lib/trading/store";
import { markInterval, scalpMark } from "@/lib/trading/scalp";
import { initialState } from "@/lib/trading/ops";
import type { Position, TerminalState } from "@/lib/trading/types";

afterEach(() => { vi.useRealTimers(); setClockSkew(0); });

describe("saved speed on the phone", () => {
  it("a late server reply shows the value of the phone's current step, not the older one", () => {
    vi.useFakeTimers();
    const every = markInterval(10); // 10% = one value every 700 ms
    expect(every).toBe(700);
    const t0 = 1_800_000_000_000 - (1_800_000_000_000 % every) + 5 * every;
    const base = initialState(0);
    const position = { ...base.positions[0], ticket: 4242, symbol: "XAUUSD", type: "buy", volume: 0.01, openPrice: 3450, openTime: t0 - 1000, closeAt: t0 + 60_000, targetProfit: 1.2, sim: true, swap: 0, commission: 0 } as Position;
    const account: TerminalState = { ...base, admin: { ...base.admin, markSpeed: 10 }, positions: [position] };
    // The server marked the trade one step ago; the reply arrives during the next step.
    const stale = scalpMark(account, t0 - 10);
    vi.setSystemTime(t0 + 300);
    const fresh = scalpMark(account, nowMs());
    expect(stale.positions[0]?.markPrice).not.toBe(fresh.positions[0]?.markPrice);
    const { quotesList: _q, chart: _c, settings: _s, ...shared } = stale;
    applySnapshot({ shared, logs: [], serverTime: t0 - 10, full: true } as unknown as Snapshot);
    expect(getState().positions[0]?.markPrice).toBe(fresh.positions[0]?.markPrice);
    // Within the same 700 ms step another reply changes nothing.
    vi.setSystemTime(t0 + 650);
    applySnapshot({ shared, logs: [], serverTime: t0 - 10, full: true } as unknown as Snapshot);
    expect(getState().positions[0]?.markPrice).toBe(fresh.positions[0]?.markPrice);
  });

  it("slow replies do not move the learned server clock", () => {
    setClockSkew(0);
    learnClock(40, 80);
    expect(nowMs() - Date.now()).toBe(40);
    learnClock(400, 900); // slow reply, estimate off by its delay
    expect(nowMs() - Date.now()).toBe(40);
    learnClock(5000, 900); // a real clock change is still adopted
    expect(nowMs() - Date.now()).toBe(5000);
  });
});
