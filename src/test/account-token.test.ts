import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sha } from '@/lib/licensing/crypto';
const A = '10000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';
const token = 'a'.repeat(64);
const db = vi.hoisted(() => ({
  connection: { account_id: '10000000-0000-4000-8000-000000000001', license_version: 1, proof_app: 'broker', scope: 'broker-read', token_hash: '' },
  license: { status: 'active', apps: ['simulator', 'broker'], expires_at: null as string | null, device_id: 'device-a' as string | null, account_access_version: 1 },
}));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: (table: string) => {
    const conditions = new Map<string, unknown>();
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { conditions.set(key, value); return query; },
      in: (key: string, value: string[]) => { conditions.set(key, value); return query; },
      maybeSingle: async () => {
        if (table === 'account_connections') {
          const scopes = conditions.get('scope');
          const matches = db.connection.account_id === conditions.get('account_id') && db.connection.token_hash === conditions.get('token_hash')
            && Array.isArray(scopes) && scopes.includes(db.connection.scope);
          return { data: matches ? db.connection : null, error: null };
        }
        return { data: conditions.get('id') === db.connection.account_id ? db.license : null, error: null };
      },
    };
    return query;
  },
} }));
import { verifyConnectionToken } from '@/lib/trading/account-token.server';
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  db.connection.token_hash = await sha(token); db.connection.scope = 'broker-read'; db.connection.license_version = 1;
  db.license.status = 'active'; db.license.apps = ['simulator', 'broker']; db.license.expires_at = null; db.license.device_id = 'device-a'; db.license.account_access_version = 1;
});
describe('account-specific connection tokens', () => {
  it('allows the correct account without needing an open phone', async () => expect(await verifyConnectionToken(A, token, 'broker-read')).toBe(A));
  it('the same token cannot select another customer account', async () => await expect(verifyConnectionToken(B, token, 'broker-read')).rejects.toThrow('invalid_account_token'));
  it('a read-only account token cannot withdraw, deposit or close trades', async () => await expect(verifyConnectionToken(A, token, 'broker-write')).rejects.toThrow('invalid_account_token'));
  it('a write connection may also read its own broker account', async () => {
    db.connection.scope = 'broker-write';
    expect(await verifyConnectionToken(A, token, 'broker-read')).toBe(A);
  });
  it('a broker token cannot read crypto receipt verification', async () => await expect(verifyConnectionToken(A, token, 'crypto-read')).rejects.toThrow('invalid_account_token'));
  it('suspending a license immediately disables its connection token', async () => {
    db.license.status = 'suspended';
    await expect(verifyConnectionToken(A, token, 'broker-read')).rejects.toThrow('invalid_account_token');
  });
  it('a device/permission reset permanently invalidates the old token even if the same device reactivates', async () => {
    db.license.account_access_version = 3;
    await expect(verifyConnectionToken(A, token, 'broker-read')).rejects.toThrow('invalid_account_token');
  });
  it('a signed-out unbound device cannot use its prior connection', async () => {
    db.license.device_id = null;
    await expect(verifyConnectionToken(A, token, 'broker-read')).rejects.toThrow('invalid_account_token');
  });
  it('license expiry disables a connection without waiting for token rotation', async () => {
    db.license.expires_at = new Date(Date.now() - 1000).toISOString();
    await expect(verifyConnectionToken(A, token, 'broker-read')).rejects.toThrow('invalid_account_token');
  });
});
