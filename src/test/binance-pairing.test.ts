import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha } from '@/lib/licensing/crypto';
import { redeemPairing } from '@/lib/licensing/pairing.server';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const database = vi.hoisted(() => ({
  pairings: [] as Array<{ code_hash: string; account_id: string; target: string; license_version: number; expires_at: string; consumed_at: string | null; max_uses: number; use_count: number; receipt?: string }>,
  licenses: [] as Array<Record<string, unknown>>,
  accounts: [] as Array<Record<string, unknown>>,
  connections: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: Array<[string, unknown]> = [];
    const query = {
      select() { return query; },
      eq(column: string, value: unknown) { filters.push([column, value]); return query; },
      async maybeSingle() {
        const rows = table === 'trading_accounts' ? database.accounts : [];
        return { data: rows.find(row => filters.every(([column, value]) => row[column] === value)) ?? null, error: null };
      },
      async upsert(row: Record<string, unknown>) {
        if (table !== 'account_connections') return { error: new Error('Unexpected table') };
        const index = database.connections.findIndex(saved => saved['account_id'] === row['account_id'] && saved['scope'] === row['scope']);
        if (index < 0) database.connections.push(row); else database.connections[index] = row;
        return { error: null };
      },
    };
    return query;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    if (name === 'license_rate_allow') return { data: true, error: null };
    if (name !== 'account_pairing_redeem') return { data: null, error: new Error('Unexpected RPC') };
    const target = String(args['p_target']);
    const pairing = database.pairings.find(row => row.code_hash === args['p_hash']);
    const failure = (error: string) => ({ data: { error }, error: null });
    if (!pairing) return failure('code_used_or_expired');
    if (pairing.target !== target) return failure('wrong_target');
    if (pairing.consumed_at) return failure('code_used_or_expired');
    const license = database.licenses.find(row => row['id'] === pairing.account_id);
    const requiredApp = target === 'remote' ? 'remote' : target === 'binance' ? 'binance' : 'broker';
    if (!license || license['status'] !== 'active' || !license['device_id'] || license['account_access_version'] !== pairing.license_version || (typeof license['expires_at'] === 'string' && Date.parse(license['expires_at']) <= Date.now()) || !(license['apps'] as string[]).includes(requiredApp)) return failure('code_used_or_expired');
    if (pairing.use_count >= pairing.max_uses) return failure('code_used_or_expired');
    const account = database.accounts.find(row => row['id'] === pairing.account_id) as { state: { account: { login: string } } } | undefined;
    const scope = target === 'remote' ? 'remote' : target === 'exness' ? 'broker-write' : 'crypto-read';
    if (!pairing.receipt) {
      pairing.receipt = String(args['p_encrypted_token']);
      database.connections.push({ account_id: pairing.account_id, scope, proof_app: requiredApp, token_hash: args['p_token_hash'] });
    }
    pairing.use_count++;
    if (pairing.use_count >= pairing.max_uses) pairing.consumed_at = new Date().toISOString();
    return { data: { accountId: pairing.account_id, licenseVersion: pairing.license_version, encryptedToken: pairing.receipt, scope, sourceAccount: account?.state.account.login ?? null, usesRemaining: pairing.max_uses - pairing.use_count }, error: null };
  },
} }));

async function addCode(target: string, accountId = a, marker = 1, expiresAt = Date.now() + 600_000, maxUses = 1) {
  const code = `MT5-LINK-${marker.toString(16).toUpperCase().padStart(32, '0')}`;
  database.pairings.push({ code_hash: await sha(code), account_id: accountId, target, license_version: 3, expires_at: new Date(expiresAt).toISOString(), consumed_at: null, max_uses: maxUses, use_count: 0 });
  return code;
}
function redeem(target: string, code: string, key = target === 'remote' ? 'test-remote' : target === 'exness' ? 'test-broker' : 'test-read') {
  return redeemPairing(new Request('https://mt5.example/api/public/account-pairing', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ target, code }),
  }), { target, code });
}

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubEnv('REMOTE_CONTROL_KEY', 'test-remote');
  vi.stubEnv('BROKER_KEY', 'test-broker');
  vi.stubEnv('BINANCEE_SIMULATOR_READ_KEY', 'test-read');
  vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', 'unit-test-only-secret');
  database.pairings = [];
  database.connections = [];
  database.licenses = [a, b].map(id => ({ id, status: 'active', apps: ['remote', 'broker', 'binance'], device_id: `device-${id.slice(0, 1)}`, expires_at: null, account_access_version: 3 }));
  database.accounts = [{ id: a, state: { account: { login: '5001' } } }, { id: b, state: { account: { login: '6002' } } }];
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Binance one-time account pairing', () => {
  it('redeems a Binance code once into a crypto-read token and rejects replay', async () => {
    const code = await addCode('binance');
    const response = await redeem('binance', code);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, accountId: a, environmentId: a, sourceAccount: '5001', scope: 'crypto-read' });
    expect(body['token']).toBe(body['accountToken']);
    expect(String(body['token'])).toMatch(/^[a-f0-9]{64}$/);
    expect(database.connections).toHaveLength(1);
    expect(database.connections[0]).toMatchObject({ account_id: a, scope: 'crypto-read', proof_app: 'binance' });
    const replay = await redeem('binance', code);
    expect(replay.status).toBe(410);
    expect(await replay.json()).toEqual({ ok: false, error: 'code_used_or_expired' });
    expect(database.connections).toHaveLength(1);
  });

  it.each(['binance', 'exness', 'remote'])('redeems an old %s code regardless of its former expiry', async target => {
    const response = await redeem(target, await addCode(target, a, 2, Date.now() - 365 * 86400000));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, accountId: a, usesRemaining: 0 });
  });

  it.each(['binance', 'exness', 'remote'])('still rejects %s codes when the license itself expired', async target => {
    const license = database.licenses.find(row => row['id'] === a);
    if (!license) throw new Error('Missing test license');
    license['expires_at'] = new Date(Date.now() - 1).toISOString();
    const code = await addCode(target);
    expect((await redeem(target, code)).status).toBe(target === 'binance' ? 410 : 403);
    expect(database.pairings[0]?.use_count).toBe(0);
  });

  it('rejects bad Binance bearer credentials without consuming a code', async () => {
    const code = await addCode('binance', a, 3);
    expect((await redeem('binance', code, 'wrong-made-up-key')).status).toBe(401);
    expect(database.pairings[0]?.consumed_at).toBeNull();
  });

  it('returns wrong_target for an Exness code without consuming it; Exness behavior is unchanged', async () => {
    const code = await addCode('exness', a, 4);
    const wrong = await redeem('binance', code);
    expect(wrong.status).toBe(422);
    expect(await wrong.json()).toEqual({ ok: false, error: 'wrong_target' });
    expect(database.pairings[0]?.consumed_at).toBeNull();
    const exness = await redeem('exness', code);
    expect(exness.status).toBe(200);
    const body = await exness.json() as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, accountId: a, scope: 'broker-write' });
    expect(body).not.toHaveProperty('environmentId');
    expect(body).not.toHaveProperty('sourceAccount');
    expect(database.connections[0]).toMatchObject({ scope: 'broker-write', proof_app: 'broker' });
  });

  it('keeps Remote pairing and its legacy invalid-code error unchanged', async () => {
    const response = await redeem('remote', await addCode('remote', a, 5));
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, accountId: a, scope: 'remote' });
    expect(body).not.toHaveProperty('environmentId');
    expect(database.connections[0]).toMatchObject({ scope: 'remote', proof_app: 'remote' });
    const invalid = await redeem('remote', await addCode('exness', a, 6));
    expect(invalid.status).toBe(403);
    expect(await invalid.json()).toEqual({ ok: false, error: 'invalid_or_expired_link_code' });
  });

  it('never returns customer B environment data for customer A codes', async () => {
    const codeA = await addCode('binance', a, 7);
    const codeB = await addCode('binance', b, 8);
    const responseA = await redeem('binance', codeA);
    const bodyA = await responseA.json() as Record<string, unknown>;
    expect(bodyA).toMatchObject({ accountId: a, environmentId: a, sourceAccount: '5001' });
    expect(JSON.stringify(bodyA)).not.toContain(b);
    expect(JSON.stringify(bodyA)).not.toContain('6002');
    const responseB = await redeem('binance', codeB);
    expect(await responseB.json()).toMatchObject({ accountId: b, environmentId: b, sourceAccount: '6002' });
    expect(new Set(database.connections.map(row => row['account_id']))).toEqual(new Set([a, b]));
  });

  it('lets one link code connect as many app devices as the account allows, sharing one account token', async () => {
    const code = await addCode('exness', a, 9, Date.now() + 600_000, 3);
    const tokens: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await redeem('exness', code);
      expect(res.status).toBe(200);
      const body = await res.json() as Record<string, unknown>;
      expect(body).toMatchObject({ accountId: a, usesRemaining: 2 - i });
      tokens.push(body['token']);
    }
    expect(new Set(tokens).size).toBe(1);
    expect((await redeem('exness', code)).status).toBe(403);
    expect(database.connections).toHaveLength(1);
  });
});

