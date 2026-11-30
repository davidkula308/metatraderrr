import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { hex, sha } from './crypto';
import { decryptLicenseKey, encryptLicenseKey } from './key-vault.server';

/** Called only after fresh device/license verification. Never rotate another installation's token. */
export async function installationConnection(access: { accountId: string; deviceId: string | null; licenseVersion: number; app: string }, scope: 'remote' | 'broker-write' | 'crypto-read') {
  if (!access.deviceId) throw new Error('Registered device required');
  const context = `connection:${access.accountId}:${scope}:${access.deviceId}:${access.licenseVersion}`;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const saved = await db.from('account_installation_connections').upsert({
    account_id: access.accountId, scope, proof_app: access.app, device_id: access.deviceId,
    license_version: access.licenseVersion, token_hash: await sha(token),
    encrypted_token: await encryptLicenseKey(token, context),
  }, { onConflict: 'account_id,scope,device_id,license_version', ignoreDuplicates: true });
  if (saved.error) throw new Error('Could not register customer connection');
  // Concurrent requests and retries read the winner of the unique insert.
  const stored = await db.from('account_installation_connections').select('encrypted_token')
    .eq('account_id', access.accountId).eq('scope', scope).eq('device_id', access.deviceId)
    .eq('license_version', access.licenseVersion).single();
  if (stored.error || !stored.data) throw new Error('Could not load customer connection');
  return decryptLicenseKey(stored.data.encrypted_token, context);
}