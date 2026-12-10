import { describe, expect, it } from "vitest";
import { TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_KEY, readTradeBoldness, setTradeBoldness, tradeWeights } from "@/lib/interface";

describe("Trade tab boldness setting", () => {
  it("defaults lighter than the earlier fixed 600/400 weights", () => {
    expect(readTradeBoldness({ getItem: () => null })).toBe(TRADE_BOLDNESS_DEFAULT);
    expect(tradeWeights(TRADE_BOLDNESS_DEFAULT)).toEqual({ heavy: 500, light: 300 });
  });
  it("gets bolder with each step and stays within the fonts' range", () => {
    expect(tradeWeights(0)).toEqual({ heavy: 300, light: 300 });
    expect(tradeWeights(6)).toEqual({ heavy: 600, light: 400 });
    expect(tradeWeights(10)).toEqual({ heavy: 800, light: 600 });
    expect(tradeWeights(99)).toEqual(tradeWeights(10));
    expect(tradeWeights(-5)).toEqual(tradeWeights(0));
  });
  it("saves on this device, applies to the page and ignores bad stored values", () => {
    localStorage.clear();
    setTradeBoldness(7);
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("7");
    expect(readTradeBoldness(localStorage)).toBe(7);
    expect(document.documentElement.style.getPropertyValue("--trade-weight-heavy")).toBe("650");
    expect(document.documentElement.style.getPropertyValue("--trade-weight-light")).toBe("450");
    expect(readTradeBoldness({ getItem: () => "abc" })).toBe(TRADE_BOLDNESS_DEFAULT);
    setTradeBoldness(TRADE_BOLDNESS_DEFAULT);
  });
});
