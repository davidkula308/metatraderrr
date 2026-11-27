import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sha, hex } from '@/lib/licensing/crypto';
import { licenseError } from '@/lib/licensing/rules';
import { AccountAccessError, requireAccountMatch } from './account-scope';

export type ConnectionScope = 'broker-read' | 'broker-write' | 'remote' | 'crypto-read';

export async function verifyConnectionToken(selected: string | null, token: string, scope: ConnectionScope): Promise<string> {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new AccountAccessError('invalid_account_token');
  const accountId = requireAccountMatch(selected, selected ?? '');
  const scopes = scope === 'broker-read' ? ['broker-read', 'broker-write'] : [scope];
  const { data: connection, error } = await supabaseAdmin.from('account_connections')
    .select('account_id,license_version,proof_app').eq('account_id', accountId).eq('token_hash', await sha(token)).in('scope', scopes).maybeSingle();
  if (error || !connection) throw new AccountAccessError('invalid_account_token');
  const { data: license, error: licenseFailure } = await supabaseAdmin.from('app_licenses')
    .select('status,apps,expires_at,device_id,account_access_version').eq('id', accountId).maybeSingle();
  if (licenseFailure || !license || !license.device_id || license.account_access_version !== connection.license_version
    || licenseError(license, license.device_id, connection.proof_app, Date.now())) throw new AccountAccessError('invalid_account_token');
  return accountId;
}

/** Called only after a fresh device proof and the service key have authorized this exact account/scope. */
export async function issueConnectionToken(accountId: string, scope: ConnectionScope, proofApp: string, expected: { licenseVersion: number; deviceId: string }) {
  const requiredApp = scope === 'remote' ? 'remote' : 'broker';
  const { data: license, error } = await supabaseAdmin.from('app_licenses').select('account_access_version,device_id,status,apps,expires_at').eq('id', accountId).eq('account_access_version', expected.licenseVersion).eq('device_id', expected.deviceId).single();
  if (error || !license || !license.device_id || proofApp !== requiredApp
    || licenseError(license, expected.deviceId, requiredApp, Date.now())) throw new AccountAccessError('invalid_license');
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const { error: saveError } = await supabaseAdmin.from('account_connections').upsert({
    account_id: accountId, scope, token_hash: await sha(token), license_version: license.account_access_version,
    proof_app: proofApp, created_at: new Date().toISOString(),
  }, { onConflict: 'account_id,scope' });
  if (saveError) throw new Error('Could not save account connection');
  return { accountId, scope, token };
}
