import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { remoteAccountView } from '@/lib/trading/broker-feed.server';
import { initialState } from '@/lib/trading/ops';
import { toShared } from '@/lib/trading/commands';

// HFT's published account contract: validate fresh accounts, not just saved remote configs.
const finite = z.number().finite();
const hftAccount = z.object({
  serverTime: finite,
  account: z.object({ name: z.string(), login: z.union([z.string(), finite]), server: z.string(), balance: finite, equity: finite, profit: finite, freeMargin: finite, deposit: finite, withdrawal: finite, closedProfit: finite }),
  prices: z.array(z.object({ symbol: z.string(), bid: finite, ask: finite })),
  positions: z.array(z.object({ ticket: z.union([z.string(), finite]), symbol: z.string(), type: z.enum(['buy', 'sell', 'BUY', 'SELL']), volume: finite, openPrice: finite, openTime: finite })),
  config: z.object({ botRunning: z.boolean() }),
});
function snapshot() {
  return { accountId: '11111111-1111-4111-8111-111111111111', shared: toShared(initialState(1000)), logs: [], full: true, serverTime: 1000, version: 1, result: null };
}
describe('HFT post-pairing reads', () => {
  it('a new account with no saved remote config immediately returns a supported idle account', () => {
    const view = remoteAccountView(snapshot());
    expect(hftAccount.safeParse(view).success).toBe(true);
    expect(view.config.botRunning).toBe(false);
  });
  it('a completed run cannot report an obsolete saved botRunning true value', () => {
    const snap = snapshot();
    snap.shared.remote = { config: { botRunning: true }, active: false, receivedAt: 1000, lastNonce: 0, tradeSequence: 0, forceLoss: false };
    snap.shared.engine.status = 'finished';
    expect(remoteAccountView(snap).config.botRunning).toBe(false);
  });
});