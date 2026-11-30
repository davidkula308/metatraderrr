import { createFileRoute } from "@tanstack/react-router";

/** Exness-only withdrawal connection: signed request + customer account token, one debit per transferId. */
export const Route = createFileRoute("/api/public/withdrawal-link/debit")({
  server: { handlers: {
    POST: async ({ request }) => {
      const headers = { "Cache-Control": "no-store" };
      const raw = await request.text();
      const { withdrawalLinkAuthorized, withdrawalLinkDebit } = await import("@/lib/crypto/withdrawal-link");
      if (raw.length > 4000 || !(await withdrawalLinkAuthorized(request.headers, raw, process.env["WITHDRAWAL_LINK_KEY"], Date.now()))) {
        return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers });
      }
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return Response.json({ ok: false, error: "invalid_request" }, { status: 400, headers }); }
      const { CryptoAccessError } = await import("@/lib/crypto/access");
      const { AccountAccessError } = await import("@/lib/licensing/accounts");
      try {
        const { cryptoAccountFor } = await import("@/lib/crypto/access.server");
        const { accountTransferStore, accountTotals } = await import("@/lib/crypto/transfers.server");
        const account = await cryptoAccountFor(request);
        const store = accountTransferStore(account);
        const r = await withdrawalLinkDebit(body, { accountId: account.accountId, find: (id) => store.find(id), debit: (input) => store.debit(input), totals: () => accountTotals(account) }, Date.now());
        return Response.json(r.body, { status: r.status, headers });
      } catch (error) {
        if (error instanceof AccountAccessError || error instanceof CryptoAccessError) {
          const conflict = error.message === "request_id_conflict";
          return Response.json({ ok: false, error: conflict ? "transfer_id_conflict" : error.message }, { status: error.status, headers });
        }
        console.error("[withdrawal-link] debit failed", error instanceof Error ? error.message : "unknown");
        return Response.json({ ok: false, error: "busy_retry" }, { status: 503, headers });
      }
    },
  } },
});
