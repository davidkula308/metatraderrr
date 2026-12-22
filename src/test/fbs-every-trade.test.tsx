import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => undefined }));

afterEach(() => { cleanup(); vi.resetModules(); localStorage.clear(); });

const link = { broker: "fbs" as const, login: "24810487", server: "FBS-Live", name: "FBS", leverage: 100 };
const row = (ticket: string, extra: object = {}) => ({
  ticket, symbol: "BTCUSD", type: "buy", volume: 0.03, openPrice: 45000, openTime: 1_700_000_000_000, currentPrice: 45010,
  sl: 0, tp: 0, swap: 0, commission: 0, profit: 0.3, origin: "flux-bot", ...extra,
});
const account = { balance: 9040.15, equity: 9040.45, margin: 13.5, freeMargin: 9026.95, profit: 0.3 };

/** A phone showing the linked FBSS account, fed the way the server feeds it. */
async function phone() {
  const store = await import("@/lib/trading/store");
  const { initialState } = await import("@/lib/trading/ops");
  const { brokerLogs, brokerPositions, fbsAccountReply, fbsHistoryReply } = await import("@/lib/fbs/contract");
  const base = initialState();
  localStorage.setItem("mt5sim:accountView", "fbs");
  const reading = (revision: number, positions: unknown[], deals: unknown[] = []) => ({
    accountId: "a", full: false, serverTime: Date.now(), result: null, broker: { rev: revision, mark: 5 },
    shared: { ...base, positions: brokerPositions(fbsAccountReply.parse({ revision, account, positions })).positions, account: { ...base.account, balance: account.balance, login: link.login, linkedBroker: link } },
    logs: brokerLogs(fbsHistoryReply.parse({ deals }).deals),
  });
  const answers: unknown[] = [];
  store.setTransport({ sync: (() => Promise.resolve(answers.shift())) as never, send: (() => new Promise(() => undefined)) as never });
  return { store, reading, answers };
}

describe("every trade on the linked FBSS account", () => {
  it("displays Flux Bot positions without showing the FBSS account ID or last-update label", async () => {
    const { store, reading, answers } = await phone();
    answers.push(reading(1, [row("11"), row("12", { origin: "fbss-web", type: "sell" }), row("13", { origin: "mt5-simulator" })]));
    await store.syncNow();
    expect(store.getState().positions.map((p) => p.origin)).toEqual(["flux-bot", "fbss-web", "mt5-simulator"]);
    const { PositionsList } = await import("@/components/mt5/screens/Trade");
    const { LinkedNotice } = await import("@/components/mt5/FbsLink");
    render(<><LinkedNotice /><PositionsList /></>);
    expect(screen.getAllByText(/BTCUSD/)).toHaveLength(3);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/FBSS account/i)).toBeNull();
    expect(screen.queryByText(/24810487/)).toBeNull();
    expect(store.getLinkHealth().at).toBeGreaterThan(0);
  });

  it("moves a position that disappears to History", async () => {
    const { store, reading, answers } = await phone();
    answers.push(reading(1, [row("11")]));
    await store.syncNow();
    expect(store.getState().positions).toHaveLength(1);
    const deal = { positionTicket: "11", symbol: "BTCUSD", volume: 0.03, swap: 0, commission: 0, origin: "flux-bot" };
    answers.push(reading(2, [], [
      { ...deal, ticket: "d1", time: 1_700_000_000_000, type: "buy", entry: "in", price: 45000, profit: 0 },
      { ...deal, ticket: "d2", time: 1_700_000_002_000, type: "sell", entry: "out", price: 45020, profit: 0.6 },
    ]));
    await store.syncNow();
    const s = store.getState();
    expect(s.positions).toHaveLength(0);
    expect(s.history).toHaveLength(1);
    expect(s.history[0]).toMatchObject({ symbol: "BTCUSD", type: "buy", profit: 0.6, openPrice: 45000, closePrice: 45020, origin: "flux-bot" });
    expect(s.deals.map((d) => d.entry).sort()).toEqual(["in", "out"]);
  });

  it("shows a trade the live feed delivers and removes it when the feed says it closed", async () => {
    const { store, reading, answers } = await phone();
    const { fbsAccountReply } = await import("@/lib/fbs/contract");
    answers.push(reading(1, []));
    await store.syncNow();
    store.applyBrokerPush(fbsAccountReply.parse({ revision: 2, account, positions: [row("21"), row("22")] }));
    expect(store.getState().positions.map((p) => p.brokerTicket)).toEqual(["21", "22"]);
    store.applyBrokerPush(fbsAccountReply.parse({ revision: 3, account, positions: [] }));
    expect(store.getState().positions).toHaveLength(0);
  });

  it("does not let an unreadable row hide the others, and keeps the broker's name for a symbol it does not list", async () => {
    const { store, reading, answers } = await phone();
    answers.push(reading(1, [
      row("11"), { ticket: "x", symbol: 5, type: "sideways" }, null, "broken",
      row("12", { symbol: "US500.cash", openPrice: 5321.25, currentPrice: 5322.5, type: "BUY", sl: "n/a", openTime: "not a date" }),
    ], [
      { nothing: true },
      { ticket: "d9", positionTicket: "9", time: 1_700_000_001_000, symbol: "US500.cash", type: "SELL", entry: "OUT", volume: 1, price: 5322.5, profit: 1.25, swap: 0, commission: 0, origin: "flux-bot" },
    ]));
    await store.syncNow();
    const s = store.getState();
    expect(s.positions.map((p) => p.symbol)).toEqual(["BTCUSD", "US500.cash"]);
    expect(s.history.map((h) => h.symbol)).toEqual(["US500.cash"]);
    const { PositionsList } = await import("@/components/mt5/screens/Trade");
    render(<PositionsList />);
    expect(screen.getByText(/US500\.cash/)).toBeTruthy();
    expect(screen.getByText(/5321\.25/)).toBeTruthy();
    // The broker-only name is display only: nothing sent to this app can trade or price it.
    const { resolveSymbol } = await import("@/lib/market/symbols");
    expect(resolveSymbol("US500.cash")).toBeNull();
  });

  it("keeps the last reading through an error and retries every second; a refusal asks to link again", async () => {
    const { store, reading, answers } = await phone();
    const { pollWaitMs } = await import("@/components/mt5/Runner");
    answers.push(reading(1, [row("11")]), { ...reading(0, []), broker: undefined, brokerFault: { code: "offline" } }, { ...reading(0, []), broker: undefined, brokerFault: { code: "relink" } });
    await store.syncNow();
    await store.syncNow();
    expect(store.getState().positions).toHaveLength(1);
    expect(store.getState().account.balance).toBe(9040.15);
    expect(pollWaitMs()).toBe(1000);
    await store.syncNow();
    expect(store.getState().account.linkedBroker).toBeTruthy();
    const { LinkedNotice } = await import("@/components/mt5/FbsLink");
    render(<LinkedNotice />);
    expect(screen.getByRole("status").textContent).toContain("Link the account again");
    expect(screen.getByRole("status").textContent).not.toContain("FBSS account");
    expect(screen.getByRole("status").textContent).not.toContain("24810487");
    expect(screen.getByRole("status").textContent).not.toContain("Last update");
    expect(pollWaitMs()).toBe(5000);
  });
});
