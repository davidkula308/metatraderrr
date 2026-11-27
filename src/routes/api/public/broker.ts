import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/broker")({
  server: { handlers: {
    OPTIONS: async () => {
      const { brokerCors } = await import("@/lib/trading/broker-feed.server");
      return new Response(null, { status: 204, headers: brokerCors });
    },
    GET: async ({ request }) => {
      const { brokerCors, brokerView } = await import("@/lib/trading/broker-feed.server");
      const { authorizeConnectedAccount, accountAuthorizationFailure } = await import("@/lib/trading/account-access.server");
      let accountId: string;
      try { accountId = await authorizeConnectedAccount(request, "broker-read"); }
      catch (error) { const failure = accountAuthorizationFailure(error); return Response.json(failure.body, { status: failure.status, headers: brokerCors }); }
      try {
        const { runCycle } = await import("@/lib/trading/terminal.server");
        return Response.json({ ok: true, ...brokerView(await runCycle({ accountId, noLogs: true })) }, { headers: brokerCors });
      } catch {
        return Response.json({ ok: false, error: "Busy, retry" }, { status: 503, headers: brokerCors });
      }
    },
    POST: async ({ request }) => {
      const { brokerCors, brokerView, brokerActionSchema } = await import("@/lib/trading/broker-feed.server");
      const { authorizeConnectedAccount, accountAuthorizationFailure } = await import("@/lib/trading/account-access.server");
      let accountId: string;
      try { accountId = await authorizeConnectedAccount(request, "broker-write"); }
      catch (error) { const failure = accountAuthorizationFailure(error); return Response.json(failure.body, { status: failure.status, headers: brokerCors }); }
      let body: unknown;
      try { body = JSON.parse((await request.text()).slice(0, 20_000)); } catch { return Response.json({ ok: false }, { status: 400, headers: brokerCors }); }
      const parsed = brokerActionSchema.safeParse(body);
      if (!parsed.success) return Response.json({ ok: false, error: "Invalid action" }, { status: 400, headers: brokerCors });
      try {
        const { runCycle, loadPositionTickets } = await import("@/lib/trading/terminal.server");
        const a = parsed.data;
        if (a.action === "withdraw" && (a.requestId || a.destination)) {
          if (!a.requestId || !a.destination) return Response.json({ ok: false, error: "requestId and destination are required" }, { status: 400, headers: brokerCors });
          const { withdrawCrypto } = await import("@/lib/crypto/transfers");
          const { accountTransferStore, binanceeClient } = await import("@/lib/crypto/transfers.server");
          const r = await withdrawCrypto({ amount: a.amount, requestId: a.requestId, destination: a.destination }, accountTransferStore(accountId), binanceeClient(accountId), Date.now());
          return Response.json(r.body, { status: r.status, headers: brokerCors });
        }
        const cmd = a.action === "deposit" ? { t: "brokerDeposit" as const, amount: a.amount, requestId: a.requestId }
          : a.action === "withdraw" ? { t: "withdraw" as const, amount: a.amount }
          : { t: "close" as const, tickets: a.action === "close" ? a.tickets : await loadPositionTickets(accountId) };
        return Response.json({ ok: true, ...brokerView(await runCycle({ accountId, cmd, noLogs: true })) }, { headers: brokerCors });
      } catch (error) {
        if (error instanceof Error && (error.message === "deposit_request_conflict" || error.message === "transfer_request_conflict")) {
          return Response.json({ ok: false, error: error.message }, { status: 409, headers: brokerCors });
        }
        return Response.json({ ok: false, error: "Busy, retry" }, { status: 503, headers: brokerCors });
      }
    },
  } },
});
