import { webcrypto } from 'node:crypto';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { sha } from '@/lib/licensing/crypto';
import { IDENTITY_PROOF_TTL_MS, mintIdentityProof, verifyIdentityProof, type IdentityAuthority } from '@/lib/licensing/identity-proof';
import { issueAccountIdentity, verifyAccountIdentity } from '@/lib/licensing/identity.server';

const database = vi.hoisted(() => ({ rows: {} as Record<string, Array<Record<string, unknown>>> }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: Array<[string, unknown]> = [];
    const query = {
      select() { return query; },
      eq(column: string, value: unknown) { filters.push([column, value]); return query; },
      async maybeSingle() { return { data: database.rows[table]?.find(row => filters.every(([column, value]) => row[column] === value)) ?? null, error: null }; },
    };
    return query;
  },
} }));
const now = Date.UTC(2026, 10, 29, 12);
const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const token = 'made-up-account-token-a';
const secret = 'test-only-identity-signing-secret-'.repeat(2);
let authority: IdentityAuthority;
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubEnv('BROKER_KEY', 'test-broker');
  vi.stubEnv('BINANCEE_SIMULATOR_READ_KEY', 'test-read');
  vi.stubEnv('BINANCEE_LINK_KEY', 'test-binance');
  vi.stubEnv('MT5_IDENTITY_PROOF_SECRET', secret);
  vi.spyOn(Date, 'now').mockReturnValue(now);
  authority = { environmentId: a, sourceAccount: '5001', scope: 'broker-write', app: 'exness', connectionHash: await sha(token), licenseVersion: 3 };
  database.rows = {
    account_connections: [{ account_id: a, scope: 'broker-write', proof_app: 'broker', token_hash: authority.connectionHash, license_version: 3 }],
    app_licenses: [{ id: a, status: 'active', apps: ['broker', 'binance'], expires_at: null, device_id: 'registered-device', account_access_version: 3 }],
    trading_accounts: [{ id: a, state: { account: { login: '5001' } } }],
  };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const getRequest = (accountToken: string | null = token, key = 'test-broker') => new Request('https://mt5.example/api/public/account-identity', { headers: { Authorization: `Bearer ${key}`, ...(accountToken ? { 'X-Account-Token': accountToken } : {}) } });
const verifyRequest = (proof: string, key = 'test-binance') => new Request('https://mt5.example/api/public/account-identity/verify', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ proof }) });

describe('five-minute shared account proof', () => {
  it('signs the exact MT5 environment for five minutes without including the account token', async () => {
    const signed = await mintIdentityProof(authority, secret, now);
    expect(signed.expiresAt).toBe(now + 300_000);
    expect(IDENTITY_PROOF_TTL_MS).toBe(300_000);
    const claims = await verifyIdentityProof(signed.proof, secret, now + 299_999);
    expect(claims.environmentId).toBe(a);
    expect(claims.sourceAccount).toBe('5001');
    expect(claims.scope).toBe('broker-write');
    expect(claims.app).toBe('exness');
    expect(JSON.stringify(claims)).not.toContain(token);
  });
  it('rejects a proof exactly at its five-minute expiry', async () => {
    const signed = await mintIdentityProof(authority, secret, now);
    await expect(verifyIdentityProof(signed.proof, secret, now + 300_000)).rejects.toThrow('invalid_proof');
  });
  it('rejects forged signatures and payload substitution from A to B', async () => {
    const signed = await mintIdentityProof(authority, secret, now);
    await expect(verifyIdentityProof(signed.proof, 'different-test-secret'.repeat(3), now)).rejects.toThrow('invalid_proof');
    const [payload, signature] = signed.proof.split('.');
    if (!payload || !signature) throw new Error('Missing signed segments');
    const modified = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>;
    modified['environmentId'] = b;
    const forged = Buffer.from(JSON.stringify(modified)).toString('base64url') + '.' + signature;
    expect((await verifyAccountIdentity(verifyRequest(forged))).status).toBe(403);
  });
});

describe('account identity endpoints', () => {
  it('requires an existing service credential and registered account token', async () => {
    expect((await issueAccountIdentity(getRequest(null))).status).toBe(401);
    expect((await issueAccountIdentity(getRequest('unknown-made-up-token'))).status).toBe(401);
    expect((await issueAccountIdentity(getRequest(token, 'incorrect'))).status).toBe(401);
  });
  it('issues and verifies the same identity; Binance alone may verify', async () => {
    const response = await issueAccountIdentity(getRequest());
    expect(response.status).toBe(200);
    const body = await response.json() as { proof: string; expiresAt: number; identity: unknown };
    expect(body.identity).toEqual({ environmentId: a, sourceAccount: '5001', scope: 'broker-write' });
    expect(body.expiresAt).toBe(now + 300_000);
    const verified = await verifyAccountIdentity(verifyRequest(body.proof));
    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({ ok: true, identity: { environmentId: a, sourceAccount: '5001', scope: 'broker-write', app: 'exness' } });
    expect((await verifyAccountIdentity(verifyRequest(body.proof, 'test-broker'))).status).toBe(401);
  });
  it('supports only crypto-read Binance tokens and returns the complete identity proof reply', async () => {
    const row = database.rows['account_connections']?.[0];
    if (!row) throw new Error('Missing fixture');
    expect((await issueAccountIdentity(getRequest(token, 'test-read'))).status).toBe(403);
    row['scope'] = 'crypto-read'; row['proof_app'] = 'binance';
    expect((await issueAccountIdentity(getRequest())).status).toBe(403);
    const response = await issueAccountIdentity(getRequest(token, 'test-read'));
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; proof: string; expiresAt: number; identity: unknown };
    expect(body.ok).toBe(true);
    expect(body.identity).toEqual({ environmentId: a, sourceAccount: '5001', scope: 'crypto-read' });
    expect(body.proof.length).toBeGreaterThan(100);
    expect(body.expiresAt).toBe(now + 300_000);
    const verified = await verifyAccountIdentity(verifyRequest(body.proof));
    expect(await verified.json()).toEqual({ ok: true, identity: { environmentId: a, sourceAccount: '5001', scope: 'crypto-read', app: 'binance' } });
  });
  it('rejects an expired proof at the verification endpoint', async () => {
    const signed = await mintIdentityProof(authority, secret, now - 300_000);
    const response = await verifyAccountIdentity(verifyRequest(signed.proof));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, error: 'invalid_proof' });
  });
  it('invalidates outstanding proofs after connection rotation, suspension, or license version change', async () => {
    const signed = await mintIdentityProof(authority, secret, now);
    const connection = database.rows['account_connections']?.[0], license = database.rows['app_licenses']?.[0];
    if (!connection || !license) throw new Error('Missing fixtures');
    connection['token_hash'] = await sha('rotated-test-token');
    expect((await verifyAccountIdentity(verifyRequest(signed.proof))).status).toBe(403);
    connection['token_hash'] = authority.connectionHash;
    license['status'] = 'suspended';
    expect((await verifyAccountIdentity(verifyRequest(signed.proof))).status).toBe(403);
    license['status'] = 'active'; license['account_access_version'] = 4;
    expect((await verifyAccountIdentity(verifyRequest(signed.proof))).status).toBe(403);
  });
  it('cannot rebind an A proof to B or silently follow a changed MT5 login', async () => {
    const signed = await mintIdentityProof(authority, secret, now);
    const row = database.rows['trading_accounts']?.[0], connection = database.rows['account_connections']?.[0];
    if (!row || !connection) throw new Error('Missing fixtures');
    row['state'] = { account: { login: '5002' } };
    expect((await verifyAccountIdentity(verifyRequest(signed.proof))).status).toBe(403);
    connection['account_id'] = b;
    expect((await verifyAccountIdentity(verifyRequest(signed.proof))).status).toBe(403);
  });
});