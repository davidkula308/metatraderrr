import { describe, expect, it } from "vitest";
import { advanceTo, applyCommand, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { autoGap } from "@/lib/trading/scalp";
import type { AdminConfig } from "@/lib/trading/types";

const now = Date.UTC(2026, 10, 30);
const gold = (patch: Partial<AdminConfig>) => {
  const s = withRealQuotes(initialState(now), [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);
  return { ...s, admin: { ...s.admin, mode: "auto" as const, ...patch } };
};

describe("batch opening mode and cooldown", () => {
  it("opens a whole batch at once at one price and waits for it to close before the next", () => {
    let s = applyCommand(gold({ openStyle: "batch", batchSize: 6, lossSeconds: 1, profitSeconds: 2 }), { t: "start" }, now).state;
    s = advanceTo(s, now + 50, () => 0.5);
    expect(s.positions).toHaveLength(6);
    for (const side of ["buy", "sell"]) expect(new Set(s.positions.filter((p) => p.type === side).map((p) => p.openPrice)).size).toBeLessThanOrEqual(1);
    s = advanceTo(s, now + 2500, () => 0.5);
    expect(s.positions).toHaveLength(6);
    expect(s.history).toHaveLength(0);
    s = advanceTo(s, now + 3100, () => 0.5);
    expect(s.history).toHaveLength(6);
  });
  it("trades stay in loss for the set seconds, then in profit until they close", () => {
    let s = applyCommand(gold({ openStyle: "batch", batchSize: 1, lossSeconds: 1, profitSeconds: 2, direction: "buy" }), { t: "start" }, now).state;
    s = advanceTo(s, now + 700, () => 0.5);
    const p = s.positions[0];
    expect(p && p.closeAt! - p.openTime).toBe(3000);
    expect((p?.markPrice ?? 0) < (p?.openPrice ?? 0)).toBe(true);
    s = advanceTo(s, now + 2700, () => 0.5);
    expect((s.positions[0]?.markPrice ?? 0) > (s.positions[0]?.openPrice ?? 0)).toBe(true);
  });
  it("adds the cooldown after every N trades", () => {
    const cfg = { openStyle: "rolling", cooldownAfter: 7, cooldownSeconds: 7 } as AdminConfig;
    expect(autoGap(cfg, 7, 0, () => 0)).toBe(7500);
    expect(autoGap(cfg, 6, 0, () => 0)).toBe(500);
    // With no cooldown saved, each group is followed by a short automatic pause.
    expect(autoGap({ ...cfg, cooldownAfter: 0 }, 7, 0, () => 0)).toBe(1000);
    expect(autoGap({ ...cfg, cooldownAfter: 0 }, 7, 0, () => 1)).toBe(2000);
    expect(autoGap({ ...cfg, cooldownAfter: 0 }, 6, 1, () => 0)).toBe(100);
  });
});
