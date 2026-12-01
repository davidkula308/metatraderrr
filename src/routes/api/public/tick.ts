import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Called on a schedule so the shared simulation keeps running while every phone is closed. */
export const Route = createFileRoute("/api/public/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { tickAccounts } = await import("@/lib/trading/terminal.server");
        let updated = 0;
        // Receipts run alongside the trading refresh so neither can delay or starve the other.
        await Promise.all([
          (async () => {
            try { updated = await tickAccounts(); }
            catch { console.error("[tick] trading refresh unavailable; continuing receipt delivery"); }
          })(),
          (async () => {
            try {
              const { deliverDue } = await import("@/lib/crypto/transfers");
              const { dbTransferStore, binanceeClient } = await import("@/lib/crypto/transfers.server");
              await deliverDue(dbTransferStore, binanceeClient(), Date.now());
            } catch { console.error("[crypto-transfer] retry pass failed"); }
          })(),
        ]);
        return Response.json({ ok: updated > 0, accountsUpdated: updated });
      },
    },
  },
});
