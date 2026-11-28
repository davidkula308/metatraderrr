import { describe, expect, it } from "vitest";
import { microMove } from "@/lib/trading/commands";

describe("live price ticks", () => {
  it("moves between feed refreshes and stays within the pair's volatility", () => {
    const vals = Array.from({ length: 20 }, (_, i) => microMove("XAUUSD", 1_000_000 + i * 500, 40, 3600, 2));
    expect(new Set(vals.map((v) => v.toFixed(2))).size).toBeGreaterThan(10);
    for (const v of vals) expect(Math.abs(v)).toBeLessThanOrEqual(40 * 0.004);
  });
  it("is identical for every app at the same moment", () => {
    expect(microMove("BTCUSD", 123456, 2000, 90000, 2)).toBe(microMove("BTCUSD", 123456, 2000, 90000, 2));
  });
});
