import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/remote-config")({
  server: { handlers: {
    OPTIONS: async () => {
      const { remoteCors } = await import("@/lib/trading/remote-receiver.server");
      return new Response(null, { status: 204, headers: remoteCors });
    },
    GET: async ({ request }) => {
      const { authorizeConnectedAccount, accountAuthorizationFailure } = await import("@/lib/trading/account-access.server");
      const { remoteCors } = await import("@/lib/trading/remote-receiver.server");
      let accountId: string;
      try { accountId = await authorizeConnectedAccount(request, "remote"); }
      catch (error) { const failure = accountAuthorizationFailure(error); return Response.json(failure.body, { status: failure.status, headers: remoteCors }); }
      const { handleRemoteRequest } = await import("@/lib/trading/remote-receiver.server");
      return handleRemoteRequest(request, process.env["REMOTE_CONTROL_KEY"], async () => undefined, async () => {
        const { runCycle } = await import("@/lib/trading/terminal.server");
        const { remoteAccountView } = await import("@/lib/trading/broker-feed.server");
        const snap = await runCycle({ accountId, noLogs: true });
        return remoteAccountView(snap);
      });
    },
    POST: async ({ request }) => {
      const { authorizeConnectedAccount, accountAuthorizationFailure } = await import("@/lib/trading/account-access.server");
      const { remoteCors } = await import("@/lib/trading/remote-receiver.server");
      let accountId: string;
      try { accountId = await authorizeConnectedAccount(request, "remote"); }
      catch (error) { const failure = accountAuthorizationFailure(error); return Response.json(failure.body, { status: failure.status, headers: remoteCors }); }
      const { handleRemoteRequest } = await import("@/lib/trading/remote-receiver.server");
      return handleRemoteRequest(request, process.env["REMOTE_CONTROL_KEY"], async (remoteConfig) => {
        const { runCycle } = await import("@/lib/trading/terminal.server");
        const { remoteAccountView } = await import("@/lib/trading/broker-feed.server");
        const snap = await runCycle({ accountId, remoteConfig, noLogs: true });
        return remoteAccountView(snap);
      }, async () => {
        const { runCycle } = await import("@/lib/trading/terminal.server");
        const { remoteAccountView } = await import("@/lib/trading/broker-feed.server");
        return remoteAccountView(await runCycle({ accountId, noLogs: true }));
      });
    },
  } },
});