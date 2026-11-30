import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installationConnection } from '@/lib/licensing/connections.server';
import { accountConnectionByHash } from '@/lib/licensing/accounts.server';
import { sha } from '@/lib/licensing/crypto';

const fixtures = vi.hoisted(() => ({ rows: {} as Record<string, Array<Record<string, unknown>>> }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: Array<[string, unknown]> = [];
    const query = {
      select() { return query; },
      eq(key: string, value: unknown) { filters.push([key, value]); return query; },
      async maybeSingle() { return { error: null, data: fixtures.rows[table]?.find(row => filters.every(([key, value]) => row[key] === value)) ?? null }; },
      async single() { return query.maybeSingle(); },
      async upsert(row: Record<string, unknown>, options: { ignoreDuplicates?: boolean }) {
        const rows = fixtures.rows[table] ?? (fixtures.rows[table] = []);
        const existing = rows.find(saved => ['account_id', 'scope', 'device_id', 'license_version'].every(key => saved[key] === row[key]));
        if (!existing) rows.push(row);
        else if (!options.ignoreDuplicates) Object.assign(existing, row);
        return { error: null };
      },
    }; return query;
  },
} }));

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const access = { accountId: a, deviceId: 'a'.repeat(64), licenseVersion: 1, app: 'broker' };
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', 'unit-test-only-secret');
  fixtures.rows = { app_licenses: [a, b].map(id => ({ id, status: 'active', apps: ['broker', 'remote', 'binance'], expires_at: null, device_id: 'a'.repeat(64), account_access_version: 1 })) };
});
describe('permanent configured app connections', () => {
  it('reconnecting the same installation returns the same token, including concurrent requests', async () => {
    const tokens = await Promise.all([installationConnection(access, 'broker-write'), installationConnection(access, 'broker-write')]);
    expect(tokens[0]).toBe(tokens[1]);
    expect(await installationConnection(access, 'broker-write')).toBe(tokens[0]);
    expect(fixtures.rows['account_installation_connections']).toHaveLength(1);
  });
  it('another customer or device cannot replace earlier saved tokens', async () => {
    const first = await installationConnection(access, 'broker-write');
    const second = await installationConnection({ ...access, deviceId: 'b'.repeat(64) }, 'broker-write');
    const other = await installationConnection({ ...access, accountId: b }, 'broker-write');
    expect(new Set([first, second, other]).size).toBe(3);
    expect((await accountConnectionByHash(await sha(first), ['broker-write'])).account_id).toBe(a);
    expect((await accountConnectionByHash(await sha(second), ['broker-write'])).account_id).toBe(a);
    expect((await accountConnectionByHash(await sha(other), ['broker-write'])).account_id).toBe(b);
  });
  it('preserves existing legacy and redeemed-link tokens even after the link-code deadline', async () => {
    const legacy = 'legacy-test-token'; const paired = 'paired-test-token';
    const row = { account_id: a, scope: 'broker-write', proof_app: 'broker', license_version: 1 };
    fixtures.rows['account_connections'] = [{ ...row, token_hash: await sha(legacy) }];
    fixtures.rows['account_pairing_connections'] = [{ ...row, token_hash: await sha(paired) }];
    fixtures.rows['account_pairings'] = [{ expires_at: new Date(0).toISOString(), consumed_at: new Date(0).toISOString() }];
    await installationConnection(access, 'broker-write');
    expect((await accountConnectionByHash(await sha(legacy), ['broker-write'])).account_id).toBe(a);
    expect((await accountConnectionByHash(await sha(paired), ['broker-write'])).account_id).toBe(a);
  });
  it('still denies expiry, revocation, version reset and wrong scopes', async () => {
    const token = await installationConnection(access, 'broker-write');
    const hash = await sha(token);
    await expect(accountConnectionByHash(hash, ['crypto-read'])).rejects.toThrow('customer_scope_denied');
    const license = fixtures.rows['app_licenses']?.[0];
    if (!license) throw new Error('Missing license fixture');
    license['expires_at'] = new Date(0).toISOString();
    await expect(accountConnectionByHash(hash, ['broker-write'])).rejects.toThrow('License expired');
    license['expires_at'] = null; license['status'] = 'revoked';
    await expect(accountConnectionByHash(hash, ['broker-write'])).rejects.toThrow('License revoked');
    license['status'] = 'active'; license['account_access_version'] = 2;
    await expect(accountConnectionByHash(hash, ['broker-write'])).rejects.toThrow('customer_connection_expired');
  });
});