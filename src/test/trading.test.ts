import { describe, expect, it } from "vitest";
import { getSpec } from "@/lib/market/symbols";
import { fmtMoney, marginFor, summarize } from "@/lib/trading/calc";
import { batchTarget, engineTick, startEngine } from "@/lib/trading/engine";
import { computeDisplay, DEFAULT_ADMIN, initialState } from "@/lib/trading/ops";
import { unlockAdmin } from "@/lib/trading/store";
import { zonedToUtc } from "@/lib/time";
import type { TerminalState } from "@/lib/trading/types";

function withGold(price = 3620): TerminalState {
  const s = initialState(0);
  const ns = { ...s, hydrated: true, real: { XAUUSD: { bid: price, prevClose: price, high: price, low: price, time: 0 } } };
  return { ...ns, display: computeDisplay(ns) };
}

describe("account math", () => {
  it("6 x 0.01 XAUUSD at 1:2000 needs about 10.86 margin", () => {
    const m = marginFor(getSpec("XAUUSD"), 0.06, 3620, 2000, {});
    expect(m).toBeCloseTo(10.86, 2);
  });

  it("with no trades, equity and free margin equal the balance", () => {
    const sum = summarize(1000, [], {}, 2000);
    expect(sum.equity).toBe(1000);
    expect(sum.freeMargin).toBe(1000);
    expect(sum.marginLevel).toBeNull();
  });

  it("formats money with spaces like MT5", () => {
    expect(fmtMoney(1000)).toBe("1 000.00");
  });

  it("free margin is equity minus the margin used by open trades", () => {
    const sum = summarize(1000, [{ symbol: "XAUUSD", type: "buy", volume: 1, openPrice: 2000, swap: 0 }], { XAUUSD: { bid: 2001, ask: 2002 } }, 1000);
    expect(sum.equity).toBe(1100);
    expect(sum.margin).toBe(200);
    expect(sum.freeMargin).toBe(900);
  });

  it("margin level is equity divided by used margin times 100", () => {
    const sum = summarize(1000, [{ symbol: "XAUUSD", type: "buy", volume: 1, openPrice: 2000, swap: 0 }], { XAUUSD: { bid: 2001, ask: 2002 } }, 1000);
    expect(sum.marginLevel).toBe(550);
  });
});

describe("admin access", () => {
  it("opens only with code 4030", () => {
    expect(unlockAdmin("1234")).toBe(false);
    expect(unlockAdmin("4030")).toBe(true);
  });
});

describe("close target", () => {
  it("uses a fixed dollar amount", () => {
    expect(batchTarget({ ...DEFAULT_ADMIN, targetType: "amount", targetValue: 2 }, 1000)).toBe(2);
  });
  it("uses a percentage of the account", () => {
    expect(batchTarget({ ...DEFAULT_ADMIN, targetType: "percent", targetValue: 1 }, 1000)).toBe(10);
  });
});

describe("simulation", () => {

  it("waits until the scheduled start time", () => {
    let s = withGold();
    s = { ...s, admin: { ...DEFAULT_ADMIN, startMode: "relative", startRelative: { value: 30, unit: "seconds" } } };
    s = startEngine(s, 0);
    s = engineTick(s, 10_000);
    expect(s.engine.status).toBe("scheduled");
    s = engineTick(s, 31_000);
    expect(s.engine.status).toBe("running");
  });
});

describe("time zones", () => {
  it("14:00 in London on 24 Nov 2026 is 14:00 UTC", () => {
    expect(zonedToUtc("2026-11-24", "14:00", "Europe/London")).toBe(Date.UTC(2026, 10, 24, 14, 0));
  });
  it("14:00 in Nairobi is 11:00 UTC", () => {
    expect(zonedToUtc("2026-11-24", "14:00", "Africa/Nairobi")).toBe(Date.UTC(2026, 10, 24, 11, 0));
  });
  it("09:00 in New York is 14:00 UTC in November", () => {
    expect(zonedToUtc("2026-11-24", "09:00", "America/New_York")).toBe(Date.UTC(2026, 10, 24, 14, 0));
  });
});
