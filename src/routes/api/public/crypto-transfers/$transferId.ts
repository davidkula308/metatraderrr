import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/crypto-transfers/$transferId")({
  server: { handlers: {
    GET: async ({ request, params }) => {
      const headers = { 'Cache-Control': 'no-store' };
      const { authorizeConnectedAccount, accountAuthorizationFailure } = await import("@/lib/trading/account-access.server");
      let accountId: string;
      try { accountId = await authorizeConnectedAccount(request, "crypto-read"); }
      catch (error) { const failure = accountAuthorizationFailure(error); return Response.json(failure.body, { status: failure.status, headers }); }
      if (!/^[A-Za-z0-9-]{1,100}$/.test(params.transferId)) return Response.json({ ok: false }, { status: 404 });
      const { accountTransferStore } = await import("@/lib/crypto/transfers.server");
      const { verificationView } = await import("@/lib/crypto/transfers");
      const t = await accountTransferStore(accountId).find(params.transferId);
      if (!t) return Response.json({ ok: false }, { status: 404, headers });
      return Response.json({ ok: true, transfer: verificationView(t) }, { headers: { "Cache-Control": "no-store" } });
    },
  } },
});
