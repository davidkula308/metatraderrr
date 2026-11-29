import { describe, expect, it } from "vitest";
import { applyCommand, advanceTo, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { scalpTarget } from "@/lib/trading/scalp";

const now = Date.UTC(2026, 10, 28, 22);
const gold = () => withRealQuotes(initialState(now), [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);
const launch = () => applyRemoteConfig(gold(), { botRunning: true, symbol: "XAUUSD", lot: 0.01, tradesPerWave: 6, continuity: "single", holdSec: 20, groupIntervalSec: 3 }, now);

describe("HFT execution contract", () => {
  it("the start acknowledgement already contains the first trade", () => {
    expect(launch().positions).toHaveLength(1);
    expect(launch().positions[0]?.openTime).toBe(now);
    expect(applyCommand(gold(), { t: "start" }, now).state.positions).toHaveLength(1);
  });
  it("six trades open in pairs three seconds apart, not all at once", () => {
    const s = launch();
    expect(advanceTo(s, now + 100).positions).toHaveLength(2);
    expect(advanceTo(s, now + 2999).positions).toHaveLength(2);
    expect(advanceTo(s, now + 3100).positions).toHaveLength(4);
    const six = advanceTo(s, now + 6100);
    expect(six.positions).toHaveLength(6);
    expect(six.positions.map(p => p.openTime - now)).toEqual([0, 100, 3000, 3100, 6000, 6100]);
  });
  it("explicit twenty-second holds are retained with six wins then two small losses", () => {
    const s = applyRemoteConfig(gold(), { botRunning: true, symbol: "XAUUSD", lot: 0.01, tradesPerWave: 8, continuity: "single", holdSec: 20, groupIntervalSec: 3, outcome: "winlose" }, now);
    expect(advanceTo(s, now + 19999).history).toHaveLength(0);
    const first = advanceTo(s, now + 20000);
    expect(first.history).toHaveLength(1);
    expect(first.positions).toHaveLength(7);
    const closed = advanceTo(s, now + 33000);
    expect(closed.history).toHaveLength(8);
    const byOpen = [...closed.history].sort((a, b) => a.openTime - b.openTime);
    expect(byOpen.slice(0, 6).every(p => p.profit > 0)).toBe(true);
    expect(byOpen.slice(6).every(p => p.profit < 0)).toBe(true);
    expect(closed.history.filter(p => p.profit > 0)).toHaveLength(6);
    expect(closed.history.filter(p => p.profit < 0)).toHaveLength(2);
    for (const p of closed.history) {
      expect(p.closeTime - p.openTime).toBe(20000);
      if (p.profit > 0) {
        expect(p.profit).toBeGreaterThanOrEqual(0.6);
        expect(p.profit).toBeLessThanOrEqual(1.6);
      } else expect(p.profit).toBeGreaterThanOrEqual(-0.4);
    }
  });
  it("HFT lot, hold time and opening speed override previous MT5 settings", () => {
    const base = gold();
    const s = applyRemoteConfig({ ...base, admin: { ...base.admin, lot: 1, holdSeconds: 60, openingIntervalSeconds: 10 } }, {
      botRunning: true, lot: 0.05, holdSec: 20, groupIntervalSec: 3, tradesPerWave: 6, continuity: "single", outcome: "winlose",
    }, now);
    expect(s.positions[0]?.volume).toBe(0.05);
    expect(s.positions[0]?.closeAt).toBe(now + 20000);
    const finished = advanceTo(s, now + 27000);
    for (const p of finished.history) {
      expect(p.volume).toBe(0.05);
      if (p.profit > 0) {
        expect(p.profit).toBeGreaterThanOrEqual(3);
        expect(p.profit).toBeLessThanOrEqual(8);
      } else expect(p.profit).toBeGreaterThanOrEqual(-2);
    }
  });
  it("an Admin range edit controls later trade profits and scales by lot", () => {
    const base = applyCommand(gold(), { t: "admin", patch: { profitMin: 0.8, profitMax: 1.2 } }, now).state;
    const s = applyCommand(base, { t: "start" }, now).state;
    expect(s.positions[0]?.targetProfit).toBeGreaterThanOrEqual(0.8);
    expect(s.positions[0]?.targetProfit).toBeLessThanOrEqual(1.2);
    expect(scalpTarget(0.05, () => 0, 0.8, 1.2)).toBe(4);
    expect(scalpTarget(0.05, () => 1, 0.8, 1.2)).toBe(6);
  });
  it("a repeated settings version does not swallow the Start command", () => {
    const s = applyRemoteConfig(gold(), { version: 1, lot: 0.05, botRunning: false }, now);
    const started = applyRemoteConfig(s, { version: 1, botRunning: true }, now);
    expect(started.positions).toHaveLength(1);
    expect(started.positions[0]?.volume).toBe(0.05);
  });
  it("unrelated Admin edits do not replace an HFT trade's lot or deadline", () => {
    const s = applyRemoteConfig(gold(), { botRunning: true, lot: 0.05, holdSec: 20, continuity: 'single' }, now);
    const edited = applyCommand(s, { t: "admin", patch: { appName: "Terminal" } }, now + 1).state;
    expect(edited.engine.config.lot).toBe(0.05);
    expect(edited.positions[0]?.closeAt).toBe(now + 20000);
  });
  it("retrying a versioned Start after completion cannot launch a duplicate wave", () => {
    const s = applyRemoteConfig(gold(), { version: 1, botRunning: true, tradesPerWave: 6, continuity: "single" }, now);
    const finished = advanceTo(s, now + 30000);
    expect(finished.history).toHaveLength(6);
    expect(applyRemoteConfig(finished, { version: 1, botRunning: true }, now + 30001).positions).toHaveLength(0);
  });
  it("invalid profit ranges never start execution", () => {
    expect(() => applyRemoteConfig(gold(), { profitMin: 2, profitMax: 1, botRunning: true }, now)).toThrow();
    expect(() => applyCommand(gold(), { t: "admin", patch: { profitMin: 2, profitMax: 1 } }, now)).toThrow();
  });
});