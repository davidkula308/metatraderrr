import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountAccessError, assertAccountConnection, connectionScope } from '@/lib/licensing/accounts';
import { initialState } from '@/lib/trading/ops';
import { collectLogs, toShared } from '@/lib/trading/commands';
import type { SharedState, LogRow } from '@/lib/trading/commands';

const store = vi.hoisted(() => ({ rows: new Map<string, { state: unknown; version: number }>(), logs: [] as { id: number; account_id: string; kind: string; data: unknown }[] }));
vi.mock('@/lib/market/market.server', () => ({ fetchQuotes: async () => [{ symbol: 'XAUUSD', price: 3620, prevClose: 3620, high: 3630, low: 3610 }] }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    let account = ''; let since = 0;
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { if (key === 'id' || key === 'account_id') account = String(value); return query; },
      gt: (_key: string, value: number) => { since = value; return query; },
      order: () => query,
      limit: async () => ({ data: store.logs.filter(row => row.account_id === account && row.id > since), error: null }),
      maybeSingle: async () => ({ data: store.rows.get(account) ?? null, error: null }),
    };
    if (table !== 'trading_accounts' && table !== 'account_logs') throw new Error('Customer path accessed owner storage');
    return query;
  },
  async rpc(name: string, args: { p_account: string; p_expected: number; p_state: SharedState; p_logs: LogRow[]; p_reset: boolean }) {
    if (name === 'account_command_release') return { data: null, error: null };
    if (name === 'account_command_begin') return { data: store.rows.get(args.p_account) ?? null, error: null };
    if (name !== 'account_terminal_save') throw new Error('Unscoped commit');
    const row = store.rows.get(args.p_account);
    if ((row?.version ?? 0) !== args.p_expected) return { data: -1, error: null };
    store.rows.set(args.p_account, { state: args.p_state, version: args.p_expected + 1 });
    if (args.p_reset) store.logs = store.logs.filter(log => log.account_id !== args.p_account);
    for (const log of args.p_logs) store.logs.push({ id: store.logs.length + 1, account_id: args.p_account, ...log });
    return { data: args.p_expected + 1, error: null };
  },
} }));
import { runCycle } from '@/lib/trading/terminal.server';

describe('customer account confinement', () => {
  beforeEach(() => { store.rows.clear(); store.logs = []; });
  const license = { status: 'active', apps: ['broker','remote','binance'], device_id: 'device-a', expires_at: null, account_access_version: 3 };
  const connection = { scope: 'broker-write', proof_app: 'broker', license_version: 3 };
  it('a shared service credential without a customer connection has no authority', () => {
    expect(() => assertAccountConnection(null, license, ['broker-write'], Date.now())).toThrow(AccountAccessError);
  });
  it('Binance read credentials cannot edit trades, funding, account names or HFT settings', () => {
    expect(connectionScope('binance')).toBe('crypto-read');
    expect(() => assertAccountConnection({ ...connection, scope: 'crypto-read', proof_app: 'binance' }, license, ['broker-write','remote'], Date.now())).toThrow('customer_scope_denied');
  });
  it('a suspended or rotated license invalidates its connections', () => {
    expect(() => assertAccountConnection(connection, { ...license, status: 'suspended' }, ['broker-write'], Date.now())).toThrow('License suspended');
    expect(() => assertAccountConnection(connection, { ...license, account_access_version: 4 }, ['broker-write'], Date.now())).toThrow('customer_connection_expired');
  });
  it('customer A funding, name, settings, trades and history never reach customer B', async () => {
    const a = '11111111-1111-4111-8111-111111111111';
    const b = '22222222-2222-4222-8222-222222222222';
    await runCycle({ accountId: a, cmd: { t: 'setDeposit', value: 100 } });
    await runCycle({ accountId: a, cmd: { t: 'account', patch: { name: 'Customer A' } } });
    await runCycle({ accountId: a, remoteConfig: { simTheme: 'dark', lot: 0.05 } });
    const opened = await runCycle({ accountId: a, cmd: { t: 'open', symbol: 'XAUUSD', side: 'buy', volume: 0.01 } });
    expect(opened.shared.positions).toHaveLength(1);
    const ticket = opened.shared.positions[0]?.ticket;
    if (!ticket) throw new Error('Missing trade');
    await runCycle({ accountId: a, cmd: { t: 'close', tickets: [ticket] } });
    const customerB = await runCycle({ accountId: b });
    expect(customerB.shared.account.balance).toBe(0);
    expect(customerB.shared.account.name).toBe('Trading account');
    expect(customerB.shared.positions).toHaveLength(0);
    expect(customerB.shared.remote).toBeNull();
    expect(customerB.logs).toHaveLength(0);
    const customerA = await runCycle({ accountId: a });
    expect(customerA.shared.account.name).toBe('Customer A');
    expect(customerA.shared.remote?.config.simTheme).toBe('dark');
    expect(customerA.logs.some(log => log.kind === 'history')).toBe(true);
  });
  it('withdrawal and reset only touch the submitting account, even with identical tickets', async () => {
    for (const id of ['A','B']) {
      const state = initialState(Date.now());
      store.rows.set(id, { state: toShared(state), version: 1 });
      store.logs.push(...collectLogs(state).map((log, i) => ({ id: i + store.logs.length + 1, account_id: id, ...log })));
    }
    await runCycle({ accountId: 'A', cmd: { t: 'withdraw', amount: 26.55 } });
    expect((await runCycle({ accountId: 'A' })).shared.account.balance).toBe(973.45);
    expect((await runCycle({ accountId: 'B' })).shared.account.balance).toBe(1000);
    await runCycle({ accountId: 'A', cmd: { t: 'reset', value: 100 } });
    expect((await runCycle({ accountId: 'B' })).shared.account.balance).toBe(1000);
    expect(store.logs.some(log => log.account_id === 'B' && log.kind === 'deal')).toBe(true);
  });
});