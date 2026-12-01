import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { cryptoDestinationSchema, cryptoRequestIdSchema } from "@/lib/crypto/transfers";
import { closePrice, positionProfit, round2, summarize } from "./calc";
import type { TerminalSnapshot } from "./terminal.server";
import { liveAccountTotals } from "./funding";

export const brokerCors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Account-Token",
  "Cache-Control": "no-store",
};

export async function brokerAuthorized(request: Request, key: string | undefined): Promise<boolean> {
  const header = request.headers.get("Authorization");
  if (!key || !header) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(header)),
    crypto.subtle.digest("SHA-256", enc.encode(`Bearer ${key}`)),
  ]);
  return timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
}

export const brokerActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("close"), tickets: z.array(z.number().int()).min(1).max(500) }),
  z.object({ action: z.literal("closeAll") }),
  z.object({ action: z.literal("deposit"), amount: z.number().positive().max(1e9).multipleOf(0.01), requestId: z.string().uuid() }),
  z.object({
    action: z.literal("withdraw"), amount: z.number().positive().max(1e9),
    requestId: cryptoRequestIdSchema.optional(), destination: cryptoDestinationSchema.optional(),
  }),
]);

/** Public broker view: account numbers, live prices and open trades — no contact data or admin settings. */
export function brokerView(snap: TerminalSnapshot) {
  const s = snap.shared;
  const prices = s.display;
  const sum = summarize(s.account.balance, s.positions, prices, s.account.leverage);
  const totals = liveAccountTotals(s);
  return {
    accountId: snap.accountId,
    serverTime: snap.serverTime,
    account: {
      name: s.account.name, login: s.account.login, server: s.account.server, leverage: s.account.leverage, currency: "USD",
      balance: round2(sum.balance), equity: round2(sum.equity), profit: round2(sum.profit),
      margin: round2(sum.margin), freeMargin: round2(sum.freeMargin), marginLevel: sum.marginLevel === null ? null : round2(sum.marginLevel),
      deposit: totals.deposit, withdrawal: totals.withdrawal, closedProfit: totals.closedProfit,
    },
    prices: Object.values(prices).map((q) => ({ symbol: q.symbol, bid: q.bid, ask: q.ask, high: q.high, low: q.low, time: q.time })),
    positions: s.positions.map((p) => {
      const q = prices[p.symbol];
      const current = q ? p.markPrice ?? closePrice(p.type, q) : p.openPrice;
      return {
        ticket: p.ticket, symbol: p.symbol, type: p.type, volume: p.volume, openPrice: p.openPrice, openTime: p.openTime,
        currentPrice: current, swap: p.swap, commission: p.commission,
        profit: q ? round2(positionProfit(p, current, prices) + p.swap + p.commission) : 0,
      };
    }),
    result: snap.result,
  };
}

/** Remote field names remain compatible, while money always comes from the shared account. */
export function remoteAccountView(snap: TerminalSnapshot) {
  const view = brokerView(snap);
  const admin = snap.shared.admin;
  // Contacts are never reported; execution settings come from the saved Admin record in force.
  const { email: _email, phone: _phone, ...saved } = snap.shared.remote?.config ?? {};
  return { ...view, config: { ...saved,
    openStyle: admin.openStyle ?? "rolling", batchSize: admin.batchSize ?? 6,
    cooldownAfter: admin.cooldownAfter ?? 0, cooldownAfterSec: admin.cooldownSeconds ?? 7,
    lossSec: admin.lossSeconds ?? 0, profitSec: admin.profitSeconds ?? 0,
    continuity: admin.mode === "once" ? "single" as const : "continuous" as const,
    tradesPerWave: admin.trades, lot: admin.lot, symbol: admin.symbol,
    botRunning: Boolean(snap.shared.remote?.active && ['scheduled', 'running'].includes(snap.shared.engine.status)),
    balance: view.account.balance, historyDeposit: view.account.deposit, charge: view.account.withdrawal,
  }, deposit: view.account.deposit, withdrawal: view.account.withdrawal,
    historyDeposit: view.account.deposit, charge: view.account.withdrawal,
    balance: view.account.balance, equity: view.account.equity };
}
