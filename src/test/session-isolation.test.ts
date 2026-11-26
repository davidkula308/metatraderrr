import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyCommand, collectLogs, toShared } from '@/lib/trading/commands';
import { freshAccountState } from '@/lib/trading/account-scope';
import { applySnapshot, clearAccountSession, dispatch, getState, setTransport, syncNow, type Snapshot } from '@/lib/trading/store';
const A = '10000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';
function snapshot(accountId: string, deposit: number, full = true): Snapshot {
  const s = applyCommand(freshAccountState(accountId, 1000), { t: 'setDeposit', value: deposit }, 1001).state;
  return { accountId, shared: toShared(s), logs: collectLogs(s).map((row, i) => ({ ...row, id: i + 1 })), full, serverTime: 1002, result: null };
}
afterEach(() => clearAccountSession());
describe('financial session isolation', () => {
  it('a different account never retains the previous account history even if its reply is incremental', () => {
    applySnapshot(snapshot(A, 100));
    applySnapshot({ ...snapshot(B, 200, false), logs: [] });
    expect(getState().account.balance).toBe(200);
    expect(getState().account.login).toBe(B);
    expect(getState().deals).toEqual([]);
  });
  it('sign-out clears funds, positions and history without deleting the server account', () => {
    applySnapshot(snapshot(A, 100));
    clearAccountSession();
    expect(getState().account.balance).toBe(0);
    expect(getState().positions).toEqual([]);
    expect(getState().deals).toEqual([]);
    expect(getState().hydrated).toBe(false);
  });
  it('a late live-update response cannot restore financial data after sign-out', async () => {
    let finish: ((s: Snapshot) => void) | undefined;
    const response = new Promise<Snapshot>(resolve => { finish = resolve; });
    setTransport({ sync: () => response, send: async () => snapshot(A, 100) });
    const pending = syncNow();
    clearAccountSession();
    if (!finish) throw new Error('Missing deferred response');
    finish(snapshot(A, 100)); await pending;
    expect(getState().account.balance).toBe(0);
    expect(getState().deals).toEqual([]);
  });
  it('queued commands from a signed-out account cannot execute using the next session', async () => {
    let finish: ((s: Snapshot) => void) | undefined;
    const response = new Promise<Snapshot>(resolve => { finish = resolve; });
    const send = vi.fn().mockReturnValue(response);
    setTransport({ sync: async () => snapshot(A, 100), send });
    const first = dispatch({ t: 'setDeposit', value: 100 });
    await Promise.resolve();
    const second = dispatch({ t: 'setDeposit', value: 200 });
    clearAccountSession();
    if (!finish) throw new Error('Missing deferred command');
    finish(snapshot(A, 100)); await first; await second;
    expect(send).toHaveBeenCalledTimes(1);
    expect(getState().account.balance).toBe(0);
  });
});
