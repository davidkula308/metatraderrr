import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/public/account-identity/verify')({
  server: { handlers: { POST: async ({ request }) => {
    const { verifyAccountIdentity } = await import('@/lib/licensing/identity.server');
    return verifyAccountIdentity(request);
  } } },
});