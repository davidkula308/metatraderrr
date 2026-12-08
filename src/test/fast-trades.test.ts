import { describe, expect, it } from "vitest";
import { advanceTo, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { startEngine } from "@/lib/trading/engine";
import type { TerminalState } from "@/lib/trading/types";
import { BASE_MARK_MS, scalpOpen, scalpStep, scalpTarget } from "@/lib/trading/scalp";
import { accountTargetReached } from "@/lib/trading/engine";
import { positionProfit, summarize } from "@/lib/trading/calc";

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
  const batch = s.history.slice(0, 8);
  expect(batch.length).toBe(8);
  for (const h of batch) {
    expect(h.closeTime - h.openTime).toBeGreaterThanOrEqual(4000);
    expect(h.closeTime - h.openTime).toBeLessThanOrEqual(5400);
    if (h.profit > 0) {
      expect(h.profit).toBeGreaterThanOrEqual(0.6);
      expect(h.profit).toBeLessThanOrEqual(1.6);
    } else expect(h.profit).toBeGreaterThanOrEqual(-0.4);
  }
  expect(batch.filter(h => h.profit > 0)).toHaveLength(6);
  expect(batch.filter(h => h.profit < 0)).toHaveLength(2);
  const byOpen = [...batch].sort((a, b) => a.openTime - b.openTime);
  for (let i = 1; i < byOpen.length; i++) {
    const current = byOpen[i];
    const previous = byOpen[i - 1];
    if (!current || !previous) throw new Error("Missing trade");
    const gap = current.openTime - previous.openTime;
    if (i % 2 === 1) expect(gap).toBe(100);
    else {
      expect(gap).toBeGreaterThanOrEqual(1000);
      expect(gap).toBeLessThanOrEqual(1800);
    }
  }
  expect(new Set(batch.map((h) => h.openTime)).size).toBe(8);
  expect(new Set(batch.map((h) => h.closeTime)).size).toBeGreaterThan(1);
  expect(new Set(batch.map((h) => h.openPrice)).size).toBeGreaterThan(1);
  expect(new Set(batch.map((h) => h.profit)).size).toBeGreaterThan(1);
}

describe("fast simulated trades", () => {
  it("admin bot: eight staggered trades close with three wins then one loss", () => {
    const base = gold();
    const s0 = startEngine({ ...base, admin: { ...base.admin, symbol: "XAUUSD", trades: 8, lot: 0.01, mode: "once", closeOn: "profit", startMode: "now" }, lastTick: now }, now);
    const { s, overlap } = run(s0, 30000);
    checkRules(s);
    expect(overlap).toBe(true);
  });
  it("remote control: explicit winlose retains the mixed rules", () => {
    const s0 = { ...applyRemoteConfig(gold(), { botRunning: true, tradesPerWave: 8, symbol: "XAUUSD", lot: 0.01, continuity: "single", outcome: "winlose" }, now), lastTick: now };
    const { s, overlap } = run(s0, 30000);
    checkRules(s);
    expect(overlap).toBe(true);
  });
  it.each([[0.01, 0.6, 1.6], [0.05, 3, 8], [1, 60, 160], [1.25, 75, 200]])(
    "lot %s scales the uncapped profit range to %s–%s USD", (lot, low, high) => {
      expect(scalpTarget(lot, () => 0)).toBe(low);
      expect(scalpTarget(lot, () => 1)).toBe(high);
      const base = gold();
      const opened = scalpOpen(base, "XAUUSD", "buy", lot, now, () => 0.5);
      const closed = scalpStep(opened.state, now + 20000, () => 0.5).state;
      const trade = closed.history[0];
      if (!trade) throw new Error("Trade did not settle");
      expect(trade.profit).toBeGreaterThanOrEqual(low);
      expect(trade.profit).toBeLessThanOrEqual(high);
      expect(closed.account.balance).toBeCloseTo(base.account.balance + trade.profit, 2);
      expect(trade.profit).toBeCloseTo((trade.closePrice - trade.openPrice) * lot * 100, 2);
      expect(opened.state.deals.find((d) => d.entry === "in")?.price).toBe(trade.openPrice);
    },
  );
  it("winning trades open in profit and finish their last stretch in profit", () => {
    const opened = scalpOpen(gold(), "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    const first = opened.positions[0];
    if (!first) throw new Error("Missing position");
    const life = (first.closeAt ?? now) - first.openTime;
    // The value on screen can be one mark step old, so the profit-only stretch is checked after that step.
    for (let age = Math.ceil(life * 0.86) + BASE_MARK_MS; age < life; age += 35) {
      const state = scalpStep(opened, now + age, () => 0.5).state;
      const p = state.positions[0];
      if (!p) throw new Error("Closed too soon");
      expect(positionProfit(p, p.openPrice, state.display)).toBeGreaterThan(0);
    }
  });
  it("optional target is accumulated across the account, not assigned to each trade", () => {
    const base = gold();
    const config = { ...base.admin, useTarget: true, targetValue: 10 };
    const s = startEngine({ ...base, admin: config }, now);
    expect(accountTargetReached({ ...s, engine: { ...s.engine, totalProfit: 9 } })).toBe(false);
    expect(accountTargetReached({ ...s, engine: { ...s.engine, totalProfit: 10 } })).toBe(true);
    expect(accountTargetReached({ ...s, engine: { ...s.engine, totalProfit: 100, config: { ...config, useTarget: false } } })).toBe(false);
    const opened = scalpOpen(s, "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    expect(opened.positions[0]?.targetProfit).toBe(1.1);
  });
  it("percentage account target uses starting equity and includes floating profit", () => {
    const base = gold();
    const s = startEngine({ ...base, admin: { ...base.admin, useTarget: true, targetType: "percent", targetValue: 1 } }, now);
    const opened = scalpOpen(s, "XAUUSD", "buy", 0.01, now, () => 0.5).state;
    const marked = scalpStep(opened, now + 3000, () => 0.5).state;
    expect(accountTargetReached({ ...marked, account: { ...marked.account, balance: 2000 }, engine: { ...marked.engine, totalProfit: 10 } })).toBe(true);
    expect(accountTargetReached({ ...marked, engine: { ...marked.engine, totalProfit: 8 } })).toBe(false);
  });
  it("reproduces the reference equity, free margin and margin level relationships", () => {
    const prices = { XAUUSD: { bid: 3618.69, ask: 3618.70 } };
    const positions = [{ symbol: "XAUUSD", type: "sell" as const, volume: 0.1, openPrice: 3618.69, markPrice: 3618.70, swap: 0, commission: 0 },
      { symbol: "XAUUSD", type: "sell" as const, volume: 0.1, openPrice: 3618.58, markPrice: 3618.58, swap: 0, commission: 0 }];
    const sum = summarize(7555.33, positions, prices, 500);
    expect(sum.profit).toBeCloseTo(-0.1, 2);
    expect(sum.equity).toBeCloseTo(7555.23, 2);
    expect(sum.margin).toBeCloseTo(144.75, 2);
    expect(sum.freeMargin).toBeCloseTo(7410.48, 2);
    expect(sum.marginLevel).toBeCloseTo(sum.equity / sum.margin * 100, 8);
  });
  it("rejects a lot size the account cannot afford", () => {
    const base = gold();
    const res = scalpOpen({ ...base, account: { ...base.account, balance: 1 } }, "XAUUSD", "buy", 1.25, now);
    expect(res.ticket).toBeNull();
    expect(res.state.positions).toHaveLength(0);
    expect(res.state.account.balance).toBe(1);
  });
});
