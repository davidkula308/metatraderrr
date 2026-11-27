import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { toShared } from './commands';
import { OWNER_ACCOUNT_ID, freshAccountState } from './account-scope';
import { CustomerError, OWNER_CUSTOMER_ID, customerAccountId, readCustomerId } from './customer';
import { verifyService } from './account-access.server';
import type { ConnectionScope } from './account-token.server';

export type CustomerAccount = { customerId: string; accountId: string };

/** Same defaults as every new account; the Customer ID is recorded so receipts can name it. */
export function freshCustomerState(customerId: string, accountId: string, now: number) {
  const s = freshAccountState(accountId, now);
  return { ...s, account: { ...s.account, login: customerId, customerId } };
}

/** Creates the customer's account the first time its Customer ID is seen; never touches an existing one. */
export async function resolveCustomerAccount(customerId: string): Promise<CustomerAccount> {
  const accountId = await customerAccountId(customerId);
  if (accountId === OWNER_ACCOUNT_ID) return { customerId, accountId };
  const { data, error } = await supabaseAdmin.from('trading_accounts').select('id').eq('id', accountId).maybeSingle();
  if (error) throw new Error('Could not load customer account');
  if (!data) {
    const state = toShared(freshCustomerState(customerId, accountId, Date.now()));
    const { error: insertError } = await supabaseAdmin.from('trading_accounts')
      .upsert({ id: accountId, license_id: null, state: state as unknown as Json, version: 1 }, { onConflict: 'id', ignoreDuplicates: true });
    if (insertError) throw new Error('Could not create customer account');
  }
  return { customerId, accountId };
}

/** Service credential first (401), then the Customer ID selects exactly one account (400 customer_required). */
export async function authorizeCustomerRequest(request: Request, access: ConnectionScope, body?: unknown): Promise<CustomerAccount> {
  const customerId = readCustomerId(request, body);
  await verifyService(request, access);
  return resolveCustomerAccount(customerId);
}

/** Reads a JSON body without consuming the original request, so later handlers can still parse it. */
export async function peekJsonBody(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  try { return JSON.parse((await request.clone().text()).slice(0, 20_000)); } catch { return undefined; }
}

/** Maps an authorization failure to the API reply: missing Customer ID is 400, bad credentials are 401. */
export function customerFailure(error: unknown, headers: HeadersInit = {}): Response {
  if (error instanceof CustomerError) return Response.json({ ok: false, error: 'customer_required' }, { status: 400, headers });
  return Response.json({ ok: false, error: 'Account authorization required' }, { status: 401, headers });
}

/**
 * App sessions: the license proves the device may use the terminal, the Customer ID picks the account.
 * OWNER-MAIN is reserved for the signed-in manager so a licensed device cannot open the owner's funds.
 */
export async function terminalCustomerAccount(request: Request, isManager: boolean): Promise<CustomerAccount> {
  const customerId = readCustomerId(request);
  if (customerId === OWNER_CUSTOMER_ID && !isManager) throw new CustomerError('customer_reserved');
  return resolveCustomerAccount(customerId);
}
