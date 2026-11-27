import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OWNER_ACCOUNT_ID, freshAccountState, requireAccountMatch } from '@/lib/trading/account-scope';
import { toShared, type SharedState } from '@/lib/trading/commands';

const store = vi.hoisted(() => ({
  states: new Map<string, { state: SharedState; version: number }>(),
  logs: [] as { id: number; account_id: string; kind: string; data: unknown }[],
}));
const A = '10000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';
const proofVerifier = vi.hoisted(() => vi.fn());
vi.mock('@/lib/licensing/licensing.server', () => ({ verifyLicense: proofVerifier }));
// These tests exercise storage/commands; central relay identity and denial paths are tested in central-tenants.test.ts.
vi.mock('@/lib/tenant.server', () => ({
  TenantAuthorityUnavailable: class extends Error {},
  tenantBinding: async (accountId: string) => ({ account_id: accountId, tenant_id: accountId }),
  authorizeAccountTenant: async (accountId: string, selected?: string | null) => selected === undefined ? accountId : requireAccountMatch(selected, accountId),
}));
vi.mock('@/lib/market/market.server', () => ({ fetchQuotes: async () => [{ symbol: 'XAUUSD', price: 3000, prevClose: 3000, high: 3010, low: 2990 }] }));
vi.mock('@/integrations/supabase/client.server', () => {
  class Query {
    filters = new Map<string, unknown>();
    lower = 0;
    constructor(private table: string) {}
    select() { return this; }
    eq(key: string, value: unknown) { this.filters.set(key, value); return this; }
    gt(_key: string, value: number) { this.lower = value; return this; }
    order() { return this; }
    limit() { return this; }
    range() { return this; }
    async maybeSingle() {
      const id = this.table === 'terminal' ? OWNER_ACCOUNT_ID : String(this.filters.get('id'));
      return { data: store.states.get(id) ?? null, error: null };
    }
    async then(resolve: (value: { data: typeof store.logs; error: null }) => unknown) {
      const account = this.table === 'terminal_log' ? OWNER_ACCOUNT_ID : this.filters.get('account_id');
      const data = store.logs.filter(row => row.account_id === account && row.id > this.lower);
      return resolve({ data, error: null });
    }
  }
  return { supabaseAdmin: {
    from: (table: string) => new Query(table),
    rpc: async (name: string, p: { p_account: string; p_expected: number; p_state: SharedState; p_logs: { kind: string; data: unknown }[]; p_reset: boolean }) => {
      if (name !== 'account_terminal_commit') throw new Error('Unexpected unscoped RPC');
      const existing = store.states.get(p.p_account);
      if ((existing?.version ?? 0) !== p.p_expected) return { data: -1, error: null };
      const version = p.p_expected + 1;
      store.states.set(p.p_account, { state: structuredClone(p.p_state), version });
      if (p.p_reset) store.logs = store.logs.filter(row => row.account_id !== p.p_account);
      for (const log of p.p_logs) store.logs.push({ ...log, id: (store.logs.at(-1)?.id ?? 0) + 1, account_id: p.p_account });
      return { data: version, error: null };
    },
  } };
});
import { runCycle } from '@/lib/trading/terminal.server';
import { authorizeConnectedAccount } from '@/lib/trading/account-access.server';

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  store.states.clear(); store.logs = [];
  proofVerifier.mockReset();
  vi.stubEnv('BROKER_KEY', 'test-broker-credential');
  vi.stubEnv('BINANCEE_SIMULATOR_READ_KEY', 'test-read-credential');
  vi.stubEnv('REMOTE_CONTROL_KEY', 'test-remote-credential');
});

const request = (accountId?: string, proof?: object, key = 'test-broker-credential') => new Request('https://example.test/api/public/broker', {
  headers: { Authorization: `Bearer ${key}`, ...(accountId ? { 'X-Account-Id': accountId, 'X-Ecosystem-Tenant': accountId } : {}), ...(proof ? { 'X-App-License': JSON.stringify(proof) } : {}) },
});

describe('account access rules', () => {
  it('a public account ID alone never authenticates a caller', async () => {
    await expect(authorizeConnectedAccount(request(A, undefined, 'wrong'), 'broker-read')).rejects.toThrow('unauthorized');
  });
  it('missing account selection never falls back to owner data', async () => {
    await expect(authorizeConnectedAccount(request(), 'broker-read')).rejects.toThrow('ecosystem_tenant_required');
  });
  it('service credentials cannot access even the owner without a scoped proof or token', async () => {
    await expect(authorizeConnectedAccount(request(OWNER_ACCOUNT_ID), 'broker-read')).rejects.toThrow('account_token_required');
    await expect(authorizeConnectedAccount(request(A), 'broker-read')).rejects.toThrow('account_token_required');
  });
  it('a licensed request cannot select another license account or the owner', async () => {
    proofVerifier.mockResolvedValue({ accountId: A });
    expect(await authorizeConnectedAccount(request(A, { id: A }), 'broker-read')).toBe(A);
    await expect(authorizeConnectedAccount(request(B, { id: A }), 'broker-write')).rejects.toThrow('account_access_denied');
    await expect(authorizeConnectedAccount(request(OWNER_ACCOUNT_ID, { id: A }), 'broker-read')).rejects.toThrow('account_access_denied');
  });
  it('invalid, expired and suspended device proofs never authorize access', async () => {
    proofVerifier.mockRejectedValue(new Error('License suspended'));
    await expect(authorizeConnectedAccount(request(A, { id: A }), 'broker-read')).rejects.toThrow('invalid_device_proof');
  });
  it('the Binancee read-only credential cannot close, deposit or withdraw', async () => {
    proofVerifier.mockResolvedValue({ accountId: A });
    expect(await authorizeConnectedAccount(request(A, { id: A }, 'test-read-credential'), 'broker-read')).toBe(A);
    await expect(authorizeConnectedAccount(request(OWNER_ACCOUNT_ID, undefined, 'test-read-credential'), 'broker-write')).rejects.toThrow('unauthorized');
  });
  it('account matching rejects malformed IDs', () => expect(() => requireAccountMatch('1', A)).toThrow('account_id_required'));
});

describe('independent server accounts', () => {
  it('new accounts do not inherit owner balance, positions, identity or settings', async () => {
    const owner = freshAccountState(OWNER_ACCOUNT_ID, Date.now());
    owner.account.balance = 7555.33; owner.account.name = 'Existing owner'; owner.admin.trades = 99;
    store.states.set(OWNER_ACCOUNT_ID, { state: toShared(owner), version: 7 });
    const first = await runCycle({ accountId: A });
    expect(first.shared.account).toMatchObject({ balance: 0, deposit: 0, withdrawal: 0, name: 'Trading account', login: A });
    expect(first.shared.positions).toEqual([]);
    expect(first.shared.admin.trades).toBe(6);
    expect(store.states.get(OWNER_ACCOUNT_ID)?.state.account.balance).toBe(7555.33);
  });
  it('depositing 100 in A leaves B at zero and returns only A history', async () => {
    await runCycle({ accountId: B });
    const a = await runCycle({ accountId: A, cmd: { t: 'setDeposit', value: 100 } });
    const b = await runCycle({ accountId: B });
    expect(a.shared.account.balance).toBe(100);
    expect(b.shared.account.balance).toBe(0);
    expect(a.logs.some(row => row.kind === 'deal')).toBe(true);
    expect(b.logs).toEqual([]);
    expect(a.accountId).toBe(A);
    expect(b.accountId).toBe(B);
  });
  it('settings and remote commands update only the addressed account', async () => {
    await runCycle({ accountId: A, cmd: { t: 'admin', patch: { trades: 2, lot: 1.25 } } });
    await runCycle({ accountId: B, remoteConfig: { historyDeposit: 3000, lot: 0.05, version: 1 } });
    const a = await runCycle({ accountId: A });
    const b = await runCycle({ accountId: B });
    expect(a.shared.admin).toMatchObject({ trades: 2, lot: 1.25 });
    expect(a.shared.account.deposit).toBe(0);
    expect(b.shared.account.deposit).toBe(3000);
    expect(b.shared.admin.lot).not.toBe(1.25);
  });
  it('a foreign ticket cannot close another account position', async () => {
    await runCycle({ accountId: A, cmd: { t: 'setDeposit', value: 3000 } });
    const opened = await runCycle({ accountId: A, cmd: { t: 'open', symbol: 'XAUUSD', side: 'buy', volume: 0.01 } });
    const ticket = opened.shared.positions[0]?.ticket;
    if (ticket === undefined) throw new Error('Position did not open');
    await runCycle({ accountId: B, cmd: { t: 'close', tickets: [ticket] } });
    expect(store.states.get(A)?.state.positions).toHaveLength(1);
    expect(store.states.get(B)?.state.positions).toHaveLength(0);
  });
  it('the same deposit request UUID is idempotent separately for each account', async () => {
    const cmd = { t: 'brokerDeposit' as const, amount: 100, requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
    await runCycle({ accountId: A, cmd }); await runCycle({ accountId: A, cmd });
    await runCycle({ accountId: B, cmd });
    expect(store.states.get(A)?.state.account.balance).toBe(100);
    expect(store.states.get(B)?.state.account.balance).toBe(100);
  });
  it('resetting one account does not delete the other account history or change its balance', async () => {
    await runCycle({ accountId: A, cmd: { t: 'setDeposit', value: 3000 } });
    await runCycle({ accountId: B, cmd: { t: 'setDeposit', value: 2000 } });
    const before = store.logs.filter(row => row.account_id === B);
    await runCycle({ accountId: A, cmd: { t: 'reset', value: 100 } });
    expect(store.states.get(A)?.state.account.balance).toBe(100);
    expect(store.states.get(B)?.state.account.balance).toBe(2000);
    expect(store.logs.filter(row => row.account_id === B)).toEqual(before);
  });
});
