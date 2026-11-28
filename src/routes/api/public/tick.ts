import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Called on a schedule so the shared simulation keeps running while every phone is closed. */
export const Route = createFileRoute("/api/public/tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runCycle } = await import("@/lib/trading/terminal.server");
        let snap: Awaited<ReturnType<typeof runCycle>> | null = null;
        try { snap = await runCycle({ noLogs: true }); }
        catch { console.error("[tick] trading refresh unavailable; continuing receipt delivery"); }
        try {
          const { deliverDue } = await import("@/lib/crypto/transfers");
          const { dbTransferStore, binanceeClient } = await import("@/lib/crypto/transfers.server");
          await deliverDue(dbTransferStore, binanceeClient(), Date.now());
        } catch { console.error("[crypto-transfer] retry pass failed"); }
        return Response.json({ ok: true, status: snap?.shared.engine.status ?? "unavailable", positions: snap?.shared.positions.length ?? null });
      },
    },
  },
});
