import { webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { applyCommand, advanceTo, fromShared, toShared, withRealQuotes } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import { applyRemoteConfig, remoteTick } from "@/lib/trading/remote";
import { publicRemote, remoteConfigSchema } from "@/lib/trading/remote-config";
import { handleRemoteRequest } from "@/lib/trading/remote-receiver.server";
import { summarize } from "@/lib/trading/calc";
import { tradeWins } from "@/lib/trading/scalp";

vi.stubGlobal("crypto", webcrypto);
const key = "fixture-only-not-a-deployment-key";
const now = Date.UTC(2026, 10, 24, 13, 0);
const gold = () => withRealQuotes({ ...initialState(now), deals: [] }, [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], now);
const request = (body: unknown, authorization?: string) => new Request("https://example.test/api/public/remote-config", {
  method: "POST", headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) }, body: JSON.stringify(body),
});

describe("remote receiver security", () => {
  it("rejects missing and incorrect Authorization with 401 before saving", async () => {
    const save = vi.fn();
    for (const header of [undefined, "Bearer incorrect", `bearer ${key}`, key]) {
      expect((await handleRemoteRequest(request({ botRunning: true }, header), key, save)).status).toBe(401);
    }
    expect(save).not.toHaveBeenCalled();
  });
  it("rejects all requests when the shared key is not configured", async () => {
    expect((await handleRemoteRequest(request({}, `Bearer ${key}`), undefined, vi.fn())).status).toBe(401);
  });
  it("accepts the exact bearer header, ignores unknown fields and replies 200 ok true", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const response = await handleRemoteRequest(request({ tradesPerWave: 6, unknown: "ignored" }, `Bearer ${key}`), key, save);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(save).toHaveBeenCalledWith({ tradesPerWave: 6 });
  });
  it("validates settings without applying invalid requests", async () => {
    const save = vi.fn();
    const response = await handleRemoteRequest(request({ tradesPerWave: 101, lot: -1 }, `Bearer ${key}`), key, save);
    expect(response.status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });
  it("allows an authenticated empty connection test without changing settings", async () => {
    const save = vi.fn();
    expect((await handleRemoteRequest(request({}, `Bearer ${key}`), key, save)).status).toBe(200);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("remote trading rules", () => {
  it("tradeWins returns true unless the outcome explicitly selects winlose", () => {
    for (let sequence = 0; sequence < 24; sequence++) {
      expect(tradeWins(sequence, "win")).toBe(true);
      expect(tradeWins(sequence)).toBe(true);
      expect(tradeWins(sequence, "winlose")).toBe(sequence % 4 < 3);
    }
  });
  it.each(["win", undefined] as const)("remote outcome %s settles every entry in profit beyond eight trades", (outcome) => {
    const started = applyRemoteConfig(gold(), {
      botRunning: true, symbol: "XAUUSD", lot: 0.01, tradesPerWave: 16,
      continuity: "single", execMode: "both", holdSec: 20, groupIntervalSec: 3,
      ...(outcome === undefined ? {} : { outcome }),
    }, now);
    const finished = advanceTo(started, now + 60_000);
    expect(finished.history).toHaveLength(16);
    expect(finished.positions).toHaveLength(0);
    expect(new Set(finished.history.map(p => p.type)).size).toBe(2);
    for (const p of finished.history) {
      expect(p.profit).toBeGreaterThan(0);
      expect(p.profit).toBeCloseTo(p.targetProfit ?? 0, 2);
      expect(p.closeTime - p.openTime).toBe(20_000);
    }
  });
  it.each(["automatic", "manual", "stop"] as const)("%s closes keep price profit independent of swap and commission", (closeMode) => {
    const started = applyRemoteConfig(gold(), {
      botRunning: true, symbol: "XAUUSD", lot: 0.01, tradesPerWave: 8,
      continuity: "single", execMode: "both", outcome: "win", holdSec: 20,
      groupIntervalSec: 3, profitMin: 1.1, profitMax: 1.1, swap: 5, commission: -0.2,
    }, now);
    const opened = advanceTo(started, now + 9100);
    expect(opened.positions).toHaveLength(8);
    const finished = closeMode === "automatic" ? advanceTo(opened, now + 40_000)
      : applyCommand(opened, closeMode === "stop" ? { t: "stop" }
        : { t: "close", tickets: opened.positions.map(p => p.ticket) }, now + 9101).state;
    expect(finished.history).toHaveLength(8);
    for (const p of finished.history) {
      const direction = p.type === "buy" ? 1 : -1;
      expect(direction * (p.closePrice - p.openPrice) * p.volume * 100).toBeCloseTo(1.1, 2);
      expect(p.profit).toBe(1.1);
      expect(p.swap).toBe(5);
      expect(p.commission).toBe(-0.2);
    }
    expect(finished.account.balance - started.account.balance).toBeCloseTo(8 * (1.1 + 5 - 0.2), 2);
    expect(finished.deals.filter(d => d.entry === "out").map(d => d.profit)).toEqual(Array(8).fill(1.1));
  });
  it("close-all price profit is not reduced by a larger positive swap", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      let s = applyCommand(gold(), { t: "open", symbol: "XAUUSD", side: "sell", volume: 0.01 }, now).state;
      const balance = s.account.balance;
      s = applyRemoteConfig(s, { swap: 50, commission: -0.2, entryPips: 20, closeAllNonce: 1 }, now + 1);
      const trade = s.history[0];
      if (!trade) throw new Error("Trade did not close");
      // Existing one-point slippage on a sell leaves $0.19 price profit.
      expect(trade.profit).toBe(0.19);
      expect(s.account.balance - balance).toBeCloseTo(0.19 + 50 - 0.2, 2);
    } finally {
      random.mockRestore();
    }
  });
  it("an increasing closeAllNonce closes all positions in profit only once", () => {
    let s = applyCommand(gold(), { t: "open", symbol: "XAUUSD", side: "sell", volume: 0.01 }, now).state;
    s = applyRemoteConfig(s, { closeAllNonce: 1 }, now + 1);
    expect(s.positions).toHaveLength(0);
    expect(s.history[0]?.profit).toBeGreaterThan(0);
    s = applyCommand(s, { t: "open", symbol: "XAUUSD", side: "buy", volume: 0.01 }, now + 2).state;
    expect(applyRemoteConfig(s, { closeAllNonce: 1 }, now + 3).positions).toHaveLength(1);
    expect(applyRemoteConfig(s, { closeAllNonce: 2 }, now + 4).positions).toHaveLength(0);
  });
  it("schedules HH:MM in the selected simulator timezone", () => {
    const s = applyRemoteConfig({ ...gold(), admin: { ...gold().admin, startTz: "Africa/Nairobi" } }, { botRunning: true, startTime: "17:00" }, now);
    expect(s.engine.startAt).toBe(Date.UTC(2026, 10, 24, 14, 0));
    expect(remoteTick(s, now + 1000).positions).toHaveLength(0);
  });
  it("remote simulation continues during a one-minute server catch-up", () => {
    const s = applyRemoteConfig(gold(), { botRunning: true, tradesPerWave: 6, holdSec: 5, continuity: "single" }, now);
    const finished = advanceTo(s, now + 60_000);
    expect(finished.history).toHaveLength(6);
    expect(finished.positions).toHaveLength(0);
    expect(finished.account.balance).toBeGreaterThan(1000);
  });
});

describe("shared settings and accounting", () => {
  it("local edits win next, then a higher remote version wins without refresh", () => {
    let s = applyRemoteConfig(gold(), { lot: 0.01, tradesPerWave: 6, version: 1 }, now);
    s = applyCommand(s, { t: "admin", patch: { trades: 3, lot: 0.02 } }, now + 1).state;
    expect(fromShared(toShared(s), now + 2).admin.trades).toBe(3);
    expect(s.admin.lot).toBe(0.02);
    expect(applyRemoteConfig(s, { tradesPerWave: 6, version: 1 }, now + 3).admin.trades).toBe(3);
    expect(applyRemoteConfig(s, { tradesPerWave: 8, version: 2 }, now + 4).admin.trades).toBe(3);
    expect(applyRemoteConfig(s, { tradesPerWave: 8, version: 3 }, now + 5).admin.trades).toBe(8);
  });
  it("saves balance, history deposit and charge without repeating adjustments", () => {
    const config = { balance: 1000, historyDeposit: 500, charge: 10, version: 1 };
    let s = applyRemoteConfig(gold(), config, now);
    expect(s.account.balance).toBe(990);
    expect(s.account.deposit).toBe(1000);
    expect(s.account.withdrawal).toBe(10);
    const count = s.deals.length;
    s = applyRemoteConfig(s, { ...config, version: 2 }, now + 1);
    expect(s.account.balance).toBe(990);
    expect(s.deals).toHaveLength(count);
  });
  it("saves remote identity and appearance but never exposes email or phone in snapshots", () => {
    const s = applyRemoteConfig(gold(), { accountName: "Remote account", company: "Chess Bot", login: "12345", server: "Demo", email: "test@example.test", phone: "123", simTheme: "dark", logoText: "HFC", logoBg: "#112233", logoFg: "#FFFFFF" }, now);
    expect(s.account).toMatchObject({ name: "Remote account", company: "Chess Bot", login: "12345", server: "Demo" });
    expect(s.remote?.config.email).toBe("test@example.test");
    expect(publicRemote(s.remote)?.config).not.toHaveProperty("email");
    expect(publicRemote(s.remote)?.config).not.toHaveProperty("phone");
  });
  it("validates clock time, colours and image schemes", () => {
    expect(remoteConfigSchema.safeParse({ startTime: "25:99" }).success).toBe(false);
    expect(remoteConfigSchema.safeParse({ logoBg: "red" }).success).toBe(false);
    expect(remoteConfigSchema.safeParse({ logoImage: "javascript:alert(1)" }).success).toBe(false);
    expect(remoteConfigSchema.safeParse({ logoImage: "data:image/svg+xml,<svg/>" }).success).toBe(false);
    expect(remoteConfigSchema.safeParse({ startTime: "", logoImage: "https://example.test/logo.png" }).success).toBe(true);
  });
});