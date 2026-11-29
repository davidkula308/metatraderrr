import { createMiddleware } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
export const attachLicense = createMiddleware({ type: 'function' }).client(async ({ next }) => {
  const { licenseHeaders } = await import('./client');
  return next({ headers: await licenseHeaders() });
});
export const requireLicense = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const { authorizeTerminal } = await import('./licensing.server');
  const accountId = await authorizeTerminal(getRequest());
  return next({ context: { accountId } });
});
