import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const st = vi.hoisted(() => ({ claimed: false, tenant: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', issue: vi.fn(), verify: vi.fn() }));
vi.mock('@/lib/tenant.server', () => ({ authorizeAccountTenant: async () => st.tenant }));
vi.mock('@/lib/trading/account-token.server', () => ({ issueConnectionToken: st.issue }));
vi.mock('@/lib/licensing/licensing.server', () => ({ verifyLicense: st.verify }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: async (name: string) => {
    if (name === 'license_rate_allow') return { data: true, error: null };
    if (name === 'account_pairing_claim') {
      if (st.claimed) return { data: null, error: null };
      st.claimed = true;
      return { data: { accountId: '10000000-0000-4000-8000-000000000001', licenseVersion: 1, deviceId: 'device-a' }, error: null };
    }
    throw new Error('Unexpected RPC');
  },
} }));
import { redeemPairing } from '@/lib/trading/pairing.server';
const code = 'MT5-LINK-' + 'A'.repeat(32);
const request = (tenant = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') => new Request('https://mt5.test/api/public/account-pairing', {
  method: 'POST', headers: { Authorization: 'Bearer test-read-key', 'X-Binancee-Link-Key': 'test-link-key', 'X-Ecosystem-Tenant': tenant },
});
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubEnv('BINANCEE_SIMULATOR_READ_KEY', 'test-read-key');
  vi.stubEnv('BINANCEE_LINK_KEY', 'test-link-key');
  st.claimed = false;
  st.issue.mockReset();
  st.issue.mockImplementation(async (_account: string, scope: string) => ({ scope, token: 'test-token' }));
});
describe('central tenant-bound one-time app handoff', () => {
  it('Binance receives only read and transfer-verification scopes for the claimed central tenant', async () => {
    const result = await redeemPairing(request(), { target: 'binancee', code });
    expect(result.tenantId).toBe(st.tenant);
    expect(result.connections.map(c => c.scope)).toEqual(['broker-read', 'crypto-read']);
  });
  it('a consumed registration code cannot issue more connection tokens', async () => {
    await redeemPairing(request(), { target: 'binancee', code });
    await expect(redeemPairing(request(), { target: 'binancee', code })).rejects.toThrow('invalid_or_expired_link_code');
    expect(st.issue).toHaveBeenCalledTimes(2);
  });
  it('a customer B header cannot register a customer A handoff', async () => {
    await expect(redeemPairing(request('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), { target: 'binancee', code })).rejects.toThrow('account_access_denied');
    expect(st.issue).not.toHaveBeenCalled();
  });
  it('the read key alone cannot redeem a Binance registration handoff', async () => {
    const r = request(); r.headers.delete('X-Binancee-Link-Key');
    await expect(redeemPairing(r, { target: 'binancee', code })).rejects.toThrow('unauthorized');
    expect(st.claimed).toBe(false);
    expect(st.issue).not.toHaveBeenCalled();
  });
});