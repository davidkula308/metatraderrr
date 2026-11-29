import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { binanceeClient } from '@/lib/crypto/transfers.server';
import { proofForIdentity } from '@/lib/licensing/identity.server';
import type { CryptoAccount } from '@/lib/crypto/access';

const fixtures = vi.hoisted(() => ({ rows: {} as Record<string, Array<Record<string, unknown>>> }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: Array<[string, unknown]> = [];
    const query = {
      select() { return query; },
      eq(column: string, value: unknown) { filters.push([column, value]); return query; },
      async maybeSingle() { return { data: fixtures.rows[table]?.find(row => filters.every(([key, value]) => row[key] === value)) ?? null, error: null }; },
    };
    return query;
  },
} }));
vi.mock('@/lib/licensing/identity.server', () => ({
  proofForIdentity: vi.fn(async () => ({ proof: 'made-up-account-b-signed-proof', expiresAt: 300_000 })),
  requireCurrentIdentity: vi.fn(async (value: unknown) => value),
}));
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('BINANCEE_URL', 'https://binance.example');
  vi.stubEnv('BINANCEE_LINK_KEY', 'test-only-service-key');
  fixtures.rows = {
    crypto_transfers: [{ transfer_id: 'receipt_test_b', account_id: b, source_account: '5002' }],
    account_connections: [{ account_id: b, scope: 'broker-write', proof_app: 'broker', token_hash: 'b'.repeat(64), license_version: 2 }],
    app_licenses: [{ id: b, status: 'active', apps: ['broker'], device_id: 'registered-b', account_access_version: 2, expires_at: null }],
    trading_accounts: [{ id: b, state: { account: { login: '5002' } } }],
  };
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('account-scoped scheduled receipt proofs', () => {
  it('recovers the transfer account on scheduled retries and sends its proof, never a global account', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ status: 'credited' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await binanceeClient().sendReceipt({ transferId: 'receipt_test_b', sourceAccount: '5002' });
    expect(result.status).toBe(200);
    expect(proofForIdentity).toHaveBeenCalledWith(expect.objectContaining({ accountId: b, environmentId: b, sourceAccount: '5002', connectionHash: 'b'.repeat(64) }));
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error('Missing receipt request');
    expect(call[0]).toBe('https://binance.example/api/public/binancee/receipt');
    expect(new Headers((call[1] as RequestInit).headers).get('X-MT5-Identity-Proof')).toBe('made-up-account-b-signed-proof');
  });
  it('cannot send B receipts using A authority', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    const account: CryptoAccount = { accountId: a, environmentId: a, sourceAccount: '5001', scope: 'broker-write', app: 'exness', connectionHash: 'a'.repeat(64), licenseVersion: 2 };
    const result = await binanceeClient(account).sendReceipt({ transferId: 'receipt_test_b', sourceAccount: '5002' });
    expect(result.status).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(proofForIdentity).not.toHaveBeenCalled();
  });
  it('does not deliver a receipt after the license is suspended or the connection is absent', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    const license = fixtures.rows['app_licenses']?.[0];
    if (!license) throw new Error('Missing license fixture');
    license['status'] = 'suspended';
    expect((await binanceeClient().sendReceipt({ transferId: 'receipt_test_b', sourceAccount: '5002' })).status).toBe(0);
    fixtures.rows['account_connections'] = [];
    expect((await binanceeClient().sendReceipt({ transferId: 'receipt_test_b', sourceAccount: '5002' })).status).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});