import { describe, expect, it } from "vitest";
import { advanceTo, applyCommand, fromShared, toShared, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { scalpOpen, scalpStep, openGap } from "@/lib/trading/scalp";
import { positionProfit } from "@/lib/trading/calc";

const now = Date.UTC(2026, 10, 29);
const gold = () => withRealQuotes(initialState(now), [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);

describe("overlapping four-second simulations", () => {
  it("opens two, then another pair before the first pair closes", () => {
    const s = applyCommand(gold(), { t: "start" }, now).state;
    const two = advanceTo(s, now + 100, () => 0.5);
    expect(two.positions).toHaveLength(2);
    const four = advanceTo(two, now + 1600, () => 0.5);
    expect(four.positions).toHaveLength(4);
    expect(four.history).toHaveLength(0);
  });
  it("continuous execution ignores fixed wave counts and keeps opening during settlements", () => {
    const base = gold();
    let s = applyCommand({ ...base, admin: { ...base.admin, trades: 1 } }, { t: "start" }, now).state;
    let openingDuringSettlement = false;
    for (let t = 50; t <= 18000; t += 50) {
      s = advanceTo(s, now + t, () => 0.5);
      if (s.history.length > 0 && s.positions.some(p => p.openTime > now + 4000)) openingDuringSettlement = true;
    }
    expect(s.history.length).toBeGreaterThan(6);
    expect(openingDuringSettlement).toBe(true);
    expect(s.engine.status).toBe("running");
    expect(s.positions.length).toBeGreaterThan(0);
  });
  it("holds each default trade approximately four seconds", () => {
    for (const random of [0, 0.5, 1]) {
      const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => random).state;
      const p = opened.positions[0];
      if (!p?.closeAt) throw new Error("No deadline");
      expect(p.closeAt - p.openTime).toBeGreaterThanOrEqual(3400);
      expect(p.closeAt - p.openTime).toBeLessThanOrEqual(4600);
      expect(scalpStep(opened, p.closeAt - 1).state.positions).toHaveLength(1);
      expect(scalpStep(opened, p.closeAt).state.history).toHaveLength(1);
    }
  });
  it("winning trades flip from early loss to profit before closing", () => {
    const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    for (const age of [100, 500]) {
      const marked = scalpStep(opened, now + age, () => 0.5).state;
      const p = marked.positions[0];
      if (!p) throw new Error("Closed too early");
      const profit = positionProfit(p, p.markPrice ?? p.openPrice, marked.display);
      if (age === 100) expect(profit).toBeLessThan(0);
      else expect(profit).toBeGreaterThan(0);
    }
  });
  it.each(["admin", "remote"])("%s settles five wins and one small loss per six entries", source => {
    const base = gold();
    const start = source === "admin"
      ? applyCommand({ ...base, admin: { ...base.admin, mode: "once", trades: 12 } }, { t: "start" }, now).state
      : applyRemoteConfig(base, { botRunning: true, continuity: "single", tradesPerWave: 12 }, now);
    const closed = advanceTo(start, now + 30000, () => 0.5);
    expect(closed.history).toHaveLength(12);
    expect(closed.history.filter(p => p.profit > 0)).toHaveLength(10);
    expect(closed.history.filter(p => p.profit < 0)).toHaveLength(2);
    for (const loss of closed.history.filter(p => p.profit < 0)) expect(loss.profit).toBeGreaterThanOrEqual(-0.4);
    expect(new Set(closed.history.map(p => p.closeTime)).size).toBeGreaterThan(6);
  });
  it("varies paired-opening intervals", () => {
    expect(openGap(() => 0, 2)).toBe(1000);
    expect(openGap(() => 1, 2)).toBe(1800);
    expect(openGap(() => 0.5, 1)).toBe(100);
  });
  it("pausing stops new entries and drains existing positions individually", () => {
    const s = advanceTo(applyCommand(gold(), { t: "start" }, now).state, now + 1600, () => 0.5);
    const count = s.engine.entriesOpened;
    const paused = applyCommand(s, { t: "pause" }, now + 1600).state;
    const drained = advanceTo(paused, now + 10000, () => 0.5);
    expect(drained.engine.entriesOpened).toBe(count);
    expect(drained.positions).toHaveLength(0);
    expect(drained.history).toHaveLength(4);
  });
  it("migrates old default timing without replacing explicit remote timing", () => {
    const shared = toShared(gold());
    const legacy = { ...shared, admin: { ...shared.admin, executionRevision: 1, holdSeconds: 20, openingIntervalSeconds: 3 } };
    expect(fromShared(legacy, now).admin.holdSeconds).toBe(4);
    expect(fromShared(legacy, now).admin.openingIntervalSeconds).toBe(1.5);
    const explicit = { ...legacy, remote: { config: { holdSec: 20, groupIntervalSec: 3 }, active: false, receivedAt: now, lastNonce: 0, tradeSequence: 0, forceLoss: false } };
    expect(fromShared(explicit, now).admin.holdSeconds).toBe(20);
    expect(fromShared(explicit, now).admin.openingIntervalSeconds).toBe(3);
  });
});