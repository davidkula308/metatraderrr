import { AccountAccessError, OWNER_ACCOUNT_ID, requireAccountMatch } from './account-scope';
import { brokerAuthorized } from './broker-feed.server';
import { verifyConnectionToken, type ConnectionScope } from './account-token.server';

type Access = ConnectionScope;

/** Service secrets grant only the owner's integration. Customer access additionally proves their license/device. */
export async function verifyService(request: Request, access: Access) {
  const keys = access === 'remote' ? [process.env['REMOTE_CONTROL_KEY']]
    : access === 'crypto-read' ? [process.env['BINANCEE_LINK_KEY']]
    : access === 'broker-write' ? [process.env['BROKER_KEY']]
    : [process.env['BROKER_KEY'], process.env['BINANCEE_SIMULATOR_READ_KEY']];
  let allowed = false;
  for (const key of keys) if (await brokerAuthorized(request, key)) { allowed = true; break; }
  if (!allowed) throw new AccountAccessError('unauthorized');
}

export async function authorizeConnectionProof(request: Request, access: Access) {
  await verifyService(request, access);
  const selected = request.headers.get('x-account-id');
  const raw = request.headers.get('x-app-license');
  if (!raw || raw.length > 3000) throw new AccountAccessError('invalid_device_proof');
  try {
    const { verifyLicense } = await import('@/lib/licensing/licensing.server');
    const verified = await verifyLicense(JSON.parse(raw), access === 'remote' ? 'remote' : 'broker');
    requireAccountMatch(selected, verified.accountId);
    return verified;
  } catch (error) {
    if (error instanceof AccountAccessError) throw error;
    throw new AccountAccessError('invalid_device_proof');
  }
}

export async function authorizeConnectedAccount(request: Request, access: Access): Promise<string> {
  if (request.headers.has('x-app-license')) return (await authorizeConnectionProof(request, access)).accountId;
  await verifyService(request, access);
  const selected = request.headers.get('x-account-id');
  const token = request.headers.get('x-account-token');
  if (token) return verifyConnectionToken(selected, token, access);
  return requireAccountMatch(selected, OWNER_ACCOUNT_ID);
}
