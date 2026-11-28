import { initialState } from './ops';

/** Public identifier, never an authentication credential. */
export const OWNER_ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';
export const ACCOUNT_ID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export class AccountAccessError extends Error {}

export function requireAccountMatch(selected: string | null, authorized: string): string {
  if (!selected || !ACCOUNT_ID_PATTERN.test(selected)) throw new AccountAccessError('account_id_required');
  if (selected.toLowerCase() !== authorized.toLowerCase()) throw new AccountAccessError('account_access_denied');
  return authorized;
}

/** New customers never inherit the owner's money, identity, positions or configuration. */
export function freshAccountState(accountId: string, now: number) {
  const s = initialState(now);
  return { ...s, hydrated: true, deals: [], account: {
    ...s.account, name: 'Trading account', login: accountId, server: 'MT5-Simulator',
    balance: s.account.balance, deposit: s.account.deposit ?? s.account.balance, withdrawal: 0,
  } };
}
