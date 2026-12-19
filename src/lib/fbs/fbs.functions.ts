import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireLicense } from "@/lib/licensing/middleware";
import { fbsLinkInput } from "./contract";

type Outcome = { ok: true } | { ok: false; error: string };

async function attempt(work: () => Promise<unknown>, fallback: string): Promise<Outcome> {
  const { FbsError } = await import("./fbs.server");
  try { await work(); return { ok: true }; } catch (error) {
    if (error instanceof FbsError) return { ok: false, error: error.message };
    console.error("[fbs] request failed");
    return { ok: false, error: fallback };
  }
}

/** Manage Accounts → plus: link this customer's own account to their FBSS trading account. */
export const linkFbsAccount = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => fbsLinkInput.parse(d))
  .handler(async ({ data, context }) => {
    const { linkBroker } = await import("./fbs.server");
    return attempt(() => linkBroker(context.accountId, data), "Could not link the account, try again");
  });

export const unlinkFbsAccount = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .handler(async ({ context }) => {
    const { unlinkBroker } = await import("./fbs.server");
    return attempt(() => unlinkBroker(context.accountId), "Could not unlink the account, try again");
  });

/** Change the stop loss and take profit of a trade on the linked broker account. */
export const modifyFbsPosition = createServerFn({ method: "POST" })
  .middleware([requireLicense])
  .inputValidator((d: unknown) => z.object({ ticket: z.number().int().min(0), sl: z.number().min(0).max(1e9), tp: z.number().min(0).max(1e9) }).parse(d))
  .handler(async ({ data, context }) => {
    const { modifyBrokerPosition } = await import("./fbs.server");
    return attempt(() => modifyBrokerPosition(context.accountId, data.ticket, data.sl, data.tp), "Could not change the trade, try again");
  });
