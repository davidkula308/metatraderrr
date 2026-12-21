import { describe, expect, it } from "vitest";
import { autoBreather, autoGap, brokerPollMs, openGap, rollingLife, tradePace } from "@/lib/trading/scalp";
import type { AdminConfig } from "@/lib/trading/types";

describe("speed % slows the trades too", () => {
  it("stretches timing below 100% and never shortens it above", () => {
    expect(tradePace(100)).toBe(1);
    expect(tradePace(undefined)).toBe(1);
    expect(tradePace(50)).toBe(2);
    expect(tradePace(10)).toBe(10);
    expect(tradePace(300)).toBe(1);
  });

  it("paces how often a linked broker is read, without guessing its numbers", () => {
    expect(brokerPollMs(100)).toBe(1000);
    expect(brokerPollMs(undefined)).toBe(1000);
    expect(brokerPollMs(200)).toBe(500);
    expect(brokerPollMs(300)).toBe(400);
    expect(brokerPollMs(10)).toBe(4000);
  });

  it("makes trades stay open longer and open less often at 50%", () => {
    const cfg = { openStyle: "rolling" } as AdminConfig;
    expect(rollingLife(() => 0, tradePace(50))).toBe(2 * rollingLife(() => 0));
    expect(autoGap(cfg, 3, 0, () => 0, tradePace(50))).toBe(2 * autoGap(cfg, 3, 0, () => 0));
    expect(autoBreather(cfg, () => 1, tradePace(50))).toBe(2 * autoBreather(cfg, () => 1));
    expect(openGap(() => 0, 2, 1.5, tradePace(50))).toBeGreaterThan(openGap(() => 0, 2));
  });

  it("keeps saved seconds exactly as saved", () => {
    const cfg = { openStyle: "rolling", cooldownAfter: 7, cooldownSeconds: 7 } as AdminConfig;
    expect(autoGap(cfg, 7, 0, () => 0, tradePace(50)) - autoGap(cfg, 6, 0, () => 0, tradePace(50))).toBe(7000);
    expect(openGap(() => 0, 2, 3, tradePace(10))).toBe(2900);
  });
});
