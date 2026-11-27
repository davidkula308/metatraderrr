import { createMiddleware } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
export const attachLicense = createMiddleware({ type: 'function' }).client(async ({ next }) => {
  const { licenseHeaders } = await import('./client');
  return next({ headers: await licenseHeaders() });
});
export const requireLicense = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const { authorizeTerminal, isManager } = await import('./licensing.server');
  const { terminalCustomerAccount } = await import('@/lib/trading/customer.server');
  const request = getRequest();
  await authorizeTerminal(request);
  const { accountId, customerId } = await terminalCustomerAccount(request, await isManager(request));
  return next({ context: { accountId, customerId } });
});
