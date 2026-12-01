import { describe, expect, it } from "vitest";
import { remoteAccountView } from "@/lib/trading/broker-feed.server";
import { applyCommand, toShared } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig } from "@/lib/trading/remote";
import { remoteConfigSchema } from "@/lib/trading/remote-config";
import { tradeWins } from "@/lib/trading/scalp";
import type { TerminalState } from "@/lib/trading/types";

const view = (s: TerminalState) => {
  const snap = { accountId: "11111111-1111-4111-8111-111111111111", shared: toShared(s), logs: [], full: true, serverTime: 1000, version: 1, result: null };
  return remoteAccountView(snap).config;
};

describe("Admin execution settings reach the controller", () => {
  it("reports an Admin batch-size change in the next reading", () => {
    let s = applyRemoteConfig(initialState(1000), { openStyle: "batch", batchSize: 6, version: 3, updatedAt: 5000, email: "a@b.co", phone: "123" }, 5000);
    s = applyCommand(s, { t: "admin", patch: { batchSize: 9 } }, 6000).state;
    const config = view(s);
    expect(config.batchSize).toBe(9);
    expect(config.openStyle).toBe("batch");
    expect(config.version).toBe(4);
    expect(config).not.toHaveProperty("email");
    expect(config).not.toHaveProperty("phone");
  });
  it("reports Admin settings even when the controller never sent any", () => {
    const s = applyCommand(initialState(1000), { t: "admin", patch: { openStyle: "batch", batchSize: 4, mode: "once" } }, 2000).state;
    expect(view(s)).toMatchObject({ openStyle: "batch", batchSize: 4, continuity: "single", profitSec: 0 });
  });
  it("an older controller request does not undo the Admin change", () => {
    let s = applyRemoteConfig(initialState(1000), { batchSize: 6, version: 3, updatedAt: 5000 }, 5000);
    s = applyCommand(s, { t: "admin", patch: { batchSize: 9 } }, 6000).state;
    s = applyRemoteConfig(s, { batchSize: 6, version: 3, updatedAt: 5500 }, 7000);
    expect(view(s).batchSize).toBe(9);
    s = applyRemoteConfig(s, { batchSize: 6, version: 3 }, 7100);
    expect(view(s).batchSize).toBe(9);
    s = applyRemoteConfig(s, { batchSize: 12, version: 5, updatedAt: 8000 }, 8000);
    expect(view(s).batchSize).toBe(12);
  });
});

describe("controller losses per group of six", () => {
  const losses = (n?: number, from = 0) => Array.from({ length: 6 }, (_, i) => tradeWins(from + i, "winlose", n)).filter((w) => !w).length;
  it("lossesPerGroup 2 gives exactly 2 losses in every 6 trades, spread evenly", () => {
    for (const from of [0, 6, 12, 600]) expect(losses(2, from)).toBe(2);
    expect(Array.from({ length: 6 }, (_, i) => tradeWins(i, "winlose", 2))).toEqual([true, true, false, true, true, false]);
  });
  it("every allowed number gives that many losses", () => {
    for (const n of [1, 2, 3, 4, 5]) expect(losses(n)).toBe(n);
  });
  it("without it keeps three wins then one small loss, and win stays all profit", () => {
    expect(Array.from({ length: 8 }, (_, i) => tradeWins(i, "winlose"))).toEqual([true, true, true, false, true, true, true, false]);
    expect(Array.from({ length: 12 }, (_, i) => tradeWins(i, "win", 5)).every(Boolean)).toBe(true);
  });
  it("accepts only whole numbers from 1 to 5", () => {
    expect(remoteConfigSchema.safeParse({ lossesPerGroup: 2 }).success).toBe(true);
    for (const bad of [0, 6, 1.5]) expect(remoteConfigSchema.safeParse({ lossesPerGroup: bad }).success).toBe(false);
  });
});
