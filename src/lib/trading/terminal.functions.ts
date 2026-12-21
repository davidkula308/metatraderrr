import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Command } from "./commands";
import { requireLicense } from "@/lib/licensing/middleware";
import { resolveSymbol } from "@/lib/market/symbols";
import { fbsProfileInput } from "@/lib/fbs/contract";

const ADMIN_CODE = "4030";

const duration = z.object({ value: z.number().min(0).max(100000), unit: z.enum(["seconds", "minutes", "hours"]) });

/** A pair or a Deriv index name; the command itself refuses a name the symbol list does not know. */
const symbolName = z.string().min(3).max(60);

const adminPatch = z
  .object({
    symbol: symbolName,
    trades: z.number().int().min(1).max(100),
    lot: z.number().min(0.01).max(100),
    holdSeconds: z.number().min(0).max(604_800),
    openingIntervalSeconds: z.number().min(0.2).max(604_800),
    openStyle: z.enum(["rolling", "batch"]),
    batchSize: z.number().int().min(1).max(50),
    cooldownAfter: z.number().int().min(0).max(1000),
    cooldownSeconds: z.number().min(0).max(3600),
    lossSeconds: z.number().min(0).max(3600),
    profitSeconds: z.number().min(0).max(3600),
    markSpeed: z.number().min(10).max(300),
    profitMin: z.number().positive().max(1_000_000),
    profitMax: z.number().positive().max(1_000_000),
    direction: z.enum(["random", "buy", "sell"]),
    closeOn: z.enum(["profit", "loss"]),
    targetType: z.enum(["amount", "percent"]),
    useTarget: z.boolean().optional(),
    targetValue: z.number().min(0).max(1_000_000),
    maxFloating: z.number().min(0).max(1_000_000),
    firstPhase: duration,
    mode: z.enum(["once", "auto"]),
    runFor: z.enum(["duration", "untilPaused"]),
    runDuration: duration,
    startMode: z.enum(["now", "relative", "clock"]),
    startRelative: duration,
    startTz: z.string().max(64),
    startDate: z.string().max(20),
    startTime: z.string().max(10),
    batchDelay: duration,
    useTpSl: z.boolean(),
    appName: z.string().max(30),
    appIcon: z.string().max(400_000).regex(/^$|^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/),
  })
  .partial();

const command = z.discriminatedUnion("t", [
  z.object({ t: z.literal("open"), symbol: symbolName, side: z.enum(["buy", "sell"]), volume: z.number().min(0.01).max(100) }),
  z.object({ t: z.literal("close"), tickets: z.array(z.number().int()).max(500) }),
  z.object({ t: z.literal("admin"), patch: adminPatch }),
  z.object({
    t: z.literal("account"),
    patch: z
      .object({ name: z.string().max(80), login: z.string().max(30), server: z.string().max(80), leverage: z.number().int().min(1).max(5000) })
      .partial(),
  }),
  z.object({ t: z.literal("accountVisibility"), hidden: z.boolean() }),
  z.object({ t: z.literal("start") }),
  z.object({ t: z.literal("pause") }),
  z.object({ t: z.literal("resume") }),
  z.object({ t: z.literal("stop") }),
  z.object({ t: z.literal("setBalance"), value: z.number().min(0).max(1_000_000_000) }),
  z.object({ t: z.literal("setDeposit"), value: z.number().min(0).max(1_000_000_000) }),
  z.object({ t: z.literal("reset"), value: z.number().positive().max(1_000_000_000) }),
]);

const syncInput = z.object({
  since: z.number().int().min(0), epoch: z.number().int().min(0),
  /** Deriv indices this phone is showing (quotes list, chart, order ticket). */
  watch: z.array(z.string().max(60)).max(40).optional(),
  /** Sent while this phone shows the linked broker account instead of the simulated one. */
  broker: z.object({ rev: z.number().int().min(-1), mark: z.number().min(0) }).optional(),
});
/** While a phone shows the broker account it needs no simulator history. */
const simSince = (d: { since: number; broker?: unknown }) => (d.broker ? 2 ** 40 : d.since);

/** A name the saved list does not know may be a new Deriv index: read Deriv's list once before the command runs. */
async function knowSymbols(d: unknown) {
  const cmd = (d as { cmd?: { symbol?: unknown; patch?: { symbol?: unknown } } } | null)?.cmd;
  const names = [cmd?.symbol, cmd?.patch?.symbol].filter((n): n is string => typeof n === "string" && n.length <= 60);
  if (names.some((n) => !resolveSymbol(n))) {
    const { loadDerivSymbols } = await import("@/lib/market/deriv.server");
    await loadDerivSymbols(true);
  }
}

/** Refresh prices, advance the shared simulation and return the latest account. */
export const syncTerminal = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => syncInput.parse(d))
  .handler(async ({ data, context }) => {
    const { runCycle } = await import("./terminal.server");
    const { withBroker, readBroker } = await import("@/lib/fbs/fbs.server");
    // The broker is asked while the account's own refresh runs, not after it.
    const early = data.broker ? readBroker(context.accountId) : undefined;
    const snap = await runCycle({ accountId: context.accountId, since: simSince(data), epoch: data.epoch, ...(data.watch ? { watch: data.watch } : {}) });
    return withBroker(context.accountId, snap, data.broker, early);
  });

/** Run one trade or admin action on the shared account. */
export const sendCommand = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => syncInput.extend({ cmd: command, code: z.string().max(20).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { needsAdmin } = await import("./commands");
    const cmd = data.cmd as Command;
    if (needsAdmin(cmd) && data.code !== ADMIN_CODE) throw new Error("Admin code required");
    await knowSymbols(data);
    const { runCycle } = await import("./terminal.server");
    const { brokerCommand, withBroker } = await import("@/lib/fbs/fbs.server");
    const view = { accountId: context.accountId, since: simSince(data), epoch: data.epoch, ...(data.watch ? { watch: data.watch } : {}) };
    // While the phone shows the broker account, trades go to the broker and the simulated account is left untouched.
    const handled = data.broker ? await brokerCommand(context.accountId, cmd) : null;
    const snap = await runCycle(handled ? view : { ...view, cmd });
    return withBroker(context.accountId, handled ? { ...snap, result: handled } : snap, data.broker);
  });

/** Remove every deposit/withdrawal record, then add one deposit record equal to the current balance. */
export const clearBalanceRecords = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => z.object({ code: z.string().max(20), broker: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.code !== ADMIN_CODE) throw new Error("Admin code required");
    if (data.broker) (await import("@/lib/fbs/fbs.server")).refuseOnBroker();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: n, error } = await supabaseAdmin.rpc("account_clear_history", { p_account: context.accountId, p_from: 0, p_balance: true });
    if (error) throw new Error(`Could not clear balance records: ${error.message}`);
    const { runCycle } = await import("./terminal.server");
    await runCycle({ accountId: context.accountId, cmd: { t: "balanceRecord" }, noLogs: true });
    return { removed: Number(n ?? 0) };
  });

/** Remove closed trades (and their trade deals/orders) from a chosen time onward. Balance records stay. */
export const clearHistory = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => z.object({ from: z.number().int().min(0), code: z.string().max(20), broker: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.code !== ADMIN_CODE) throw new Error("Admin code required");
    if (data.broker) (await import("@/lib/fbs/fbs.server")).refuseOnBroker();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: n, error } = await supabaseAdmin.rpc("account_clear_history", { p_account: context.accountId, p_from: data.from });
    if (error) throw new Error(`Could not clear history: ${error.message}`);
    return { removed: Number(n ?? 0) };
  });

/** Admin → FBSS account: change the linked account's name, number, server and picture here and at the broker. */
export const saveFbsProfile = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => fbsProfileInput.extend({ code: z.string().max(20) }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true; synced: boolean } | { ok: false; error: string }> => {
    if (data.code !== ADMIN_CODE) throw new Error("Admin code required");
    const { FbsError, saveBrokerProfile } = await import("@/lib/fbs/fbs.server");
    const { code: _code, ...profile } = data;
    try { return { ok: true, ...(await saveBrokerProfile(context.accountId, profile)) }; } catch (error) {
      if (error instanceof FbsError) return { ok: false, error: error.message };
      console.error("[fbs] profile save failed");
      return { ok: false, error: "Could not save the account, try again" };
    }
  });

/** Admin → Save speed in the FBSS account: pass the speed saved here on to the broker and its bot. */
export const sendFbsSpeed = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => z.object({ code: z.string().max(20) }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true; synced: boolean; forwarded: boolean; speed: number } | { ok: false; error: string }> => {
    if (data.code !== ADMIN_CODE) throw new Error("Admin code required");
    const { FbsError, sendBrokerSpeed } = await import("@/lib/fbs/fbs.server");
    try { return { ok: true, ...(await sendBrokerSpeed(context.accountId)) }; } catch (error) {
      if (error instanceof FbsError) return { ok: false, error: error.message };
      console.error("[fbs] speed send failed");
      return { ok: false, error: "FBSS did not answer" };
    }
  });
