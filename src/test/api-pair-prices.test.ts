import { describe, expect, it } from "vitest";
import { withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";

describe("API pair prices", () => {
  it("keeps gold at the API price across refreshes, without generated movement or old offsets", () => {
    const source = [{ symbol: "XAUUSD", price: 3785.03, prevClose: 3800, high: 3843.08, low: 3754.225 }];
    let s = { ...initialState(0), offsets: { XAUUSD: 25 } };
    for (const time of [1000, 1070, 1500, 9000]) {
      s = withRealQuotes(s, source, time);
      expect(s.display["XAUUSD"]?.bid).toBe(3785.03);
      expect(s.display["XAUUSD"]?.ask).toBe(3785.53);
      expect(s.offsets["XAUUSD"]).toBe(0);
    }
  });
  it("updates forex from the next API tick and does not change opened entries", () => {
    const base = initialState(0);
    const first = withRealQuotes(base, [{ symbol: "EURUSD", price: 1.08704, prevClose: 1.09, high: 1.1, low: 1.08 }], 1000);
    expect(first.display["EURUSD"]?.bid).toBe(1.08704);
    const next = withRealQuotes(first, [{ symbol: "EURUSD", price: 1.08707, prevClose: 1.09, high: 1.1, low: 1.08 }], 2000);
    expect(next.display["EURUSD"]?.bid).toBe(1.08707);
    expect(next.positions).toBe(first.positions);
    expect(next.admin).toBe(first.admin);
    expect(next.engine).toBe(first.engine);
  });
  it("preserves real bid and ask from a two-sided provider", () => {
    const s = withRealQuotes(initialState(0), [{ symbol: "XAUUSD", price: 3785.03, ask: 3785.61, prevClose: 3800, high: 3843, low: 3754 }], 1000);
    expect(s.display["XAUUSD"]?.bid).toBe(3785.03);
    expect(s.display["XAUUSD"]?.ask).toBe(3785.61);
  });
});
