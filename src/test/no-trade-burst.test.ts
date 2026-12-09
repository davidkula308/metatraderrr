import { describe, expect, it } from "vitest";
import { advanceTo, applyCommand, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { boundedCatchUp, LIVE_CATCH_UP_MS, MAX_CATCH_UP_MS } from "@/lib/trading/terminal.server";
import type { TerminalState } from "@/lib/trading/types";

const now = Date.UTC(2026, 11, 9);
const gold = () => withRealQuotes(initialState(now), [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);
const opened = (s: TerminalState) => s.history.length + s.positions.length;

/** Run steadily, stay away for a minute, come back: count trades opened by the returning request. */
function returnAfterPause(start: TerminalState, limit: number) {
  let s = start;
  for (let t = 50; t <= 10_000; t += 50) s = advanceTo(s, now + t, () => 0.5);
  const steady = opened(s) / 10; // trades per second at the saved pace
  const back = now + 70_000;
  const after = advanceTo(boundedCatchUp(s, back, limit), back, () => 0.5);
  return { steady, burst: opened(after) - opened(s) };
}

describe("a run never shoots ahead of its saved pace after a pause", () => {
  it("Admin continuous run: a returning screen gets only the replayed seconds' worth of trades", () => {
    const { steady, burst } = returnAfterPause(applyCommand(gold(), { t: "start" }, now).state, LIVE_CATCH_UP_MS);
    expect(steady).toBeGreaterThan(0.5);
    expect(burst).toBeLessThanOrEqual(Math.ceil(steady * (LIVE_CATCH_UP_MS / 1000)) + 3);
  });
  it("the background refresh does not make up missed trades either", () => {
    const { steady, burst } = returnAfterPause(applyCommand(gold(), { t: "start" }, now).state, MAX_CATCH_UP_MS);
    expect(burst).toBeLessThanOrEqual(Math.ceil(steady * (MAX_CATCH_UP_MS / 1000)) + 3);
  });
  it("bot-started run keeps the same limit", () => {
    const s = applyRemoteConfig(gold(), { botRunning: true, symbol: "XAUUSD", lot: 0.01, continuity: "continuous" }, now);
    const { steady, burst } = returnAfterPause(s, LIVE_CATCH_UP_MS);
    expect(steady).toBeGreaterThan(0.5);
    expect(burst).toBeLessThanOrEqual(Math.ceil(steady * (LIVE_CATCH_UP_MS / 1000)) + 3);
  });
});
