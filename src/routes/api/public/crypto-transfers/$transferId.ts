import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/crypto-transfers/$transferId")({
  server: { handlers: {
    GET: async ({ request, params }) => {
      const { brokerAuthorized } = await import("@/lib/trading/broker-feed.server");
      if (!(await brokerAuthorized(request, process.env["BINANCEE_LINK_KEY"]))) return Response.json({ ok: false }, { status: 401 });
      const { cryptoRequestIdSchema, verificationView } = await import("@/lib/crypto/transfers");
      if (!cryptoRequestIdSchema.safeParse(params.transferId).success) return Response.json({ ok: false }, { status: 404 });
      const { dbTransferStore } = await import("@/lib/crypto/transfers.server");
      const t = await dbTransferStore.find(params.transferId);
      if (!t) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, transfer: verificationView(t) }, { headers: { "Cache-Control": "no-store" } });
    },
  } },
});
