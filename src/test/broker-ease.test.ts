import { describe, expect, it } from "vitest";
import { brokerEase, markInterval } from "@/lib/trading/scalp";
import { initialState } from "@/lib/trading/ops";
import { applySnapshot, getState, setState, type Snapshot } from "@/lib/trading/store";
import type { Position, TerminalState } from "@/lib/trading/types";

/** A trade the broker reported at 3460 with 10 USD profit, while the phone still shows 3450 and 0. */
const brokerPosition = (over: Partial<Position> = {}): Position => ({
  ticket: 7001, symbol: "XAUUSD", type: "buy", volume: 0.01, openPrice: 3450, openTime: 1_000,
  sl: 0, tp: 0, swap: 0, commission: 0,
  markPrice: 3450, brokerProfit: 0,
  brokerTicket: "7001", brokerMark: 3460, brokerTargetProfit: 10,
  ...over,
});

const account = (speed: number, p: Position): TerminalState => {
  const base = initialState(0);
  return { ...base, admin: { ...base.admin, markSpeed: speed }, positions: [p] };
};

/** One tick of the saved speed, repeated for as many ticks as fit in `ms` real milliseconds. */
const easeFor = (speed: number, ms: number): Position => {
  let s = account(speed, brokerPosition());
  for (let i = 0; i < Math.floor(ms / markInterval(speed)); i++) s = brokerEase(s);
  return s.positions[0]!;
};

describe("linked broker trade numbers at the saved speed", () => {
  it("moves the shown profit and price toward the broker's latest values", () => {
    const p = brokerEase(account(100, brokerPosition())).positions[0]!;
    expect(p.brokerProfit).toBeGreaterThan(0);
    expect(p.brokerProfit!).toBeLessThan(10);
    expect(p.markPrice).toBeGreaterThan(3450);
    expect(p.markPrice!).toBeLessThan(3460);
  });

  it("a faster saved speed shifts the numbers sooner", () => {
    const slow = easeFor(10, 1000).brokerProfit!;
    const normal = easeFor(100, 1000).brokerProfit!;
    const fast = easeFor(300, 1000).brokerProfit!;
    expect(fast).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(slow);
  });

  it("settles exactly on the broker's own value and never past it", () => {
    const p = easeFor(100, 100_000);
    expect(p.brokerProfit).toBe(10);
    expect(p.markPrice).toBe(3460);
  });

  it("leaves trades that are not the broker's untouched", () => {
    const base = initialState(0);
    const sim: Position = { ticket: 1, symbol: "XAUUSD", type: "buy", volume: 0.01, openPrice: 3450, openTime: 1_000, sl: 0, tp: 0, swap: 0, commission: 0, sim: true, markPrice: 3450 };
    const positions = [sim];
    const s = brokerEase({ ...base, positions });
    expect(s.positions).toBe(positions);
  });

  it("keeps the values already on screen when a new broker reading arrives", () => {
    const base = initialState(0);
    const linked: TerminalState = {
      ...base,
      account: { ...base.account, linkedBroker: { broker: "fbs", login: "24810375", server: "FBS-Live", name: "FBS", leverage: 100 } },
      positions: [brokerPosition()],
    };
    const snapshot = (s: TerminalState): Snapshot => {
      const { quotesList: _q, chart: _c, settings: _set, ...shared } = s;
      return { shared, logs: [], serverTime: Date.now(), full: true, broker: { rev: 1, mark: 0 } } as unknown as Snapshot;
    };
    applySnapshot(snapshot(linked));
    // The phone is halfway through shifting toward the broker's value; the next reading must not jump it.
    setState((s) => ({ ...s, positions: s.positions.map((p) => ({ ...p, markPrice: 3455, brokerProfit: 5 })) }));
    applySnapshot(snapshot(linked));
    const p = getState().positions[0]!;
    expect(p.markPrice).toBe(3455);
    expect(p.brokerProfit).toBe(5);
    expect(p.brokerMark).toBe(3460);
    expect(p.brokerTargetProfit).toBe(10);
  });
});
