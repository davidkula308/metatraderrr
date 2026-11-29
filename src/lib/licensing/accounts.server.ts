import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { sha } from './crypto';
import { AccountAccessError, assertAccountConnection } from './accounts';

/** A service key is not a customer identity. Resolve only a registered account token. */
export async function connectedAccount(request: Request, scopes: readonly string[]): Promise<string> {
  const token = request.headers.get('x-account-token');
  if (!token || token.length < 16 || token.length > 256) throw new AccountAccessError(401, 'customer_connection_required');
  const connection = await db.from('account_connections').select('account_id,scope,proof_app,license_version').eq('token_hash', await sha(token)).maybeSingle();
  if (connection.error) throw new AccountAccessError(503, 'customer_service_unavailable');
  if (!connection.data) throw new AccountAccessError(401, 'customer_connection_required');
  const license = await db.from('app_licenses').select('status,apps,expires_at,device_id,account_access_version').eq('id', connection.data.account_id).maybeSingle();
  if (license.error) throw new AccountAccessError(503, 'customer_service_unavailable');
  assertAccountConnection(connection.data, license.data, scopes, Date.now());
  return connection.data.account_id;
}