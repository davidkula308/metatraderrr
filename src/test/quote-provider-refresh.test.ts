import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });

const json = (body: unknown) => new Response(JSON.stringify(body));
const scanner = (gold: number, euro: number) => json({ data: [
  { s: "OANDA:XAUUSD", d: [gold, 3843, 3754, -1] },
  { s: "FX_IDC:EURUSD", d: [euro, 1.09, 1.08, -0.1] },
] });
const tick = (bid: number) => json([{ spreadProfilePrices: [{ bid, ask: bid + 0.5 }] }]);
const goldCalls = (m: ReturnType<typeof vi.fn>) => m.mock.calls.filter(([url]) => String(url).endsWith("/instrument/XAU/USD")).length;

describe("quote provider refresh", () => {
  it("retains real prices through a partial failure", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => (url.includes("scanner.tradingview") ? scanner(3785.03, 1.08704) : new Response("", { status: 503 })));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchQuotes } = await import("@/lib/market/market.server");
    const [a, b] = await Promise.all([fetchQuotes(), fetchQuotes()]);
    expect(a.find((q) => q.symbol === "XAUUSD")?.price).toBe(3785.03);
    expect(b.find((q) => q.symbol === "XAUUSD")?.price).toBe(3785.03);
    vi.advanceTimersByTime(6000);
    fetchMock.mockImplementation(async (url: string) => url.includes("scanner.tradingview")
      ? json({ data: [{ s: "FX_IDC:EURUSD", d: [1.08707, 1.09, 1.08, -0.1] }] })
      : new Response("", { status: 503 }));
    await fetchQuotes();
    await vi.advanceTimersByTimeAsync(700);
    const next = await fetchQuotes();
    expect(next.find((q) => q.symbol === "EURUSD")?.price).toBe(1.08707);
    expect(next.find((q) => q.symbol === "XAUUSD")?.price).toBe(3785.03);
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("answers with the last prices when a price feed hangs, instead of freezing the app", async () => {
    vi.useFakeTimers();
    let hang = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (hang) return new Promise<Response>(() => undefined);
      return url.includes("scanner.tradingview") ? scanner(3780, 1.08) : url.endsWith("/instrument/XAU/USD") ? tick(3782.6) : new Response("", { status: 503 });
    }));
    const { fetchQuotes, QUOTE_WAIT_MS } = await import("@/lib/market/market.server");
    await fetchQuotes(["XAUUSD"]);
    hang = true;
    vi.advanceTimersByTime(10_000);
    // Two readings at once: neither may wait on the other's unfinished request.
    const both = Promise.all([fetchQuotes(["XAUUSD"]), fetchQuotes(["XAUUSD"])]);
    await vi.advanceTimersByTimeAsync(QUOTE_WAIT_MS);
    const [a, b] = await both;
    expect(a.find((q) => q.symbol === "XAUUSD")?.price).toBe(3782.6);
    expect(b.find((q) => q.symbol === "XAUUSD")?.price).toBe(3782.6);
  });

  it("re-reads the pair being traded on every reading and the other pairs only in turn", async () => {
    vi.useFakeTimers();
    let gold = 3782.6;
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("scanner.tradingview") ? scanner(3780, 1.08) : url.endsWith("/instrument/XAU/USD") ? tick(gold) : url.endsWith("/instrument/EUR/USD") ? tick(1.0851) : new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchQuotes, PRIORITY_TICK_MS } = await import("@/lib/market/market.server");
    await fetchQuotes(["XAUUSD"]);
    const euroCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/instrument/EUR/USD")).length;
    const before = { gold: goldCalls(fetchMock), euro: euroCalls() };
    for (const next of [3783.1, 3783.9, 3782.2]) {
      gold = next;
      vi.advanceTimersByTime(PRIORITY_TICK_MS);
      const quotes = await fetchQuotes(["XAUUSD"]);
      expect(quotes.find((q) => q.symbol === "XAUUSD")?.price).toBe(next);
    }
    expect(goldCalls(fetchMock) - before.gold).toBe(3);
    expect(euroCalls() - before.euro).toBe(0);
  });
});
