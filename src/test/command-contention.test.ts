import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState } from '@/lib/trading/ops';
import { toShared } from '@/lib/trading/commands';
import type { SharedState, LogRow } from '@/lib/trading/commands';
import { OWNER_ACCOUNT } from '@/lib/licensing/accounts';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const KEY = 'test-only-controller-key';
type Saved = { state: SharedState; version: number };
const db = vi.hoisted(() => ({
  rows: new Map<string, { state: unknown; version: number }>(),
  logs: [] as { account: string; kind: string; data: Record<string, unknown> }[],
  held: new Map<string, number>(),
  holders: new Map<string, number>(),
  writes: [] as { account: string; command: boolean; saved: boolean }[],
  down: false,
  loseNextTick: false,
}));
// Each database step lands a moment later, so parallel requests really interleave.
const hop = () => new Promise<void>((done) => setTimeout(done, Math.random() * 3));
vi.mock('@/lib/market/market.server', () => ({ fetchQuotes: async () => [{ symbol: 'XAUUSD', price: 3620, prevClose: 3620, high: 3630, low: 3610 }] }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    let account = table === 'terminal' ? '00000000-0000-4000-8000-000000000001' : '';
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { if (key === 'account_id' || (key === 'id' && table !== 'terminal')) account = String(value); return query; },
      gt: () => query, order: () => query, limit: async () => ({ data: [], error: null }), range: async () => ({ data: [], error: null }),
      maybeSingle: async () => { await hop(); return db.down ? { data: null, error: { message: 'unreachable' } } : { data: db.rows.get(account) ?? null, error: null }; },
    };
    return query;
  },
  async rpc(name: string, args: { p_account: string; p_expected: number; p_state: SharedState; p_logs: LogRow[]; p_command: boolean; p_hold_ms: number; p_first: boolean }) {
    await hop();
    if (db.down) return { data: null, error: { message: 'unreachable' } };
    if (name === 'accounts_due_for_tick') return { data: ['11111111-1111-4111-8111-111111111111'], error: null };
    const leave = () => db.holders.set(args.p_account, Math.max(0, (db.holders.get(args.p_account) ?? 0) - 1));
    const busy = () => (db.holders.get(args.p_account) ?? 0) > 0 && (db.held.get(args.p_account) ?? 0) > Date.now();
    if (name === 'account_command_release') { leave(); return { data: null, error: null }; }
    if (name === 'account_command_begin') {
      db.holders.set(args.p_account, Math.max(1, (busy() ? db.holders.get(args.p_account) ?? 0 : 0) + (args.p_first ? 1 : 0)));
      db.held.set(args.p_account, Date.now() + args.p_hold_ms);
      return { data: db.rows.get(args.p_account) ?? null, error: null };
    }
    if (name !== 'account_terminal_save') throw new Error(`Unexpected database call ${name}`);
    const refused = (code: number) => { db.writes.push({ account: args.p_account, command: args.p_command, saved: false }); return { data: code, error: null }; };
    if (!args.p_command && db.loseNextTick) { db.loseNextTick = false; return refused(-1); }
    if (!args.p_command && busy()) return refused(-2);
    if ((db.rows.get(args.p_account)?.version ?? 0) !== args.p_expected) return refused(-1);
    db.rows.set(args.p_account, { state: args.p_state, version: args.p_expected + 1 });
    for (const log of args.p_logs) db.logs.push({ account: args.p_account, kind: log.kind, data: log.data as unknown as Record<string, unknown> });
    if (args.p_command) leave();
    db.writes.push({ account: args.p_account, command: args.p_command, saved: true });
    return { data: args.p_expected + 1, error: null };
  },
} }));
import { handleRemoteAccount } from '@/lib/trading/remote-receiver.server';
import { tickAccounts } from '@/lib/trading/terminal.server';

const call = (body?: unknown) => handleRemoteAccount(new Request('https://example.test/api/public/remote-config', {
  method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${KEY}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
}), KEY, async () => ACCOUNT);
type View = { ok: boolean; config: { botRunning: boolean }; positions: unknown[]; account: { balance: number } };
const post = async (body: unknown) => { const reply = await call(body); return { status: reply.status, view: await reply.json() as View }; };
const saved = () => db.rows.get(ACCOUNT) as Saved;
const balanceRecords = () => db.logs.filter(l => l.account === ACCOUNT && l.kind === 'deal' && l.data['type'] === 'balance').map(l => l.data['profit']);
const closed = () => db.logs.filter(l => l.account === ACCOUNT && l.kind === 'history').map(l => l.data['ticket']);

/** Keep 20 controller readings and the background refresh hammering the account until told to stop. */
function traffic() {
  let on = true; const statuses: number[] = [];
  const readers = Array.from({ length: 20 }, async () => { while (on) statuses.push((await call()).status); });
  const ticks = (async () => { while (on) await tickAccounts(); })();
  return { statuses, stop: async () => { on = false; await Promise.all([...readers, ticks]); } };
}

describe('controller commands under save contention', () => {
  beforeEach(() => {
    db.rows.clear(); db.logs = []; db.held.clear(); db.holders.clear(); db.writes = []; db.down = false; db.loseNextTick = false;
    const now = Date.now();
    for (const id of [ACCOUNT, OWNER_ACCOUNT]) db.rows.set(id, { state: toShared({ ...initialState(now), lastTick: now }), version: 1 });
  });

  it('Start, a balance edit, Close All and Stop each save once while 20 readings and ticks run', async () => {
    const busy = traffic();
    const thrice = async (body: unknown) => Promise.all([post(body), post(body), post(body)]);
    const start = await thrice({ botRunning: true, symbol: 'XAUUSD', lot: 0.01, continuity: 'continuous', version: 1 });
    expect(start.map(r => r.status)).toEqual([200, 200, 200]);
    expect(start.every(r => r.view.config.botRunning)).toBe(true);
    expect(start.some(r => r.view.positions.length > 0)).toBe(true);
    // The repeated Start did not begin the run again.
    expect(saved().state.engine.batchesDone).toBe(0);

    // Let the run trade for a moment so readings and ticks are saving the same account.
    await new Promise((done) => setTimeout(done, 600));
    const before = balanceRecords().length;
    const edit = await thrice({ balance: 2500, version: 2 });
    expect(edit.map(r => r.status)).toEqual([200, 200, 200]);
    expect(balanceRecords().slice(before)).toEqual([1500]);
    expect(saved().state.remote?.config.balance).toBe(2500);

    const close = await thrice({ closeAllNonce: 7, version: 2 });
    expect(close.map(r => r.status)).toEqual([200, 200, 200]);
    expect(saved().state.remote?.lastNonce).toBe(7);
    expect(new Set(closed()).size).toBe(closed().length);

    const stop = await thrice({ botRunning: false, version: 2 });
    expect(stop.map(r => r.status)).toEqual([200, 200, 200]);
    expect(stop.every(r => !r.view.config.botRunning)).toBe(true);
    await busy.stop();

    expect(busy.statuses.length).toBeGreaterThan(20);
    expect(busy.statuses.every(status => status === 200)).toBe(true);
    expect(saved().state.remote?.active).toBe(false);
    expect(balanceRecords().slice(before)).toEqual([1500]);
    // Readings and ticks really competed for the same account during the commands.
    expect(db.writes.some(w => w.account === ACCOUNT && !w.command)).toBe(true);
  }, 30_000);

  it('four different commands posted at the same moment all return 200', async () => {
    const busy = traffic();
    const replies = await Promise.all([
      post({ botRunning: true, symbol: 'XAUUSD', lot: 0.01 }), post({ closeAllNonce: 3 }),
      post({ historyDeposit: 1800, version: 4 }), post({ botRunning: false }),
    ]);
    await busy.stop();
    expect(replies.map(r => r.status)).toEqual([200, 200, 200, 200]);
    expect(saved().state.remote?.lastNonce).toBe(3);
    expect(saved().state.account.deposit).toBe(1800);
  }, 30_000);

  it('a reading of an idle account does not write, and a live one does', async () => {
    expect((await call()).status).toBe(200);
    expect(db.writes.filter(w => w.account === ACCOUNT)).toEqual([]);
    expect(saved().version).toBe(1);
    await post({ botRunning: true, symbol: 'XAUUSD', lot: 0.01 });
    const version = saved().version;
    // Straight after a save the reading shares it; a moment later it advances the live account.
    expect((await call()).status).toBe(200);
    expect(saved().version).toBe(version);
    await new Promise((done) => setTimeout(done, 200));
    expect((await call()).status).toBe(200);
    expect(saved().version).toBe(version + 1);
  });

  it('a tick whose account changed during its turn skips it instead of trying again', async () => {
    await post({ botRunning: true, symbol: 'XAUUSD', lot: 0.01 });
    await new Promise((done) => setTimeout(done, 200));
    db.writes = []; db.loseNextTick = true;
    await tickAccounts();
    const lost = db.writes.filter(w => !w.command && !w.saved);
    expect(lost).toHaveLength(1);
    expect(db.writes.filter(w => w.account === lost[0]?.account)).toHaveLength(1);
  });

  it('answers 503 with Retry-After only when the database cannot be reached', async () => {
    db.down = true;
    for (const reply of [await call(), await call({ botRunning: true })]) {
      expect(reply.status).toBe(503);
      expect(reply.headers.get('Retry-After')).toBe('1');
    }
    db.down = false;
    const rejected = await call({ profitMin: 5, profitMax: 1 });
    expect(rejected.status).toBe(400);
    expect(rejected.headers.get('Retry-After')).toBeNull();
    // The refused settings released their turn: the next reading saves normally.
    expect(db.holders.get(ACCOUNT)).toBe(0);
  });
});
