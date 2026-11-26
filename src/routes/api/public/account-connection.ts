import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
const input = z.object({ scope: z.enum(['broker-read', 'broker-write', 'remote', 'crypto-read']) });
const proofApp = z.object({ app: z.enum(['simulator', 'remote', 'broker']) });

export const Route = createFileRoute('/api/public/account-connection')({
  server: { handlers: {
    POST: async ({ request }) => {
      const headers = { 'Cache-Control': 'no-store' };
      // Tokens are exchanged by server proxies, not exposed through cross-origin browser requests.
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) return Response.json({ ok: false }, { status: 403, headers });
      const text = await request.text();
      if (text.length > 2000) return Response.json({ ok: false }, { status: 413, headers });
      let scope: z.infer<typeof input>['scope'], app: z.infer<typeof proofApp>['app'];
      try {
        scope = input.parse(JSON.parse(text)).scope;
        app = proofApp.parse(JSON.parse(request.headers.get('x-app-license') ?? '')).app;
      } catch { return Response.json({ ok: false, error: 'A fresh device proof and connection scope are required' }, { status: 400, headers }); }
      try {
        const { authorizeConnectionProof } = await import('@/lib/trading/account-access.server');
        const verified = await authorizeConnectionProof(request, scope);
        const { issueConnectionToken } = await import('@/lib/trading/account-token.server');
        return Response.json({ ok: true, ...await issueConnectionToken(verified.accountId, scope, app, verified) }, { headers });
      } catch { return Response.json({ ok: false, error: 'Account authorization required' }, { status: 401, headers }); }
    },
  } },
});
