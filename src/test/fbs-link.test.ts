import { describe, expect, it } from "vitest";
import { FBS_LOG_BASE, brokerLogs, brokerPositions, fbsAccountReply, fbsDeal, localSymbol, ticketNumber } from "@/lib/fbs/contract";
import { positionProfit, shownTradePrice, summarize } from "@/lib/trading/calc";
import { applyCommand, needsAdmin } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";

const reply = fbsAccountReply.parse({
  ok: true, revision: 7,
  account: { balance: 1000, equity: 1012.5, margin: 300, freeMargin: 712.5, marginLevel: 337.5, profit: 12.5 },
  positions: [
    { ticket: "0b0e6c1a-1111-4222-8333-444455556666", symbol: "BTC/USD", type: "buy", volume: 0.1, openPrice: 60000, openTime: 1_700_000_000_000, currentPrice: 60100, sl: null, tp: 61000, swap: 0, commission: 0, profit: 10, origin: "flux-bot", requestId: null },
    { ticket: "9c9c6c1a-1111-4222-8333-444455556666", symbol: "XAUUSD", type: "sell", volume: 0.2, openPrice: 3000, openTime: "2026-12-19T10:00:00Z", currentPrice: 2999, sl: 0, tp: 0, swap: 0, commission: 0, profit: 2.5, origin: "mt5-simulator" },
    { ticket: "7a7a6c1a-1111-4222-8333-444455556666", symbol: "NOT-A-SYMBOL", type: "buy", volume: 1, openPrice: 1, openTime: 1, currentPrice: 1, sl: 0, tp: 0, swap: 0, commission: 0, profit: 0 },
  ],
});

describe("FBSS linked account", () => {
  it("shows the broker's own profit, price and margin instead of recalculating them", () => {
    const { positions, hidden } = brokerPositions(reply);
    expect(hidden).toBe(1);
    expect(positions.map((p) => p.symbol)).toEqual(["BTCUSD", "XAUUSD"]);
    const [btc] = positions;
    if (!btc) throw new Error("missing position");
    expect(positionProfit(btc, 1, {})).toBe(10);
    expect(shownTradePrice(btc, positions, { bid: 1, ask: 2 })).toBe(60100);
    const sum = summarize(reply.account.balance, positions, {}, 100);
    expect(sum.profit).toBeCloseTo(12.5);
    expect(sum.equity).toBeCloseTo(1012.5);
    expect(sum.margin).toBeCloseTo(300);
    expect(sum.freeMargin).toBeCloseTo(712.5);
  });

  it("keeps which app opened each trade and a stable number for the broker's text ticket", () => {
    const { positions } = brokerPositions(reply);
    expect(positions.map((p) => p.origin)).toEqual(["flux-bot", "mt5-simulator"]);
    expect(positions[0]?.brokerTicket).toBe("0b0e6c1a-1111-4222-8333-444455556666");
    expect(ticketNumber("0b0e6c1a-1111-4222-8333-444455556666")).toBe(positions[0]?.ticket);
    expect(Number.isSafeInteger(positions[0]?.ticket)).toBe(true);
    expect(new Set(positions.map((p) => p.ticket)).size).toBe(2);
    expect(localSymbol("btcusdt")).toBe("BTCUSD");
  });

  it("turns the broker's in and out deals into one closed position on its opening side", () => {
    const deals = [
      { ticket: "d1", positionTicket: "p1", time: 1000, symbol: "XAUUSD", type: "buy", entry: "in", volume: 0.1, price: 3000, profit: 0, swap: 0, commission: 0, comment: "", origin: "flux-bot" },
      { ticket: "d2", positionTicket: "p1", time: 2000, symbol: "XAUUSD", type: "sell", entry: "out", volume: 0.1, price: 3005, profit: 50, swap: 0, commission: 0, comment: "", origin: "fbs-app" },
    ].map((d) => fbsDeal.parse(d));
    const { logs, realized } = brokerLogs(deals, 9);
    expect(realized).toBe(50);
    const closed = logs.filter((l) => l.kind === "history").map((l) => l.data);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ type: "buy", openPrice: 3000, closePrice: 3005, openTime: 1000, closeTime: 2000, profit: 50, origin: "flux-bot" });
    expect(logs.filter((l) => l.kind === "deal")).toHaveLength(2);
    // The newest row carries the revision, so an unchanged account is not read again.
    expect(Math.max(...logs.map((l) => l.id))).toBe(FBS_LOG_BASE + 9);
  });

  it("records the link on the account without touching its balance, and phones cannot send it", () => {
    const s = initialState(0);
    const link = { broker: "fbs" as const, login: "123", server: "FBS-Live", name: "Test", leverage: 100 };
    const linked = applyCommand(s, { t: "linkBroker", link }, 1).state;
    expect(linked.account.linkedBroker).toEqual(link);
    expect(linked.account.balance).toBe(s.account.balance);
    expect(linked.positions).toBe(s.positions);
    const back = applyCommand(linked, { t: "linkBroker", link: null }, 2).state;
    expect("linkedBroker" in back.account).toBe(false);
    expect(back.account.balance).toBe(s.account.balance);
    expect(needsAdmin({ t: "linkBroker", link })).toBe(true);
  });
});
