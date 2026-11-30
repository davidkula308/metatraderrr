import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { sha } from './crypto';
import { AccountAccessError, assertAccountConnection } from './accounts';
import type { IdentityAuthority } from './identity-proof';

/** A service key is not a customer identity. Resolve only a registered account token. */
export async function connectedAccount(request: Request, scopes: readonly string[]): Promise<string> {
  const token = request.headers.get('x-account-token');
  if (!token || token.length < 16 || token.length > 256) throw new AccountAccessError(401, 'customer_connection_required');
  return (await accountConnectionByHash(await sha(token), scopes)).account_id;
}

/** Re-check durable connection/license authority on every proof verification and receipt. */
export async function accountConnectionByHash(hash: string, scopes: readonly string[]) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new AccountAccessError(401, 'customer_connection_required');
  let connection = await db.from('account_connections').select('account_id,scope,proof_app,license_version,token_hash').eq('token_hash', hash).maybeSingle();
  if (!connection.error && !connection.data) connection = await db.from('account_pairing_connections').select('account_id,scope,proof_app,license_version,token_hash').eq('token_hash', hash).maybeSingle();
  if (!connection.error && !connection.data) connection = await db.from('account_installation_connections').select('account_id,scope,proof_app,license_version,token_hash').eq('token_hash', hash).maybeSingle();
  if (connection.error) throw new AccountAccessError(503, 'customer_service_unavailable');
  if (!connection.data) throw new AccountAccessError(401, 'customer_connection_required');
  const license = await db.from('app_licenses').select('status,apps,expires_at,device_id,account_access_version').eq('id', connection.data.account_id).maybeSingle();
  if (license.error) throw new AccountAccessError(503, 'customer_service_unavailable');
  assertAccountConnection(connection.data, license.data, scopes, Date.now());
  return connection.data;
}

export async function identityAuthorityForHash(hash: string, scopes: readonly string[], app: IdentityAuthority['app']): Promise<IdentityAuthority> {
  const connection = await accountConnectionByHash(hash, scopes);
  const row = await db.from('trading_accounts').select('state').eq('id', connection.account_id).maybeSingle();
  if (row.error || !row.data) throw new AccountAccessError(503, 'customer_account_unavailable');
  const state = row.data.state as { account?: { login?: unknown } } | null;
  const login = state?.account?.login;
  if (typeof login !== 'string' || !login.length || login.length > 128) throw new AccountAccessError(503, 'customer_account_unavailable');
  if (connection.scope !== 'broker-read' && connection.scope !== 'broker-write' && connection.scope !== 'crypto-read') throw new AccountAccessError(403, 'customer_scope_denied');
  return { environmentId: connection.account_id, sourceAccount: login, scope: connection.scope, app, connectionHash: connection.token_hash, licenseVersion: connection.license_version };
}

export async function connectedIdentity(request: Request, scopes: readonly string[], app: IdentityAuthority['app']) {
  const token = request.headers.get('x-account-token');
  if (!token || token.length < 16 || token.length > 256) throw new AccountAccessError(401, 'customer_connection_required');
  return identityAuthorityForHash(await sha(token), scopes, app);
}