import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/public/account-pairing')({
  server: { handlers: {
    POST: async ({ request }) => {
      const headers = { 'Cache-Control': 'no-store' };
      // Only connected app servers exchange codes; do not permit cross-origin browser access.
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) return Response.json({ ok: false }, { status: 403, headers });
      const text = await request.text();
      if (text.length > 1000) return Response.json({ ok: false }, { status: 413, headers });
      const { redeemPairing, redeemPairingInput } = await import('@/lib/trading/pairing.server');
      let value: unknown;
      try { value = JSON.parse(text); } catch { return Response.json({ ok: false, error: 'Invalid link request' }, { status: 400, headers }); }
      const parsed = redeemPairingInput.safeParse(value);
      if (!parsed.success) return Response.json({ ok: false, error: 'Invalid link request' }, { status: 400, headers });
      try { return Response.json(await redeemPairing(request, parsed.data), { headers }); }
      catch { return Response.json({ ok: false, error: 'Link refused. Generate a new MT5 code and check the app connection.' }, { status: 401, headers }); }
    },
  } },
});