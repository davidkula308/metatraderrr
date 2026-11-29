import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/remote-config")({
  server: { handlers: {
    OPTIONS: async () => {
      const { remoteCors } = await import("@/lib/trading/remote-receiver.server");
      return new Response(null, { status: 204, headers: remoteCors });
    },
    GET: async ({ request }) => {
      const { handleRemoteRequest } = await import("@/lib/trading/remote-receiver.server");
      return handleRemoteRequest(request, process.env["REMOTE_CONTROL_KEY"], async () => undefined, async () => {
        const { connectedAccount } = await import('@/lib/licensing/accounts.server');
        const accountId = await connectedAccount(request, ['remote']);
        const { runCycle } = await import("@/lib/trading/terminal.server");
        const { remoteAccountView } = await import("@/lib/trading/broker-feed.server");
        const snap = await runCycle({ accountId, noLogs: true });
        return remoteAccountView(snap);
      });
    },
    POST: async ({ request }) => {
      const { handleRemoteRequest } = await import("@/lib/trading/remote-receiver.server");
      return handleRemoteRequest(request, process.env["REMOTE_CONTROL_KEY"], async (remoteConfig) => {
        const { connectedAccount } = await import('@/lib/licensing/accounts.server');
        const accountId = await connectedAccount(request, ['remote']);
        const { runCycle } = await import("@/lib/trading/terminal.server");
        const { remoteAccountView } = await import("@/lib/trading/broker-feed.server");
        const snap = await runCycle({ accountId, remoteConfig, noLogs: true });
        return remoteAccountView(snap);
      }, async () => {
        const { connectedAccount } = await import('@/lib/licensing/accounts.server');
        const accountId = await connectedAccount(request, ['remote']);
        const { runCycle } = await import("@/lib/trading/terminal.server");
        const { remoteAccountView } = await import("@/lib/trading/broker-feed.server");
        return remoteAccountView(await runCycle({ accountId, noLogs: true }));
      });
    },
  } },
});