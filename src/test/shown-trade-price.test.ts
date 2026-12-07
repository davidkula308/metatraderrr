import { describe, expect, it } from "vitest";
import { positionProfit, shownTradePrice } from "@/lib/trading/calc";

const q = { bid: 4200, ask: 4200.2 };

describe("price shown beside open trades", () => {
  it("matches a single trade's profit exactly", () => {
    const p = { symbol: "XAUUSD", type: "buy" as const, volume: 0.01, openPrice: 4200, markPrice: 4200.9 };
    const shown = shownTradePrice(p, [p], q)!;
    expect(shown).toBeCloseTo(4200.9, 6);
    expect((shown - p.openPrice) * 0.01 * 100).toBeCloseTo(positionProfit(p, 0, { XAUUSD: q }), 6);
  });

  it("is one price per pair and direction that tracks the group's total profit", () => {
    const a = { symbol: "XAUUSD", type: "buy" as const, volume: 0.01, openPrice: 4200, markPrice: 4200.6 };
    const b = { symbol: "XAUUSD", type: "buy" as const, volume: 0.03, openPrice: 4200.1, markPrice: 4201.4 };
    const sell = { symbol: "XAUUSD", type: "sell" as const, volume: 0.01, openPrice: 4200, markPrice: 4199.2 };
    const all = [a, b, sell];
    const shown = shownTradePrice(a, all, q)!;
    expect(shownTradePrice(b, all, q)).toBe(shown);
    expect(shownTradePrice(sell, all, q)).toBeCloseTo(4199.2, 6);
    const total = positionProfit(a, 0, { XAUUSD: q }) + positionProfit(b, 0, { XAUUSD: q });
    const fromShown = ((shown - a.openPrice) * a.volume + (shown - b.openPrice) * b.volume) * 100;
    expect(fromShown).toBeCloseTo(total, 6);
  });

  it("uses the market quote for a trade that is not being marked", () => {
    expect(shownTradePrice({ symbol: "XAUUSD", type: "buy" }, [], q)).toBe(4200);
    expect(shownTradePrice({ symbol: "XAUUSD", type: "sell" }, [], q)).toBe(4200.2);
  });
});
