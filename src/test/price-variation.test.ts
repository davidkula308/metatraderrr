import { describe, it, expect } from "vitest";
import { slip } from "@/lib/trading/ops";

describe("per-trade price variation", () => {
  it("six trades in one batch get different prices, within a few points", () => {
    const prices = Array.from({ length: 6 }, () => slip(1.1, 5));
    expect(new Set(prices).size).toBeGreaterThan(1);
    for (const p of prices) {
      expect(p).not.toBe(1.1);
      expect(Math.abs(p - 1.1)).toBeLessThanOrEqual(0.00006 + 1e-9);
    }
  });
});
