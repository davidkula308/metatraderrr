import { describe, expect, it } from "vitest";
import { withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";

describe("live price ticks", () => {
  const source = [{ symbol: "XAUUSD", price: 3785.03, prevClose: 3800, high: 3843, low: 3754 }];
  it("waits for a new API price instead of inventing ticks between refreshes", () => {
    let s = initialState(0);
    for (let time = 1000; time < 10000; time += 500) {
      s = withRealQuotes(s, source, time);
      expect(s.display["XAUUSD"]?.bid).toBe(3785.03);
    }
  });
  it("applies the identical provider price on different phones at different refresh times", () => {
    const first = withRealQuotes(initialState(0), source, 123456);
    const second = withRealQuotes(initialState(0), source, 123999);
    expect(first.display["XAUUSD"]?.bid).toBe(3785.03);
    expect(second.display["XAUUSD"]?.bid).toBe(3785.03);
  });
});
