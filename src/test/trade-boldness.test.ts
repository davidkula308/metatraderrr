import { describe, expect, it } from "vitest";
import { TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_KEY, readTradeBoldness, setTradeBoldness, tradeWeights } from "@/lib/interface";

describe("Trade tab boldness setting", () => {
  it("keeps the existing 40% default weights", () => {
    expect(TRADE_BOLDNESS_DEFAULT).toBe(40);
    expect(readTradeBoldness({ getItem: () => null })).toBe(40);
    expect(tradeWeights(40)).toEqual({ heavy: 500, light: 300 });
  });
  it("changes weights for every single percentage point", () => {
    expect(tradeWeights(0)).toEqual({ heavy: 300, light: 100 });
    expect(tradeWeights(39)).toEqual({ heavy: 495, light: 295 });
    expect(tradeWeights(60)).toEqual({ heavy: 600, light: 400 });
    expect(tradeWeights(61)).toEqual({ heavy: 605, light: 405 });
    expect(tradeWeights(100)).toEqual({ heavy: 800, light: 600 });
    expect(tradeWeights(101)).toEqual(tradeWeights(100));
    expect(tradeWeights(-1)).toEqual(tradeWeights(0));
  });
  it("preserves the old device setting when upgrading to percentage precision", () => {
    localStorage.clear();
    localStorage.setItem("mt5sim:trade-boldness:v1", "7");
    expect(readTradeBoldness(localStorage)).toBe(70);
    setTradeBoldness(71);
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("71");
    expect(readTradeBoldness(localStorage)).toBe(71);
    expect(tradeWeights(71)).toEqual({ heavy: 655, light: 455 });
    expect(readTradeBoldness({ getItem: () => "abc" })).toBe(40);
    localStorage.clear();
    setTradeBoldness(40);
  });
});
