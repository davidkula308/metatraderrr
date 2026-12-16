import { describe, expect, it } from "vitest";
import { shownTradePrice } from "@/lib/trading/calc";
import { readSameTradePrice, SAME_TRADE_PRICE_KEY } from "@/lib/interface";
import { scalpMark } from "@/lib/trading/scalp";
import { initialState } from "@/lib/trading/ops";
import type { Position } from "@/lib/trading/types";

const q = { bid: 3633.34, ask: 3633.84 };
const buy = (openPrice: number, markPrice: number, targetProfit = 1, volume = 0.01) => ({ symbol: "XAUUSD", type: "buy" as const, volume, openPrice, markPrice, targetProfit });
const sell = (openPrice: number, markPrice: number, targetProfit = 1, volume = 0.01) => ({ symbol: "XAUUSD", type: "sell" as const, volume, openPrice, markPrice, targetProfit });

describe("price shown beside open trades", () => {
  it("is one live price for every open trade of the pair and direction", () => {
    const all = [buy(3633.84, 3634.44), buy(3633.99, 3635.39), buy(3633.71, 3634.2), sell(3633.34, 3632.34)];
    const shown = shownTradePrice(all[0]!, all, q)!;
    expect(shownTradePrice(all[1]!, all, q)).toBe(shown);
    expect(shownTradePrice(all[2]!, all, q)).toBe(shown);
  });

  it("moves with the market by the same points for all of them", () => {
    const all = [buy(3633.84, 3634.44), buy(3633.99, 3635.39)];
    const before = shownTradePrice(all[0]!, all, q)!;
    const after = shownTradePrice(all[0]!, all, { bid: 3633.37, ask: 3633.87 })!;
    expect(after - before).toBeCloseTo(0.03, 2);
    expect(shownTradePrice(all[1]!, all, { bid: 3633.37, ask: 3633.87 })).toBe(after);
  });

  it("does not jump when only the trades' profit numbers change", () => {
    const a = buy(3633.84, 3634.24);
    const b = buy(3633.84, 3635.44);
    const dipping = buy(3633.84, 3633.5);
    expect(shownTradePrice(a, [a], q)).toBe(shownTradePrice(b, [b], q));
    expect(shownTradePrice(dipping, [dipping], q)).toBe(shownTradePrice(a, [a], q));
  });

  it("sits a small distance past the entries on the profit side", () => {
    const b = buy(3633.84, 3634.44);
    const up = shownTradePrice(b, [b], q)! - 3633.84;
    expect(up).toBeGreaterThanOrEqual(0.3);
    expect(up).toBeLessThanOrEqual(0.6);
    const s = sell(3633.34, 3632.54);
    const down = 3633.34 - shownTradePrice(s, [s], q)!;
    expect(down).toBeGreaterThanOrEqual(0.3);
    expect(down).toBeLessThanOrEqual(0.6);
  });

  it("stays past every entry even after the market moved against the group", () => {
    const all = [buy(3633.84, 3634.44), buy(3634.9, 3635.5)];
    expect(shownTradePrice(all[0]!, all, q)!).toBeGreaterThan(3634.9);
  });

  it("shows the plain market price for a group heading for a loss", () => {
    const b = buy(3633.84, 3633.6, -0.2);
    expect(shownTradePrice(b, [b], q)).toBe(3633.34);
    const s = sell(3633.34, 3633.6, -0.2);
    expect(shownTradePrice(s, [s], q)).toBe(3633.84);
  });

  it("uses the market quote for a trade that is not being marked", () => {
    expect(shownTradePrice({ symbol: "XAUUSD", type: "buy", openPrice: 3633.84 }, [], q)).toBe(3633.34);
    expect(shownTradePrice({ symbol: "XAUUSD", type: "sell", openPrice: 3633.34 }, [], q)).toBe(3633.84);
  });

  it("keeps buys and sells separate by default, and shares one price across both when enabled", () => {
    const all = [buy(3633.84, 3634.44), buy(3633.99, 3635.39), sell(3633.34, 3632.34), sell(3633.12, 3632.1)];
    expect(shownTradePrice(all[0]!, all, q, false)).not.toBe(shownTradePrice(all[2]!, all, q, false));
    const unified = shownTradePrice(all[0]!, all, q, true)!;
    expect(unified).toBe(3633.34);
    expect(shownTradePrice(all[1]!, all, q, true)).toBe(unified);
    expect(shownTradePrice(all[2]!, all, q, true)).toBe(unified);
    expect(shownTradePrice(all[3]!, all, q, true)).toBe(unified);
  });

  it("defaults the same-price device switch to off and reads saved values", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null };
    expect(readSameTradePrice(storage)).toBe(false);
    mem.set(SAME_TRADE_PRICE_KEY, "on");
    expect(readSameTradePrice(storage)).toBe(true);
    mem.set(SAME_TRADE_PRICE_KEY, "off");
    expect(readSameTradePrice(storage)).toBe(false);
  });
});

describe("opening prices", () => {
  it("never change while an open trade is re-marked", () => {
    const base = initialState();
    const pos = (ticket: number, openPrice: number): Position => ({
      ...({} as Position), ticket, symbol: "XAUUSD", type: "buy", volume: 0.01, openPrice, openTime: 1_000,
      swap: 0, commission: 0, sim: true, closeAt: 6_000, targetProfit: 1,
    });
    let s = { ...base, display: { ...base.display, XAUUSD: { ...(base.display["XAUUSD"] ?? { time: 0 }), bid: 3633.34, ask: 3633.84 } }, positions: [pos(1, 3633.84), pos(2, 3633.91), pos(3, 3633.77)] } as typeof base;
    for (let now = 1_000; now < 6_000; now += 70) {
      s = scalpMark(s, now);
      expect(s.positions.map((p) => p.openPrice)).toEqual([3633.84, 3633.91, 3633.77]);
    }
  });
});
