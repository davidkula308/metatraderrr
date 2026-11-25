import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/api/public/licensing')({
  server: { handlers: { POST: async ({ request }) => {
    const { handleLicensing } = await import('@/lib/licensing/licensing.server');
    return handleLicensing(request);
  } } },
});
