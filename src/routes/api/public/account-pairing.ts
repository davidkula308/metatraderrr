import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/public/account-pairing')({
  server: { handlers: {
    POST: async ({ request }) => {
      const headers = { 'Cache-Control': 'no-store' };
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) return Response.json({ ok: false }, { status: 403, headers });
      const text = await request.text();
      if (text.length > 1000) return Response.json({ ok: false }, { status: 413, headers });
      let body: unknown;
      try { body = JSON.parse(text); } catch { return Response.json({ ok: false, error: 'invalid_link_request' }, { status: 400, headers }); }
      const { redeemPairing } = await import('@/lib/licensing/pairing.server');
      return redeemPairing(request, body);
    },
  } },
});
