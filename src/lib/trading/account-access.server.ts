import { AccountAccessError, requireAccountMatch } from './account-scope';
import { authorizeAccountTenant, TenantAuthorityUnavailable } from '@/lib/tenant.server';
import { brokerAuthorized } from './broker-feed.server';
import { verifyConnectionToken, type ConnectionScope } from './account-token.server';

type Access = ConnectionScope;

/** Service credentials identify the app, never a customer or an implicit owner account. */
async function verifyService(request: Request, access: Access) {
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
  if (!request.headers.get('x-customer-id')) throw new AccountAccessError('customer_required');
  const selected = request.headers.get('x-account-id');
  const raw = request.headers.get('x-app-license');
  if (!raw || raw.length > 3000) throw new AccountAccessError('invalid_device_proof');
  try {
    const { verifyLicense } = await import('@/lib/licensing/licensing.server');
    const verified = await verifyLicense(JSON.parse(raw), access === 'remote' ? 'remote' : 'broker');
    if (selected) requireAccountMatch(selected, verified.accountId);
    await (await import('@/lib/licensing/customer.server')).requireAccountCustomer(verified.accountId, request.headers.get('x-customer-id'));
    await authorizeAccountTenant(verified.accountId, request.headers.get('x-ecosystem-tenant'), verified.deviceId);
    return verified;
  } catch (error) {
    if (error instanceof AccountAccessError || error instanceof TenantAuthorityUnavailable) throw error;
    throw new AccountAccessError('invalid_device_proof');
  }
}

export async function authorizeConnectedAccount(request: Request, access: Access): Promise<string> {
  if (request.headers.has('x-app-license')) return (await authorizeConnectionProof(request, access)).accountId;
  await verifyService(request, access);
  if (!request.headers.get('x-customer-id')) throw new AccountAccessError('customer_required');
  const tenantId = request.headers.get('x-ecosystem-tenant');
  if (!tenantId) throw new AccountAccessError('ecosystem_tenant_required');
  let selected = request.headers.get('x-account-id');
  if (!selected) {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data } = await supabaseAdmin.from('tenant_bindings').select('account_id').eq('tenant_id', tenantId).maybeSingle();
    selected = data?.account_id ?? null;
  }
  const token = request.headers.get('x-account-token');
  if (!token) throw new AccountAccessError('account_token_required');
  const accountId = await verifyConnectionToken(selected, token, access);
  await (await import('@/lib/licensing/customer.server')).requireAccountCustomer(accountId, request.headers.get('x-customer-id'));
  await authorizeAccountTenant(accountId, tenantId);
  return accountId;
}

export function accountAuthorizationFailure(error: unknown) {
  if (error instanceof TenantAuthorityUnavailable) return { status: 503, body: { ok: false, error: 'central_licensing_unavailable' } };
  const reason = error instanceof Error ? error.message : 'invalid_device_proof';
  const status = ['customer_id_mismatch', 'customer_required', 'ecosystem_tenant_required', 'owner_reviewed_mapping_required', 'account_access_denied', 'central_identity_mismatch', 'central_installation_mismatch', 'central_license_denied'].includes(reason) ? 403 : 401;
  return { status, body: { ok: false, error: reason } };
}
