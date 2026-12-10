import { afterEach, describe, expect, it, vi } from "vitest";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });
describe("quote provider refresh", () => {
  it("shares concurrent fetches and retains real prices through a partial failure", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [
      { s: "OANDA:XAUUSD", d: [3785.03, 3843, 3754, -1] },
      { s: "FX_IDC:EURUSD", d: [1.08704, 1.09, 1.08, -0.1] },
    ] })));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchQuotes } = await import("@/lib/market/market.server");
    const [a, b] = await Promise.all([fetchQuotes(), fetchQuotes()]);
    expect(a).toEqual(b);
    expect(fetchMock.mock.calls.filter(([url]) => url === "https://scanner.tradingview.com/global/scan")).toHaveLength(1);
    expect(a.find((q) => q.symbol === "XAUUSD")?.price).toBe(3785.03);
    vi.advanceTimersByTime(1000);
    fetchMock.mockImplementation(async (url: string) => url.includes("scanner.tradingview")
      ? new Response(JSON.stringify({ data: [{ s: "FX_IDC:EURUSD", d: [1.08707, 1.09, 1.08, -0.1] }] }))
      : new Response("", { status: 503 }));
    const next = await fetchQuotes();
    expect(next.find((q) => q.symbol === "EURUSD")?.price).toBe(1.08707);
    expect(next.find((q) => q.symbol === "XAUUSD")?.price).toBe(3785.03);
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });
});
