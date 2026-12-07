import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedState, LogRow } from "@/lib/trading/commands";

const store = vi.hoisted(() => ({
  rows: new Map<string, { state: unknown; version: number }>(),
  logs: [] as { id: number; account_id: string; kind: string; data: unknown }[],
  deriv: { "Volatility 75 Index": [40874.866, 40882.866], "Volatility 50 Index": [171.2345, 171.2545], "Boom 1000 Index": [16340.226, 16340.389] } as Record<string, [number, number]>,
  listLoads: 0,
  priced: [] as string[][],
}));
vi.mock("@/lib/market/market.server", () => ({ fetchQuotes: async () => [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }] }));
vi.mock("@/lib/market/deriv.server", () => ({
  loadDerivSymbols: async () => { store.listLoads++; },
  fetchDerivQuotes: async (names: string[]) => {
    store.priced.push(names);
    return names.filter((n) => store.deriv[n]).map((n) => ({ symbol: n, price: store.deriv[n]![0], ask: store.deriv[n]![1], prevClose: store.deriv[n]![0], high: store.deriv[n]![1], low: store.deriv[n]![0], time: Date.now() }));
  },
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from() {
    let account = ""; let since = 0;
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { if (key === "id" || key === "account_id") account = String(value); return query; },
      gt: (_key: string, value: number) => { since = value; return query; },
      order: () => query,
      limit: async () => ({ data: store.logs.filter((row) => row.account_id === account && row.id > since), error: null }),
      maybeSingle: async () => ({ data: store.rows.get(account) ?? null, error: null }),
    };
    return query;
  },
  async rpc(name: string, args: { p_account: string; p_expected: number; p_state: SharedState; p_logs: LogRow[] }) {
    if (name === "account_command_release") return { data: null, error: null };
    if (name === "account_command_begin") return { data: store.rows.get(args.p_account) ?? null, error: null };
    const row = store.rows.get(args.p_account);
    if ((row?.version ?? 0) !== args.p_expected) return { data: -1, error: null };
    store.rows.set(args.p_account, { state: args.p_state, version: args.p_expected + 1 });
    for (const log of args.p_logs) store.logs.push({ id: store.logs.length + 1, account_id: args.p_account, ...log });
    return { data: args.p_expected + 1, error: null };
  },
} }));

import { runCycle } from "@/lib/trading/terminal.server";
import { handleRemoteAccount } from "@/lib/trading/remote-receiver.server";
import { acceptedLot, getSpec, minLot, resolveSymbol, shownAsk, SYMBOLS, syntheticSymbols, UnknownSymbolError } from "@/lib/market/symbols";
import { parseActiveSymbols, parseTick } from "@/lib/market/deriv";
import { positionProfit } from "@/lib/trading/calc";
import { tradeWins } from "@/lib/trading/scalp";

const KEY = "remote-key";
const ACCOUNT = "33333333-3333-4333-8333-333333333333";
type View = {
  ok: boolean; error?: string; fields?: string[];
  config: { symbol: string; lot: number };
  prices: { symbol: string; bid: number; ask: number }[];
  positions: { symbol: string; volume: number; openPrice: number; type: "buy" | "sell" }[];
};
async function remote(body?: unknown) {
  const request = new Request("https://mt5.test/api/public/remote-config", {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = await handleRemoteAccount(request, KEY, async () => ACCOUNT);
  return { status: response.status, view: (await response.json()) as View };
}
const saved = () => store.rows.get(ACCOUNT)?.state as SharedState | undefined;
const decimals = (n: number) => (String(n).split(".")[1] ?? "").length;

describe("Deriv synthetic indices", () => {
  beforeEach(async () => {
    store.rows.clear(); store.logs = []; store.listLoads = 0; store.priced = [];
    await runCycle({ accountId: ACCOUNT, cmd: { t: "setBalance", value: 100_000 } });
  });

  it("reads the index list from Deriv's feed: name, feed code and digits from the pip size", () => {
    const rows = parseActiveSymbols([
      { market: "synthetic_index", underlying_symbol_name: "Volatility 75 Index", underlying_symbol: "R_75", pip_size: 0.0001 },
      { market: "synthetic_index", underlying_symbol_name: "Step Index 100", underlying_symbol: "stpRNG", pip_size: 0.1 },
      { market: "forex", underlying_symbol_name: "EUR/USD", underlying_symbol: "frxEURUSD", pip_size: 0.00001 },
    ]);
    expect(rows).toEqual([{ name: "Volatility 75 Index", code: "R_75", digits: 4 }, { name: "Step Index 100", code: "stpRNG", digits: 1 }]);
    expect(parseTick({ tick: { symbol: "R_75", bid: 40874.866, ask: 40882.866, epoch: 1796681044 } })).toMatchObject({ code: "R_75", bid: 40874.866, ask: 40882.866 });
    expect(getSpec("Volatility 75 Index")).toMatchObject({ kind: "synthetic", feed: "R_75", digits: 4, contract: 1, quote: "USD" });
    expect(resolveSymbol("volatility 75 index")).toBe("Volatility 75 Index");
    expect(syntheticSymbols().length).toBeGreaterThan(40);
  });

  it("refuses an unknown symbol instead of treating it as gold", async () => {
    expect(() => getSpec("Volatility 9999 Index")).toThrow(UnknownSymbolError);
    const before = saved();
    const { status, view } = await remote({ symbol: "Volatility 9999 Index", lot: 0.5, botRunning: true });
    expect(status).toBe(400);
    expect(view.ok).toBe(false);
    expect(view.error).toContain("Unknown symbol");
    expect(view.error).toContain("Volatility 9999 Index");
    expect(view.fields).toContain("symbol");
    // Deriv's current list was consulted before refusing, and nothing was saved or opened.
    expect(store.listLoads).toBe(1);
    expect(saved()).toEqual(before);
    expect(saved()?.admin.symbol).toBe("XAUUSD");
    expect(saved()?.positions).toHaveLength(0);
    await expect(runCycle({ accountId: ACCOUNT, cmd: { t: "open", symbol: "Nope Index", side: "buy", volume: 1 } })).rejects.toThrow("Unknown symbol");
  });

  it("opens a controller's Deriv index trade at the Deriv price with the index's digits", async () => {
    const { status, view } = await remote({ symbol: "Volatility 75 Index", lot: 0.01, continuity: "single", tradesPerWave: 1, botRunning: true });
    expect(status).toBe(200);
    expect(view.config.symbol).toBe("Volatility 75 Index");
    expect(view.positions).toHaveLength(1);
    const p = view.positions[0]!;
    expect(p.symbol).toBe("Volatility 75 Index");
    const [bid, ask] = store.deriv["Volatility 75 Index"]!;
    // Within the app's usual few-point entry variation of the Deriv quote; nowhere near gold (3620).
    expect(Math.abs(p.openPrice - (p.type === "buy" ? ask : bid))).toBeLessThanOrEqual(21 * 0.0001 + 1e-9);
    expect(decimals(p.openPrice)).toBeLessThanOrEqual(4);
    const quote = view.prices.find((q) => q.symbol === "Volatility 75 Index");
    expect(quote).toMatchObject({ bid, ask });
  });

  it("raises a lot below the Deriv minimum and reports the accepted lot", async () => {
    const { view } = await remote({ symbol: "Volatility 50 Index", lot: 0.01, continuity: "single", tradesPerWave: 1, botRunning: true });
    expect(view.config.lot).toBe(4);
    expect(view.positions[0]?.volume).toBe(4);
    expect(saved()?.admin.lot).toBe(4);
    const manual = await runCycle({ accountId: ACCOUNT, cmd: { t: "open", symbol: "Boom 1000 Index", side: "buy", volume: 0.01 } });
    expect(manual.shared.positions.find((x) => x.symbol === "Boom 1000 Index")?.volume).toBe(0.2);
  });

  it("uses the Deriv MT5 minimum lot table", () => {
    const table: Record<string, number> = {
      "Volatility 10 Index": 0.5, "Volatility 25 Index": 0.5, "Volatility 50 Index": 4, "Volatility 75 Index": 0.01, "Volatility 100 Index": 1,
      "Volatility 10 (1s) Index": 0.5, "Volatility 25 (1s) Index": 0.005, "Volatility 50 (1s) Index": 0.005, "Volatility 75 (1s) Index": 0.05,
      "Volatility 100 (1s) Index": 1, "Boom 1000 Index": 0.2, "Crash 500 Index": 0.2, "Boom 300 Index": 0.5, "Crash 300 Index": 0.5,
      "Step Index 100": 0.1, "Jump 25 Index": 0.01, "Jump 100 Index": 0.1, "Range Break 100 Index": 0.01,
    };
    for (const [name, min] of Object.entries(table)) expect([name, minLot(name)]).toEqual([name, min]);
    expect(acceptedLot("Volatility 100 Index", 0.3)).toBe(1);
    expect(acceptedLot("Volatility 100 Index", 2.5)).toBe(2.5);
    expect(acceptedLot("XAUUSD", 0.01)).toBe(0.01);
  });

  it("a reading returns the selected index's Deriv price, real spread included, and stops when it is no longer used", async () => {
    await remote({ symbol: "Boom 1000 Index" });
    const { view } = await remote();
    expect(view.prices.find((q) => q.symbol === "Boom 1000 Index")).toMatchObject({ bid: 16340.226, ask: 16340.389 });
    expect(shownAsk({ symbol: "Boom 1000 Index", bid: 16340.226, ask: 16340.389 })).toBe(16340.389);
    await remote({ symbol: "EURUSD" });
    expect((await remote()).view.prices.some((q) => q.symbol === "Boom 1000 Index")).toBe(false);
  });

  it("prices an index a phone is only watching without saving it in the account", async () => {
    const snap = await runCycle({ accountId: ACCOUNT, watch: ["Boom 1000 Index", "made up"] });
    expect(snap.shared.display["Boom 1000 Index"]).toMatchObject({ bid: 16340.226, ask: 16340.389 });
    expect(snap.symbols).toEqual([{ name: "Boom 1000 Index", code: "BOOM1000", digits: 3 }]);
    expect(saved()?.display["Boom 1000 Index"]).toBeUndefined();
  });

  it("books profit in USD with a contract size of 1 and keeps the outcome pattern", () => {
    expect(positionProfit({ symbol: "Volatility 75 Index", type: "buy", volume: 0.5, openPrice: 40000 }, 40010, {})).toBeCloseTo(5, 6);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => tradeWins(n, "winlose"))).toEqual([true, true, true, false, true, true, true, false]);
  });

  it("leaves the existing pairs as they were", async () => {
    expect(SYMBOLS.map((s) => s.name)).toContain("XAUUSD");
    expect(getSpec("XAUUSD")).toMatchObject({ kind: "metal", digits: 2, contract: 100, spread: 36 });
    const { view } = await remote({ symbol: "XAUUSD", lot: 0.01, continuity: "single", tradesPerWave: 1, botRunning: true });
    expect(view.config).toMatchObject({ symbol: "XAUUSD", lot: 0.01 });
    expect(view.positions[0]).toMatchObject({ symbol: "XAUUSD", volume: 0.01 });
    const gold = view.prices.find((q) => q.symbol === "XAUUSD")!;
    expect(gold.ask - gold.bid).toBeCloseTo(0.36, 6);
    expect(Math.abs(gold.bid - 3620)).toBeLessThan(1);
    // No Deriv price was requested for an account that only uses pairs.
    expect(store.priced).toHaveLength(0);
  });
});
