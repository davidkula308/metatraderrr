import { describe, expect, it } from "vitest";
import { shownTradePrice } from "@/lib/trading/calc";

const q = { bid: 3633.34, ask: 3633.84 };
const buy = (openPrice: number, markPrice: number, volume = 0.01) => ({ symbol: "XAUUSD", type: "buy" as const, volume, openPrice, markPrice });
const sell = (openPrice: number, markPrice: number, volume = 0.01) => ({ symbol: "XAUUSD", type: "sell" as const, volume, openPrice, markPrice });
const one = (p: ReturnType<typeof buy> | ReturnType<typeof sell>) => shownTradePrice(p, [p], q)!;

describe("price shown beside open trades", () => {
  it("a Buy in profit shows a price about 0.40 above its entry, moving only by points", () => {
    const low = one(buy(3633.84, 3634.24));
    const high = one(buy(3633.84, 3635.44));
    for (const shown of [low, high]) {
      expect(shown - 3633.84).toBeGreaterThanOrEqual(0.3);
      expect(shown - 3633.84).toBeLessThanOrEqual(0.5);
    }
    expect(high).toBeGreaterThan(low);
    expect(high - low).toBeLessThan(0.2);
  });

  it("a Sell in profit shows a price about 0.40 below its entry", () => {
    const shown = one(sell(3633.34, 3632.54));
    expect(3633.34 - shown).toBeGreaterThanOrEqual(0.3);
    expect(3633.34 - shown).toBeLessThanOrEqual(0.5);
  });

  it("a trade in loss shows a price on the losing side of its entry", () => {
    expect(one(buy(3633.84, 3633.34))).toBeLessThan(3633.84);
    expect(one(sell(3633.34, 3633.84))).toBeGreaterThan(3633.34);
  });

  it("is one price per pair and direction, beyond every entry of the group", () => {
    const a = buy(3633.84, 3634.44);
    const b = buy(3633.99, 3635.39, 0.03);
    const s = sell(3633.34, 3632.34);
    const all = [a, b, s];
    const shown = shownTradePrice(a, all, q)!;
    expect(shownTradePrice(b, all, q)).toBe(shown);
    expect(shown).toBeGreaterThan(3633.99 + 0.29);
    expect(shownTradePrice(s, all, q)!).toBeLessThan(3633.34 - 0.29);
  });

  it("does not move with the market quote between profit changes", () => {
    const p = buy(3633.84, 3634.44);
    expect(shownTradePrice(p, [p], { bid: 3633.61, ask: 3634.11 })).toBe(one(p));
  });

  it("uses the market quote for a trade that is not being marked", () => {
    expect(shownTradePrice({ symbol: "XAUUSD", type: "buy", openPrice: 3633.84 }, [], q)).toBe(3633.34);
    expect(shownTradePrice({ symbol: "XAUUSD", type: "sell", openPrice: 3633.34 }, [], q)).toBe(3633.84);
  });
});
