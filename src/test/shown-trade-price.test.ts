import { describe, expect, it } from "vitest";
import { SHOWN_PRICE_DAMP, shownTradePrice } from "@/lib/trading/calc";

const q = { bid: 4200, ask: 4200.2 };

describe("price shown beside open trades", () => {
  it("moves with a trade's profit, but only by points", () => {
    const at = (markPrice: number) => {
      const p = { symbol: "XAUUSD", type: "buy" as const, volume: 0.01, openPrice: 4200, markPrice };
      return shownTradePrice(p, [p], q)!;
    };
    // Profit jumping from +0.40 to +1.60 moves the shown price up by well under 0.24.
    expect(at(4201.6)).toBeGreaterThan(at(4200.4));
    expect(at(4201.6) - at(4200.4)).toBeLessThan(0.24);
    expect(at(4201.6) - at(4200.4)).toBeCloseTo(1.2 * SHOWN_PRICE_DAMP, 6);
    // A dip into loss shows a price below the market, a profit above it.
    expect(at(4199.5)).toBeLessThan(q.bid);
    expect(at(4200.9)).toBeGreaterThan(q.bid);
  });

  it("is one price per pair and direction", () => {
    const a = { symbol: "XAUUSD", type: "buy" as const, volume: 0.01, openPrice: 4200, markPrice: 4200.6 };
    const b = { symbol: "XAUUSD", type: "buy" as const, volume: 0.03, openPrice: 4200.1, markPrice: 4201.4 };
    const sell = { symbol: "XAUUSD", type: "sell" as const, volume: 0.01, openPrice: 4200, markPrice: 4199.2 };
    const all = [a, b, sell];
    const shown = shownTradePrice(a, all, q)!;
    expect(shownTradePrice(b, all, q)).toBe(shown);
    expect(shown).toBeCloseTo(4200 + 1.2 * SHOWN_PRICE_DAMP, 6);
    expect(shownTradePrice(sell, all, q)).toBeCloseTo(4200.2 - 1 * SHOWN_PRICE_DAMP, 6);
  });

  it("uses the market quote for a trade that is not being marked", () => {
    expect(shownTradePrice({ symbol: "XAUUSD", type: "buy" }, [], q)).toBe(4200);
    expect(shownTradePrice({ symbol: "XAUUSD", type: "sell" }, [], q)).toBe(4200.2);
  });
});
