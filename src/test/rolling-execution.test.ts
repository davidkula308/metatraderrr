import { describe, expect, it } from "vitest";
import { advanceTo, applyCommand, fromShared, toShared, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { scalpOpen, scalpStep, openGap, rollingGap, rollingGroupSize, rollingLife } from "@/lib/trading/scalp";
import { positionProfit } from "@/lib/trading/calc";

const now = Date.UTC(2026, 10, 29);
const gold = () => withRealQuotes(initialState(now), [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);

describe("continuous overlapping simulations", () => {
  it("opens two, then another pair before the first pair closes", () => {
    const s = applyCommand(gold(), { t: "start" }, now).state;
    const two = advanceTo(s, now + 100, () => 0.5);
    expect(two.positions).toHaveLength(2);
    const four = advanceTo(two, now + 1750, () => 0.5);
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
  it("continuous holds stay within 2.2–3 seconds and group intervals within 0.5–2 seconds", () => {
    for (const random of [0, 0.5, 1]) {
      const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => random).state;
      const p = opened.positions[0];
      if (!p?.closeAt) throw new Error("No deadline");
      expect(p.closeAt - p.openTime).toBeGreaterThanOrEqual(2200);
      expect(p.closeAt - p.openTime).toBeLessThanOrEqual(3000);
      expect(rollingGap(() => random)).toBeGreaterThanOrEqual(500);
      expect(rollingGap(() => random)).toBeLessThanOrEqual(2000);
      expect(scalpStep(opened, p.closeAt - 1).state.positions).toHaveLength(1);
      expect(scalpStep(opened, p.closeAt).state.history).toHaveLength(1);
    }
  });
  it('opens 2 then 3 while earlier trades remain open, independent of tradesPerWave and old HFT timing', () => {
    const base = gold();
    const start = applyRemoteConfig(base, { botRunning: true, continuity: 'continuous', tradesPerWave: 1, holdSec: 20, groupIntervalSec: 3 }, now);
    const overlap = advanceTo(start, now + 2150, () => 0.5);
    expect(overlap.positions.length).toBeGreaterThanOrEqual(4);
    expect(overlap.positions.every(p => (p.closeAt ?? 0) - p.openTime <= 3000)).toBe(true);
    expect(rollingGroupSize(() => 0)).toBe(2);
    expect(rollingGroupSize(() => 1)).toBe(3);
    expect(rollingLife(() => 0)).toBeGreaterThan(rollingGap(() => 1) + 200);
  });
  it("winning trades dip into loss and come back, yet still close at their profit", () => {
    const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    const first = opened.positions[0];
    if (!first) throw new Error("Missing position");
    const life = (first.closeAt ?? now) - first.openTime;
    let red = 0, green = 0, back = 0, last = 1;
    for (let age = 0; age < life; age += 70) {
      const marked = scalpStep(opened, now + age, () => 0.5).state;
      const p = marked.positions[0];
      if (!p) throw new Error("Closed too early");
      const profit = positionProfit(p, p.markPrice ?? p.openPrice, marked.display);
      if (profit < 0) { red++; expect(Math.abs(profit)).toBeLessThan(first.targetProfit ?? 0); } else green++;
      if (last < 0 && profit > 0) back++;
      last = profit;
    }
    expect(red).toBeGreaterThan(0);
    expect(green).toBeGreaterThan(red);
    expect(back).toBeGreaterThan(0);
    const closed = scalpStep(opened, now + life + 1, () => 0.5).state;
    expect(closed.history[0]?.profit).toBeGreaterThan(0);
  });
  it.each(["admin", "remote"])("%s settles three wins then one small loss per four entries", source => {
    const base = gold();
    const start = source === "admin"
      ? applyCommand({ ...base, admin: { ...base.admin, mode: "once", trades: 8 } }, { t: "start" }, now).state
      : applyRemoteConfig(base, { botRunning: true, continuity: "single", tradesPerWave: 8, outcome: "winlose" }, now);
    const closed = advanceTo(start, now + 30000, () => 0.5);
    expect(closed.history).toHaveLength(8);
    const byOpen = [...closed.history].sort((a, b) => a.openTime - b.openTime);
    expect(byOpen.map(p => p.profit > 0)).toEqual([true, true, true, false, true, true, true, false]);
    expect(closed.history.filter(p => p.profit > 0)).toHaveLength(6);
    expect(closed.history.filter(p => p.profit < 0)).toHaveLength(2);
    for (const loss of closed.history.filter(p => p.profit < 0)) expect(loss.profit).toBeGreaterThanOrEqual(-0.4);
    expect(new Set(closed.history.map(p => p.closeTime)).size).toBeGreaterThan(6);
  });
  it("manual early closes and stops preserve designated winning outcomes", () => {
    const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => 0.5);
    if (opened.ticket === null) throw new Error("Trade did not open");
    const early = applyCommand(opened.state, { t: "close", tickets: [opened.ticket] }, now + 100).state;
    expect(early.history[0]?.profit).toBeGreaterThan(0);
    const running = advanceTo(applyCommand(gold(), { t: "start" }, now).state, now + 100, () => 0.5);
    expect(running.positions).toHaveLength(2);
    const stopped = applyCommand(running, { t: "stop" }, now + 100).state;
    expect(stopped.history).toHaveLength(2);
    expect(stopped.history.every(p => p.profit > 0)).toBe(true);
  });
  it("varies paired-opening intervals", () => {
    expect(openGap(() => 0, 2)).toBe(1000);
    expect(openGap(() => 1, 2)).toBe(1800);
    expect(openGap(() => 0.5, 1)).toBe(100);
  });
  it("pausing stops new entries and drains existing positions individually", () => {
    const s = advanceTo(applyCommand(gold(), { t: "start" }, now).state, now + 1750, () => 0.5);
    const count = s.engine.entriesOpened;
    const paused = applyCommand(s, { t: "pause" }, now + 1750).state;
    const drained = advanceTo(paused, now + 10000, () => 0.5);
    expect(drained.engine.entriesOpened).toBe(count);
    expect(drained.positions).toHaveLength(0);
    expect(drained.history).toHaveLength(4);
  });
  it('HFT Stop stops replenishment and lets already opened trades settle individually', () => {
    const start = applyRemoteConfig(gold(), { botRunning: true, continuity: 'continuous' }, now);
    const stopped = applyRemoteConfig(advanceTo(start, now + 300), { botRunning: false }, now + 300);
    const drained = advanceTo(stopped, now + 5000);
    expect(drained.positions).toHaveLength(0);
    expect(drained.history).toHaveLength(2);
    expect(new Set(drained.history.map(p => p.closeTime)).size).toBe(2);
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
describe("fast profit movement", () => {
  it("a winning trade jumps between distinct profit values on every mark", async () => {
    const { scalpMark } = await import("@/lib/trading/scalp");
    const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    const seen = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const p = scalpMark(opened, now + 10 + i * 70).positions[0];
      if (!p) throw new Error("Missing position");
      const profit = positionProfit(p, p.markPrice ?? p.openPrice, opened.display);
      seen.add(Math.round(profit * 100));
    }
    expect(seen.size).toBeGreaterThan(5);
  });
  it("the saved speed percentage sets how often the profit value changes", async () => {
    const { scalpMark, markInterval } = await import("@/lib/trading/scalp");
    expect(markInterval(undefined)).toBe(70);
    expect(markInterval(100)).toBe(70);
    expect(markInterval(50)).toBe(140);
    expect(markInterval(200)).toBe(35);
    const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    const changes = (speed: number) => {
      const s = { ...opened, admin: { ...opened.admin, markSpeed: speed } };
      const start = Math.ceil(now / 1400) * 1400;
      let last: number | undefined, n = 0;
      for (let t = start; t < start + 1400; t += 5) {
        const mark = scalpMark(s, t).positions[0]?.markPrice;
        if (mark !== last) n++;
        last = mark;
      }
      return n;
    };
    expect(changes(100)).toBeGreaterThan(changes(25) * 2);
    expect(changes(25)).toBeLessThanOrEqual(5);
    // Two readers at the same moment (phone and server) show the same value.
    const s = { ...opened, admin: { ...opened.admin, markSpeed: 40 } };
    expect(scalpMark(s, now + 500).positions[0]?.markPrice).toBe(scalpMark(s, now + 500).positions[0]?.markPrice);
  });
});
