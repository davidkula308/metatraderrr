import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

const json = (body: unknown) => new Response(JSON.stringify(body));

describe("live tick prices", () => {
  it("shows the live tick bid instead of the scanner's lagging price", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("scanner.tradingview")) return json({ data: [
        { s: "OANDA:XAUUSD", d: [3780.705, 3843.08, 3754.225, -1.37] },
        { s: "BITSTAMP:BTCUSD", d: [48075.5, 50426.2, 47485.48, -4.7] },
        { s: "FX_IDC:EURUSD", d: [1.0844, 1.08977, 1.0838, -0.43] },
      ] });
      if (url.endsWith("/instrument/XAU/USD")) return json([{ spreadProfilePrices: [{ bid: 3782.636, ask: 3783.294 }] }]);
      if (url.includes("coinbase")) return json({ bid: "48056.03", ask: "48056.04" });
      return new Response("", { status: 503 });
    }));
    const { fetchQuotes } = await import("@/lib/market/market.server");
    const quotes = await fetchQuotes();
    const of = (n: string) => quotes.find((q) => q.symbol === n)!;
    expect(of("XAUUSD").price).toBe(3782.636);
    expect(of("XAUUSD").high).toBe(3843.08);
    expect(of("BTCUSD").price).toBe(48056.03);
    // A pair whose tick feed is silent keeps the scanner price rather than vanishing.
    expect(of("EURUSD").price).toBe(1.0844);
  });

  it("keeps day high and low around a live price outside them", async () => {
    const { withLiveBids } = await import("@/lib/market/market.server");
    const [q] = withLiveBids([{ symbol: "XAUUSD", price: 10, prevClose: 9, high: 11, low: 8, time: 1 }], new Map([["XAUUSD", 12]]), 5);
    expect(q).toMatchObject({ price: 12, high: 12, low: 8, prevClose: 9, time: 5 });
  });
});
