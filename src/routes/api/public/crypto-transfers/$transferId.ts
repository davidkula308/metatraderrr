import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/crypto-transfers/$transferId")({
  server: { handlers: {
    GET: async ({ request, params }) => {
      const { authorizeCustomerRequest, customerFailure } = await import("@/lib/trading/customer.server");
      let accountId: string, customerId: string;
      try { ({ accountId, customerId } = await authorizeCustomerRequest(request, "crypto-read")); }
      catch (error) { return customerFailure(error); }
      if (!/^[A-Za-z0-9-]{1,100}$/.test(params.transferId)) return Response.json({ ok: false }, { status: 404 });
      const { accountTransferStore } = await import("@/lib/crypto/transfers.server");
      const { verificationView } = await import("@/lib/crypto/transfers");
      const t = await accountTransferStore(accountId, customerId).find(params.transferId);
      if (!t) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, transfer: verificationView(t) }, { headers: { "Cache-Control": "no-store" } });
    },
  } },
});
