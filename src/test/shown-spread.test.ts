import { describe, expect, it } from "vitest";
import { shownAsk } from "@/lib/market/symbols";
import { closePrice, openPrice, positionProfit } from "@/lib/trading/calc";
import { computeDisplay, initialState } from "@/lib/trading/ops";
import { accountRef } from "@/components/mt5/screens/Menu";

describe("spread", () => {
  it("shows the same ask a Buy fills at", () => {
    const q = { symbol: "AUDCAD", bid: 0.94797, ask: 0.94813 };
    expect(shownAsk(q)).toBe(q.ask);
  });

  it("gold quotes at least 0.40 between bid and ask", () => {
    const s = initialState(1_700_000_000_000);
    const q = computeDisplay({ ...s, real: { XAUUSD: { bid: 2650, prevClose: 2650, high: 2650, low: 2650, time: 0 } as never } })["XAUUSD"]!;
    expect(q.ask - q.bid).toBeGreaterThanOrEqual(0.4);
  });

  it("a new trade opens on its own side and starts down by exactly the spread", () => {
    const q = { bid: 2650, ask: 2650.5 };
    const prices = { XAUUSD: q };
    const buy = { symbol: "XAUUSD", type: "buy" as const, volume: 0.01, openPrice: openPrice("buy", q) };
    const sell = { symbol: "XAUUSD", type: "sell" as const, volume: 0.01, openPrice: openPrice("sell", q) };
    expect(buy.openPrice).toBe(2650.5);
    expect(sell.openPrice).toBe(2650);
    expect(positionProfit(buy, closePrice("buy", q), prices)).toBeCloseTo(-0.5, 6);
    expect(positionProfit(sell, closePrice("sell", q), prices)).toBeCloseTo(-0.5, 6);
    // Buy is valued at bid, sell at ask: bid 2652.00 gives +1.50 per ounce on the buy.
    expect(positionProfit(buy, 2652, prices)).toBeCloseTo(1.5, 6);
    expect(positionProfit(sell, 2648, prices)).toBeCloseTo(2, 6);
  });
});

describe("account reference", () => {
  it("is a stable 8-digit number for a login", () => {
    expect(accountRef("134683126")).toMatch(/^\d{8}$/);
    expect(accountRef("134683126")).toBe(accountRef(134683126));
    expect(accountRef("134683126")).not.toBe(accountRef("134683127"));
  });
});
