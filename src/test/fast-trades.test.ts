import { describe, expect, it } from "vitest";
import { advanceTo, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { startEngine } from "@/lib/trading/engine";
import type { TerminalState } from "@/lib/trading/types";

const now = Date.UTC(2026, 10, 25, 13, 0);
const gold = () => withRealQuotes({ ...initialState(now), deals: [], history: [] }, [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);

function run(start: TerminalState, ms: number) {
  let s = start;
  let overlap = false;
  for (let t = now + 50; t <= now + ms; t += 50) {
    s = advanceTo(s, t);
    if (s.history.length > 0 && s.positions.length > 0) overlap = true;
  }
  return { s, overlap };
}

function checkRules(s: TerminalState) {
  const batch = s.history.slice(0, 6);
  expect(batch.length).toBe(6);
  for (const h of batch) {
    expect(h.closeTime - h.openTime).toBeLessThanOrEqual(850);
    expect(h.profit).toBeGreaterThan(0);
    expect(h.profit).toBeLessThan(1);
  }
  const byOpen = [...batch].sort((a, b) => a.openTime - b.openTime);
  for (let i = 1; i < byOpen.length; i++) {
    expect(byOpen[i]!.openTime - byOpen[i - 1]!.openTime).toBeLessThanOrEqual(80);
  }
  expect(new Set(batch.map((h) => h.openTime)).size).toBe(6);
  expect(new Set(batch.map((h) => h.closeTime)).size).toBeGreaterThan(1);
  expect(new Set(batch.map((h) => h.openPrice)).size).toBeGreaterThan(1);
  expect(new Set(batch.map((h) => h.profit)).size).toBeGreaterThan(1);
}

describe("fast simulated trades", () => {
  it("admin bot: 6 rapid trades open apart and close within 850 ms at different profits", () => {
    const base = gold();
    const s0 = startEngine({ ...base, admin: { ...base.admin, symbol: "XAUUSD", trades: 6, lot: 0.01, mode: "once", closeOn: "profit", startMode: "now" }, lastTick: now }, now);
    const { s, overlap } = run(s0, 8000);
    checkRules(s);
    expect(overlap).toBe(true);
  });
  it("remote control: same rules", () => {
    const s0 = { ...applyRemoteConfig(gold(), { botRunning: true, tradesPerWave: 6, symbol: "XAUUSD", lot: 0.01, continuity: "single", outcome: "win" }, now), lastTick: now };
    const { s, overlap } = run(s0, 8000);
    checkRules(s);
    expect(overlap).toBe(true);
  });
});
