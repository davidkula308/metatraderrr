import { z } from 'zod';
import { AccountAccessError, requireAccountMatch } from './trading/account-scope';
import { OWNER_ACCOUNT_ID } from './trading/account-scope';

export const CENTRAL_ACCESS_URL = 'https://binanceappp.lovable.app/api/public/licenses/access';
export class TenantAuthorityUnavailable extends Error {}
const identity = z.object({ subjectId: z.string().min(1).max(200), licenseId: z.uuid(), installationId: z.string().min(1).max(200) });
const accessReply = z.object({ ok: z.literal(true), allowed: z.literal(true), app: z.literal('mt5'),
  licenseId: z.uuid(), tenantId: z.uuid(), subjectId: z.string(), installationId: z.string() });
export type CentralIdentity = z.infer<typeof identity>;

/** A success flag alone is not evidence of which customer or installation was licensed. */
export function verifiedCentralReply(raw: unknown, expected: CentralIdentity) {
  const result = accessReply.safeParse(raw);
  if (!result.success) throw new AccountAccessError('central_license_denied');
  const value = result.data;
  if (value.tenantId !== value.licenseId || value.licenseId !== expected.licenseId
    || value.subjectId !== expected.subjectId || value.installationId !== expected.installationId) {
    throw new AccountAccessError('central_identity_mismatch');
  }
  return value;
}

/** Identity is supplied only by a verified local device binding / reviewed mapping, never a browser tenant ID. */
export async function resolveTenant(input: CentralIdentity) {
  const expected = identity.parse(input);
  const key = process.env['LICENSE_MT5_RELAY_KEY'];
  if (!key) throw new TenantAuthorityUnavailable('Central licensing is not configured');
  let res: Response;
  try {
    res = await fetch(CENTRAL_ACCESS_URL, { method: 'POST', redirect: 'manual',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: 'mt5', ...expected, deviceId: expected.installationId }),
      signal: AbortSignal.timeout(8000) });
  } catch { throw new TenantAuthorityUnavailable('Central licensing unavailable'); }
  if (res.status >= 500 || res.status === 429 || res.status === 401 || res.status >= 300 && res.status < 400)
    throw new TenantAuthorityUnavailable('Central licensing connection requires verification');
  if (!res.ok) throw new AccountAccessError('central_license_denied');
  return verifiedCentralReply(await res.json().catch(() => null), expected);
}

export async function tenantBinding(accountId: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data, error } = await supabaseAdmin.from('tenant_bindings').select('*').eq('account_id', accountId).maybeSingle();
  if (error) throw new TenantAuthorityUnavailable('Customer mapping unavailable');
  if (!data) throw new AccountAccessError('owner_reviewed_mapping_required');
  return data;
}

export async function authorizeAccountTenant(accountId: string, selected?: string | null, deviceId?: string) {
  const binding = await tenantBinding(accountId);
  if (accountId !== OWNER_ACCOUNT_ID) {
    let localDevice = deviceId;
    if (!localDevice) {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { data } = await supabaseAdmin.from('app_licenses').select('device_id').eq('id', accountId).maybeSingle();
      localDevice = data?.device_id ?? undefined;
    }
    if (!localDevice || binding.local_device_id !== localDevice) throw new AccountAccessError('central_installation_mismatch');
  }
  const central = await resolveTenant({ licenseId: binding.central_license_id, subjectId: binding.subject_id, installationId: binding.installation_id });
  requireAccountMatch(binding.tenant_id, central.licenseId);
  if (selected !== undefined) requireAccountMatch(selected, central.licenseId);
  return central.licenseId;
}
