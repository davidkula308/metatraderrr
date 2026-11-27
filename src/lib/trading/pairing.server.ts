import { z } from 'zod';
import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { sha, hex } from '@/lib/licensing/crypto';
import { verifyLicense } from '@/lib/licensing/licensing.server';
import { issueConnectionToken } from './account-token.server';
import { brokerAuthorized } from './broker-feed.server';
import { AccountAccessError } from './account-scope';
import { authorizeAccountTenant } from '@/lib/tenant.server';
import { requireAccountMatch } from './account-scope';
import { PAIRING_LIFETIME_MS, PAIRING_TARGETS, pairingApp, pairingScopes, requirePairingLicense, type PairingTarget } from './pairing-rules';

const claimed = z.object({ accountId: z.uuid(), licenseVersion: z.number().int(), deviceId: z.string() });
export const redeemPairingInput = z.object({ target: z.enum(PAIRING_TARGETS), code: z.string().regex(/^MT5-LINK-[A-F0-9]{32}$/) });

export async function createPairing(rawProof: unknown, target: PairingTarget) {
  const verified = await verifyLicense(rawProof, 'simulator');
  const tenantId = await authorizeAccountTenant(verified.accountId, undefined, verified.deviceId);
  const { data: license, error } = await db.from('app_licenses')
    .select('status,apps,expires_at,device_id,account_access_version').eq('id', verified.accountId).single();
  if (error || !license) throw new AccountAccessError('invalid_pairing_license');
  requirePairingLicense(license, target, verified.licenseVersion, Date.now());
  const code = `MT5-LINK-${hex(crypto.getRandomValues(new Uint8Array(16)).buffer).toUpperCase()}`;
  const expiresAt = new Date(Date.now() + PAIRING_LIFETIME_MS).toISOString();
  // One live code per customer and destination. Replacing a code does not affect existing financial data.
  const cleared = await db.from('account_pairings').delete().eq('account_id', verified.accountId).eq('target', target);
  if (cleared.error) throw new Error('Could not create app link');
  const saved = await db.from('account_pairings').insert({ code_hash: await sha(code), account_id: verified.accountId, target, license_version: verified.licenseVersion, expires_at: expiresAt });
  if (saved.error) throw new Error('Could not create app link');
  return { accountId: verified.accountId, tenantId, target, code, expiresAt };
}

export async function redeemPairing(request: Request, data: z.infer<typeof redeemPairingInput>) {
  const key = data.target === 'exness' ? process.env['BROKER_KEY'] : data.target === 'remote' ? process.env['REMOTE_CONTROL_KEY'] : process.env['BINANCEE_SIMULATOR_READ_KEY'];
  if (!await brokerAuthorized(request, key)) throw new AccountAccessError('unauthorized');
  // Binancee must also prove that it is the registered receipt integration.
  if (data.target === 'binancee') {
    const linkRequest = new Request(request.url, { headers: { Authorization: `Bearer ${request.headers.get('x-binancee-link-key') ?? ''}` } });
    if (!await brokerAuthorized(linkRequest, process.env['BINANCEE_LINK_KEY'])) throw new AccountAccessError('unauthorized');
  }
  const { data: allowed, error: limitError } = await db.rpc('license_rate_allow', { p_bucket: `pairing:${await sha(request.headers.get('cf-connecting-ip') || 'server')}`, p_limit: 30 });
  if (limitError || !allowed) throw new AccountAccessError('pairing_rate_limited');
  const { data: value, error } = await db.rpc('account_pairing_claim', { p_hash: await sha(data.code), p_target: data.target });
  const parsed = claimed.safeParse(value);
  if (error || !parsed.success) throw new AccountAccessError('invalid_or_expired_link_code');
  const account = parsed.data;
  const tenantId = await authorizeAccountTenant(account.accountId, undefined, account.deviceId);
  requireAccountMatch(request.headers.get('x-ecosystem-tenant'), tenantId);
  const connections = [];
  for (const scope of pairingScopes(data.target)) {
    const issued = await issueConnectionToken(account.accountId, scope, pairingApp(data.target), account);
    connections.push({ scope: issued.scope, token: issued.token });
  }
  return { ok: true, accountId: account.accountId, tenantId, target: data.target, connections };
}