import { describe, expect, it } from "vitest";
import { DEFAULT_CHART_PREFS, parseChartPrefs } from "@/lib/chart-prefs";

describe("chart view switches", () => {
  it("start as candlesticks with trade orders shown and the other switches off", () => {
    const prefs = parseChartPrefs(null);
    expect(prefs.type).toBe("candles");
    expect(prefs.tradeOrders).toBe(true);
    expect(prefs.volumes).toBe(false);
    expect(prefs.askLine).toBe(false);
  });

  it("keep this device's saved choices and ignore damaged values", () => {
    expect(parseChartPrefs(JSON.stringify({ type: "line", tradeOrders: false, ohlc: true }))).toEqual({
      ...DEFAULT_CHART_PREFS,
      type: "line",
      tradeOrders: false,
      ohlc: true,
    });
    expect(parseChartPrefs(JSON.stringify({ type: "pie", tradeOrders: "no" }))).toEqual(DEFAULT_CHART_PREFS);
    expect(parseChartPrefs("{broken")).toEqual(DEFAULT_CHART_PREFS);
  });
});
