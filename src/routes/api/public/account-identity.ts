import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/public/account-identity')({
  server: { handlers: { GET: async ({ request }) => {
    const { issueAccountIdentity } = await import('@/lib/licensing/identity.server');
    return issueAccountIdentity(request);
  } } },
});