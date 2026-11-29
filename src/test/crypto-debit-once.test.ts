import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountTransferStore } from '@/lib/crypto/transfers.server';
import { initialState } from '@/lib/trading/ops';
import { toShared } from '@/lib/trading/commands';

const db = vi.hoisted(() => ({ account: null as null | { state: unknown; version: number }, transfers: [] as Array<Record<string, unknown>>, rpcCalls: 0, fail: false }));
vi.mock('@/lib/licensing/identity.server', () => ({ requireCurrentIdentity: vi.fn(async (v: unknown) => v), proofForIdentity: vi.fn() }));
vi.mock('@/lib/licensing/accounts.server', () => ({ identityAuthorityForHash: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const f: Record<string, unknown> = {};
    const q = {
      select() { return q; },
      eq(c: string, v: unknown) { f[c] = v; return q; },
      async maybeSingle() {
        if (table === 'trading_accounts') return { data: db.account, error: null };
        return { data: db.transfers.find(r => Object.entries(f).every(([k, v]) => r[k] === v)) ?? null, error: null };
      },
    };
    return q;
  },
  async rpc(_name: string, a: { p_account: string; p_expected: number; p_state: unknown; p_transfer: Record<string, unknown> }) {
    db.rpcCalls++;
    if (db.fail) return { data: null, error: { code: 'XX000', message: 'internal detail', details: null, hint: null } };
    const ex = db.transfers.find(r => r.transfer_id === a.p_transfer.transfer_id);
    if (ex) return { data: ex.account_id === a.p_account ? 'exists' : 'foreign_request', error: null };
    if (db.account!.version !== a.p_expected) return { data: 'conflict', error: null };
    db.account = { state: a.p_state, version: db.account!.version + 1 };
    db.transfers.push({ ...a.p_transfer, status: 'debited', delivery_status: 'pending', delivery_attempts: 0 });
    return { data: 'ok', error: null };
  },
} }));

const accountId = '33333333-3333-4333-8333-333333333333';
const account = { accountId, sourceAccount: '7001' } as never;
const input = { transferId: 'withdrawal_once_test', amount: 25, address: 'TMadeUpAddress', walletId: 'wallet_test' } as never;

beforeEach(() => {
  const s = initialState(Date.now());
  s.account = { ...s.account, login: 7001, balance: 100, deposit: 100, withdrawal: 0 } as typeof s.account;
  db.account = { state: toShared(s), version: 1 }; db.transfers = []; db.rpcCalls = 0; db.fail = false;
});

describe('account crypto debit', () => {
  it('the same transferId debits exactly once', async () => {
    const store = accountTransferStore(account);
    const first = await store.debit(input);
    const second = await store.debit(input);
    expect(first.kind).toBe('ok');
    expect(second.kind).toBe('exists');
    expect(db.transfers).toHaveLength(1);
    expect(db.account!.version).toBe(2);
    expect((db.account!.state as { account: { balance: number } }).account.balance).toBe(75);
  });
  it('logs the real database error but returns only the generic code', async () => {
    db.fail = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(accountTransferStore(account).debit(input)).rejects.toMatchObject({ status: 503, message: 'crypto_commit_unavailable' });
    expect(JSON.stringify(log.mock.calls)).toContain('internal detail');
    log.mockRestore();
  });
});
