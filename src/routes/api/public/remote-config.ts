import { createFileRoute } from "@tanstack/react-router";

const serve = async (request: Request) => {
  const { handleRemoteAccount } = await import("@/lib/trading/remote-receiver.server");
  return handleRemoteAccount(request, process.env["REMOTE_CONTROL_KEY"], async () => {
    const { connectedAccount } = await import("@/lib/licensing/accounts.server");
    return connectedAccount(request, ["remote"]);
  });
};

export const Route = createFileRoute("/api/public/remote-config")({
  server: { handlers: {
    OPTIONS: async () => {
      const { remoteCors } = await import("@/lib/trading/remote-receiver.server");
      return new Response(null, { status: 204, headers: remoteCors });
    },
    GET: async ({ request }) => serve(request),
    POST: async ({ request }) => serve(request),
  } },
});
