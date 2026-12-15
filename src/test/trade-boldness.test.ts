import { describe, expect, it } from "vitest";
import {
  TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_KEY, TRADE_TEXT_SIZE_KEY, readTradeBoldness, readTradeTextSize,
  setTradeBoldness, setTradeTextSize, tradeTextScale, tradeWeights,
} from "@/lib/interface";

describe("Trade tab boldness setting", () => {
  it("defaults to the December 15 reference weights", () => {
    expect(TRADE_BOLDNESS_DEFAULT).toBe(50);
    expect(readTradeBoldness({ getItem: () => null })).toBe(50);
    expect(tradeWeights(50)).toEqual({ heavy: 700, summary: 600, light: 400 });
  });
  it("makes the Balance/Equity/Margin rows lighter and bolder across the whole range", () => {
    expect(tradeWeights(0)).toEqual({ heavy: 300, summary: 200, light: 100 });
    expect(tradeWeights(100)).toEqual({ heavy: 900, summary: 900, light: 700 });
    for (let percent = 1; percent <= 100; percent++) {
      expect(tradeWeights(percent).summary).toBeGreaterThan(tradeWeights(percent - 1).summary);
    }
    expect(tradeWeights(101)).toEqual(tradeWeights(100));
    expect(tradeWeights(-1)).toEqual(tradeWeights(0));
  });
  it("saves and reads back a percentage, ignoring unreadable values", () => {
    localStorage.clear();
    setTradeBoldness(71);
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("71");
    expect(readTradeBoldness(localStorage)).toBe(71);
    expect(readTradeBoldness({ getItem: () => "abc" })).toBe(50);
    localStorage.clear();
    setTradeBoldness(50);
  });
});

describe("Trade tab font size setting", () => {
  it("defaults to the original size and stays within 50–200%", () => {
    expect(readTradeTextSize({ getItem: () => null })).toBe(100);
    expect(tradeTextScale(100)).toBe("1");
    expect(tradeTextScale(125)).toBe("1.25");
    expect(tradeTextScale(10)).toBe("0.5");
    expect(tradeTextScale(900)).toBe("2");
  });
  it("saves the size on this phone and applies it to the page", () => {
    localStorage.clear();
    setTradeTextSize(118);
    expect(localStorage.getItem(TRADE_TEXT_SIZE_KEY)).toBe("118");
    expect(document.documentElement.style.getPropertyValue("--trade-text-scale")).toBe("1.18");
    setTradeTextSize(100);
  });
});
