import { z } from 'zod';
import { AccountAccessError, requireAccountMatch } from './trading/account-scope';
import { OWNER_ACCOUNT_ID } from './trading/account-scope';

export const CENTRAL_ACCESS_URL = 'https://binanceappp.lovable.app/api/public/licenses/access';
export class TenantAuthorityUnavailable extends Error {}
const identity = z.object({ subjectId: z.uuid(), licenseId: z.uuid(), installationId: z.string().regex(/^DEV-[0-9A-F]{32}$/) });
const accessReply = z.object({ ok: z.literal(true), reason: z.null().optional(), expiresAt: z.string().nullable().optional(), tenantId: z.uuid() });
export type CentralIdentity = z.infer<typeof identity>;
export type CentralAction = 'check' | 'activate';

/** Binance's contract returns only the tenant; it must equal the reviewed central license UUID. */
export function verifiedCentralReply(raw: unknown, expected: CentralIdentity) {
  const result = accessReply.safeParse(raw);
  if (!result.success) throw new AccountAccessError('central_license_denied');
  if (result.data.tenantId !== expected.licenseId) throw new AccountAccessError('central_identity_mismatch');
  return { tenantId: result.data.tenantId, licenseId: result.data.tenantId, subjectId: expected.subjectId,
    installationId: expected.installationId, expiresAt: result.data.expiresAt ?? null };
}

/** Server-side call to Binance's license authority. 400/401/503 and any ok:false are denials. */
export async function centralAccess(body: { action: CentralAction; subject: string; deviceId: string; key?: string }) {
  const key = process.env['LICENSE_MT5_RELAY_KEY'];
  if (!key) throw new TenantAuthorityUnavailable('Central licensing is not configured');
  let res: Response;
  try {
    res = await fetch(CENTRAL_ACCESS_URL, { method: 'POST', redirect: 'manual',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: body.action, app: 'mt5', subject: body.subject, deviceId: body.deviceId,
        ...(body.action === 'activate' ? { key: body.key } : {}) }),
      signal: AbortSignal.timeout(8000) });
  } catch { throw new TenantAuthorityUnavailable('Central licensing unavailable'); }
  if (res.status === 400 || res.status === 401 || res.status === 503 || !res.ok) throw new AccountAccessError('central_license_denied');
  return res.json().catch(() => null) as Promise<unknown>;
}

/** Identity is supplied only by a verified local device binding / reviewed mapping, never a browser tenant ID. */
export async function resolveTenant(input: CentralIdentity) {
  const expected = identity.parse(input);
  const raw = await centralAccess({ action: 'check', subject: expected.subjectId, deviceId: expected.installationId });
  return verifiedCentralReply(raw, expected);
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
