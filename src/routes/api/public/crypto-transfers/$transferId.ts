import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/crypto-transfers/$transferId")({
  server: { handlers: {
    GET: async ({ request, params }) => {
      const { brokerAuthorized } = await import("@/lib/trading/broker-feed.server");
      if (!(await brokerAuthorized(request, process.env["BINANCEE_LINK_KEY"]))) return Response.json({ ok: false }, { status: 401 });
      if (!/^[A-Za-z0-9-]{1,100}$/.test(params.transferId)) return Response.json({ ok: false }, { status: 404 });
      const { dbTransferStore } = await import("@/lib/crypto/transfers.server");
      const { verificationView } = await import("@/lib/crypto/transfers");
      const t = await dbTransferStore.find(params.transferId);
      if (!t) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, transfer: verificationView(t) }, { headers: { "Cache-Control": "no-store" } });
    },
  } },
});
