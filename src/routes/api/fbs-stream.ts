import { createFileRoute } from "@tanstack/react-router";

/**
 * The phone's held connection to its linked FBSS account. The licence is checked here, and the
 * broker's key and the customer's token are added on the server: the browser never sees them.
 */
export const Route = createFileRoute("/api/fbs-stream")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const quiet = { "Cache-Control": "no-store" };
        let accountId: string;
        try {
          const { authorizeTerminal } = await import("@/lib/licensing/licensing.server");
          accountId = await authorizeTerminal(request);
        } catch {
          return Response.json({ error: "unauthorized" }, { status: 401, headers: quiet });
        }
        const { brokerStream } = await import("@/lib/fbs/fbs.server");
        const feed = await brokerStream(accountId);
        if (!(feed instanceof ReadableStream)) return Response.json({ error: feed.code }, { status: feed.status, headers: quiet });
        return new Response(feed, {
          headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
        });
      },
    },
  },
});
