import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/broker")({
  server: { handlers: {
    OPTIONS: async () => {
      const { brokerCors } = await import("@/lib/trading/broker-feed.server");
      return new Response(null, { status: 204, headers: brokerCors });
    },
    GET: async ({ request }) => {
      const { brokerCors, brokerAuthorized, brokerView } = await import("@/lib/trading/broker-feed.server");
      const ok = (await brokerAuthorized(request, process.env["BROKER_KEY"])) || (await brokerAuthorized(request, process.env["BINANCEE_SIMULATOR_READ_KEY"]));
      if (!ok) return Response.json({ ok: false }, { status: 401, headers: brokerCors });
      try {
        const { connectedAccount } = await import('@/lib/licensing/accounts.server');
        const accountId = await connectedAccount(request, ['broker-read', 'broker-write', 'crypto-read']);
        const { runCycle } = await import("@/lib/trading/terminal.server");
        return Response.json({ ok: true, ...brokerView(await runCycle({ accountId, noLogs: true })) }, { headers: brokerCors });
      } catch (error) {
        const { CryptoAccessError } = await import("@/lib/crypto/access");
        const { AccountAccessError } = await import('@/lib/licensing/accounts');
        if (error instanceof AccountAccessError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers: brokerCors });
        if (error instanceof CryptoAccessError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers: brokerCors });
        return Response.json({ ok: false, error: "Busy, retry" }, { status: 503, headers: brokerCors });
      }
    },
    POST: async ({ request }) => {
      const { brokerCors, brokerAuthorized, brokerView, brokerActionSchema } = await import("@/lib/trading/broker-feed.server");
      if (!(await brokerAuthorized(request, process.env["BROKER_KEY"]))) return Response.json({ ok: false }, { status: 401, headers: brokerCors });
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
          const { cryptoAccountFor } = await import("@/lib/crypto/access.server");
          const { accountTransferStore, binanceeClient } = await import("@/lib/crypto/transfers.server");
          const account = await cryptoAccountFor(request);
          const r = await withdrawCrypto({ amount: a.amount, requestId: a.requestId, destination: a.destination }, accountTransferStore(account), binanceeClient(account), Date.now());
          return Response.json(r.body, { status: r.status, headers: brokerCors });
        }
        const cmd = a.action === "deposit" ? { t: "brokerDeposit" as const, amount: a.amount, requestId: a.requestId }
          : a.action === "withdraw" ? { t: "withdraw" as const, amount: a.amount }
          : { t: "close" as const, tickets: a.action === "close" ? a.tickets : [] };
        const { connectedAccount } = await import('@/lib/licensing/accounts.server');
        const accountId = await connectedAccount(request, ['broker-write']);
        if (a.action === 'closeAll' && cmd.t === 'close') cmd.tickets = await loadPositionTickets(accountId);
        return Response.json({ ok: true, ...brokerView(await runCycle({ accountId, cmd, noLogs: true })) }, { headers: brokerCors });
      } catch (error) {
        const { CryptoAccessError } = await import("@/lib/crypto/access");
        const { AccountAccessError } = await import('@/lib/licensing/accounts');
        if (error instanceof AccountAccessError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers: brokerCors });
        if (error instanceof CryptoAccessError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers: brokerCors });
        if (error instanceof Error && error.message === "deposit_request_conflict") {
          return Response.json({ ok: false, error: "deposit_request_conflict" }, { status: 409, headers: brokerCors });
        }
        return Response.json({ ok: false, error: "Busy, retry" }, { status: 503, headers: brokerCors });
      }
    },
  } },
});
