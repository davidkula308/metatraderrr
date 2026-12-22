import { describe, expect, it } from "vitest";
import { brokerDeposit, brokerLogs, brokerPositions, brokerRows, fbsAccountReply, fbsDeal, localSymbol, ticketNumber } from "@/lib/fbs/contract";
import { positionProfit, shownTradePrice, summarize } from "@/lib/trading/calc";
import { applyCommand, mergeLogs, needsAdmin } from "@/lib/trading/commands";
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
    const { positions } = brokerPositions(reply);
    // An instrument this app does not list is shown under the broker's own name, never dropped.
    expect(positions.map((p) => p.symbol)).toEqual(["BTCUSD", "XAUUSD", "NOT-A-SYMBOL"]);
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
    expect(positions.map((p) => p.origin)).toEqual(["flux-bot", "mt5-simulator", undefined]);
    expect(positions[0]?.brokerTicket).toBe("0b0e6c1a-1111-4222-8333-444455556666");
    expect(ticketNumber("0b0e6c1a-1111-4222-8333-444455556666")).toBe(positions[0]?.ticket);
    expect(Number.isSafeInteger(positions[0]?.ticket)).toBe(true);
    expect(new Set(positions.map((p) => p.ticket)).size).toBe(3);
    expect(localSymbol("btcusdt")).toBe("BTCUSD");
  });

  it("turns the broker's in and out deals into one closed position on its opening side", () => {
    const deals = [
      { ticket: "d1", positionTicket: "p1", time: 1000, symbol: "XAUUSD", type: "buy", entry: "in", volume: 0.1, price: 3000, profit: 0, swap: 0, commission: 0, comment: "", origin: "flux-bot" },
      { ticket: "d2", positionTicket: "p1", time: 2000, symbol: "XAUUSD", type: "sell", entry: "out", volume: 0.1, price: 3005, profit: 50, swap: 0, commission: 0, comment: "", origin: "fbs-app" },
    ].map((d) => fbsDeal.parse(d));
    const logs = brokerLogs(deals);
    const closed = logs.filter((l) => l.kind === "history").map((l) => l.data);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ type: "buy", openPrice: 3000, closePrice: 3005, openTime: 1000, closeTime: 2000, profit: 50, origin: "flux-bot" });
    expect(logs.filter((l) => l.kind === "deal")).toHaveLength(2);
  });

  it("adds only new broker history, and a trade closed later still shows where it opened", () => {
    const opening = fbsDeal.parse({ ticket: "d1", positionTicket: "p1", time: 1000, symbol: "XAUUSD", type: "buy", entry: "in", volume: 0.1, price: 3000, profit: 0, swap: 0, commission: 0 });
    const closing = fbsDeal.parse({ ticket: "d2", positionTicket: "p1", time: 2000, symbol: "XAUUSD", type: "sell", entry: "out", volume: 0.1, price: 3005, profit: 50, swap: 0, commission: 0 });
    const empty = { deals: [], orders: [], history: [], journal: [] };
    // The phone first sees the trade open, then, in a later reading that repeats nothing else, sees it close.
    const held = mergeLogs(empty, brokerRows(brokerLogs([opening]), empty));
    expect(held.history).toHaveLength(0);
    const after = mergeLogs(held, brokerRows(brokerLogs([closing]), held));
    expect(after.history).toHaveLength(1);
    expect(after.history[0]).toMatchObject({ openPrice: 3000, openTime: 1000, closePrice: 3005, closeTime: 2000, profit: 50 });
    // A reading that overlaps what the phone already holds changes nothing.
    const again = mergeLogs(after, brokerRows(brokerLogs([opening, closing]), after));
    expect(again.history).toHaveLength(1);
    expect(again.deals).toHaveLength(2);
    expect(brokerDeposit(1050, after.history)).toBe(1000);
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

describe("FBSS account details from Admin", () => {
  it("accepts a name, number, server and small picture, and refuses a missing name or an unsafe picture", async () => {
    const { fbsProfileInput } = await import("@/lib/fbs/contract");
    const ok = { name: " Jane ", login: "24810375", server: "FBS-Live", icon: "data:image/png;base64,AAAA" };
    expect(fbsProfileInput.parse(ok).name).toBe("Jane");
    expect(fbsProfileInput.safeParse({ ...ok, icon: "" }).success).toBe(true);
    expect(fbsProfileInput.safeParse({ ...ok, name: " " }).success).toBe(false);
    expect(fbsProfileInput.safeParse({ ...ok, icon: "http://example.com/a.png" }).success).toBe(false);
    expect(fbsProfileInput.safeParse({ ...ok, icon: "javascript:alert(1)" }).success).toBe(false);
  });

  it("keeps the chosen picture on the link without touching the simulated account", () => {
    const base = initialState();
    const link = { broker: "fbs" as const, login: "1", server: "FBS-Live", name: "Jane", leverage: 100, icon: "data:image/png;base64,AAAA" };
    const next = applyCommand(base, { t: "linkBroker", link }, 1).state;
    expect(next.account.linkedBroker).toEqual(link);
    expect(next.account.name).toBe(base.account.name);
    expect(next.account.balance).toBe(base.account.balance);
  });
});
