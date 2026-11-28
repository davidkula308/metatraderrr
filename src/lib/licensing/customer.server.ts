import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { requireCustomer } from './customer';
export async function customerForAccount(accountId: string) {
  const { data, error } = await db.from('customer_labels').select('customer_id').eq('account_id', accountId).single();
  if (error || !data) throw new Error('customer_required');
  return data.customer_id;
}
export async function requireAccountCustomer(accountId: string, selected: unknown) {
  return requireCustomer(selected, await customerForAccount(accountId));
}
export async function customerApps(accountId: string) {
  const { data, error } = await db.from('customer_app_devices').select('app').eq('account_id', accountId);
  if (error) throw new Error('Could not check linked apps');
  return (data ?? []).map(row => row.app);
}
