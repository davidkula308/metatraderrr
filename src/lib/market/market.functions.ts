import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { TIMEFRAMES, resolveSymbol, syntheticRows } from "./symbols";
import { fetchCalendar, fetchCandles, fetchNews, fetchQuotes } from "./market.server";

export const getQuotes = createServerFn({ method: "GET" }).handler(async () => {
  return { quotes: await fetchQuotes(), serverTime: Date.now() };
});

export const getCandles = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) =>
    z.object({ symbol: z.string().min(3).max(60), tf: z.enum(TIMEFRAMES) }).parse(d),
  )
  .handler(async ({ data }) => {
    if (!resolveSymbol(data.symbol)) {
      const { loadDerivSymbols } = await import("./deriv.server");
      await loadDerivSymbols(true);
    }
    const symbol = resolveSymbol(data.symbol);
    if (!symbol) throw new Error(`Unknown symbol "${data.symbol}"`);
    return { candles: await fetchCandles(symbol, data.tf) };
  });

/** Deriv synthetic indices as listed by Deriv's public feed (the saved list when Deriv is unreachable). */
export const getSyntheticSymbols = createServerFn({ method: "GET" }).handler(async () => {
  const { loadDerivSymbols } = await import("./deriv.server");
  await loadDerivSymbols();
  return { symbols: syntheticRows() };
});

export const getServerTime = createServerFn({ method: "GET" }).handler(async () => ({
  now: Date.now(),
}));

export const getNews = createServerFn({ method: "GET" }).handler(async () => {
  return { news: await fetchNews() };
});

export const getCalendar = createServerFn({ method: "GET" }).handler(async () => {
  return { events: await fetchCalendar() };
});
