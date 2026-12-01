import { describe, expect, it } from "vitest";
import { appendForming, parseDukascopy } from "@/lib/market/market.server";

describe("real candle history parsing", () => {
  const reply =
    "_cb([[1796107860000,3643.9,3645.3,3642.7,3642.8,0.07],[1796107800000,3644.1,3644.4,3643.1,3643.9,0.06],[1796107740000,3644.9,3646.0,3643.8,3644.1,0]]);";

  it("returns real bars oldest first and drops closed-market filler bars", () => {
    const candles = parseDukascopy(reply, false);
    expect(candles.map((c) => c.time)).toEqual([1796107800, 1796107860]);
    expect(candles.at(-1)).toEqual({ time: 1796107860, open: 3643.9, high: 3645.3, low: 3642.7, close: 3642.8 });
  });

  it("keeps quiet bars for round-the-clock markets", () => {
    expect(parseDukascopy(reply, true)).toHaveLength(3);
  });

  it("returns nothing for a blocked or malformed reply", () => {
    expect(parseDukascopy('{"error": "Too Many Requests"}', false)).toEqual([]);
    expect(parseDukascopy("_cb____error([null]);", false)).toEqual([]);
  });
});

describe("bar still forming", () => {
  it("is rebuilt from finer real bars after the last finished bar", () => {
    const done = [{ time: 3600, open: 10, high: 12, low: 9, close: 11 }];
    const finer = [
      { time: 6900, open: 11, high: 11.5, low: 10.8, close: 11.2 },
      { time: 7200, open: 11.2, high: 13, low: 11.1, close: 12.5 },
      { time: 7500, open: 12.5, high: 12.6, low: 10.5, close: 12 },
    ];
    expect(appendForming(done, finer, "H1")).toEqual([
      done[0],
      { time: 7200, open: 11.2, high: 13, low: 10.5, close: 12 },
    ]);
  });
});
