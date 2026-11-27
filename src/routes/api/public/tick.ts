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
        const { OWNER_ACCOUNT_ID } = await import("@/lib/trading/account-scope");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deliverDue } = await import("@/lib/crypto/transfers");
        const { accountTransferStore, binanceeClient } = await import("@/lib/crypto/transfers.server");
        const { authorizeAccountTenant } = await import('@/lib/tenant.server');
        let processed = 0, failed = 0;
        const advance = async (accountId: string) => {
          if (accountId !== OWNER_ACCOUNT_ID) {
            try { await authorizeAccountTenant(accountId); } catch { failed++; return; }
          }
          try { await runCycle({ accountId, noLogs: true }); processed++; }
          catch { failed++; }
          try { await deliverDue(accountTransferStore(accountId), binanceeClient(accountId), Date.now()); }
          catch { /* pending outbox stays scoped and is retried next tick */ }
        };
        await advance(OWNER_ACCOUNT_ID);
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await supabaseAdmin.from("trading_accounts").select("id").order("id").range(offset, offset + 999);
          if (error) return Response.json({ ok: false }, { status: 503 });
          const rows = data ?? [];
          for (let i = 0; i < rows.length; i += 4) await Promise.all(rows.slice(i, i + 4).map(row => advance(row.id)));
          if (rows.length < 1000) break;
        }
        return Response.json({ ok: failed === 0, processed, failed });
      },
    },
  },
});
