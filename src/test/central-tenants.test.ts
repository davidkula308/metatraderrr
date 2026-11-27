import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sha } from '@/lib/licensing/crypto';

const state = vi.hoisted(() => ({ bindings: [] as Record<string, unknown>[], connections: [] as Record<string, unknown>[], licenses: [] as Record<string, unknown>[] }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const eq = new Map<string, unknown>();
    const inside = new Map<string, string[]>();
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { eq.set(key, value); return query; },
      in: (key: string, value: string[]) => { inside.set(key, value); return query; },
      maybeSingle: async () => {
        const rows = table === 'tenant_bindings' ? state.bindings : table === 'account_connections' ? state.connections : state.licenses;
        return { data: rows.find(row => [...eq].every(([k, v]) => row[k] === v) && [...inside].every(([k, v]) => v.includes(String(row[k])))) ?? null, error: null };
      },
    };
    return query;
  },
} }));

import { authorizeConnectedAccount, accountAuthorizationFailure } from '@/lib/trading/account-access.server';
import { CENTRAL_ACCESS_URL, resolveTenant, TenantAuthorityUnavailable, verifiedCentralReply } from '@/lib/tenant.server';
import { brokerView } from '@/lib/trading/broker-feed.server';
import { freshAccountState } from '@/lib/trading/account-scope';
import { toShared } from '@/lib/trading/commands';
import { publicTransfer, receiptBody, verificationView, type Transfer } from '@/lib/crypto/transfers';
import { binanceeClient } from '@/lib/crypto/transfers.server';

const A = '10000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';
const TA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TOKEN_A = 'a'.repeat(64), TOKEN_B = 'b'.repeat(64);
const identityA = { licenseId: TA, subjectId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', installationId: 'DEV-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' };
const reply = (tenantId = TA) => ({ ok: true, reason: null, expiresAt: null, tenantId });
const tenantFor = (subject: string) => subject === 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' ? TB : TA;
const fetchMock = vi.fn();
const request = (tenant: string, token = TOKEN_A, key = 'test-read-key') => new Request('https://mt5.test/api/public/broker', {
  headers: { Authorization: `Bearer ${key}`, 'X-Ecosystem-Tenant': tenant, 'X-Account-Token': token },
});

beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubEnv('LICENSE_MT5_RELAY_KEY', 'test-license-relay');
  vi.stubEnv('BINANCEE_SIMULATOR_READ_KEY', 'test-read-key');
  vi.stubEnv('BROKER_KEY', 'test-write-key');
  vi.stubEnv('BINANCEE_URL', 'https://binance.test');
  vi.stubEnv('BINANCEE_LINK_KEY', 'test-link-key');
  state.bindings = [{ account_id: A, tenant_id: TA, central_license_id: TA, subject_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', installation_id: 'DEV-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', local_device_id: 'device-a' },
    { account_id: B, tenant_id: TB, central_license_id: TB, subject_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', installation_id: 'DEV-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', local_device_id: 'device-b' }];
  state.connections = [{ account_id: A, token_hash: await sha(TOKEN_A), license_version: 1, proof_app: 'broker', scope: 'broker-read' },
    { account_id: B, token_hash: await sha(TOKEN_B), license_version: 1, proof_app: 'broker', scope: 'broker-write' }];
  state.licenses = [{ id: A, status: 'active', apps: ['simulator', 'broker'], expires_at: null, device_id: 'device-a', account_access_version: 1 },
    { id: B, status: 'active', apps: ['simulator', 'broker'], expires_at: null, device_id: 'device-b', account_access_version: 1 }];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { subject: string };
    return Response.json(reply(tenantFor(body.subject)));
  });
  vi.stubGlobal('fetch', fetchMock);
});

describe('central customer licensing and authenticated broker access', () => {
  it('uses Binance access for mt5 with the server relay credential', async () => {
    expect((await resolveTenant(identityA)).tenantId).toBe(TA);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe(CENTRAL_ACCESS_URL);
    const init = call?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({ action: 'check', app: 'mt5', subject: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', deviceId: 'DEV-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' });
  });
  it('two customers resolve different central UUIDs with their own scoped tokens', async () => {
    expect(await authorizeConnectedAccount(request(TA), 'broker-read')).toBe(A);
    expect(await authorizeConnectedAccount(request(TB, TOKEN_B), 'broker-read')).toBe(B);
  });
  it('Binance read key is accepted as Bearer for its own authenticated customer', async () => {
    expect(await authorizeConnectedAccount(request(TA), 'broker-read')).toBe(A);
  });
  it('accepts standard case-insensitive Bearer headers without revealing credentials', async () => {
    const r = request(TA);
    r.headers.set('Authorization', 'bearer   test-read-key');
    expect(await authorizeConnectedAccount(r, 'broker-read')).toBe(A);
  });
  it('keeps Binance and MT5 browser installation identities separate after reviewed linking', async () => {
    const binding = state.bindings[0];
    if (!binding) throw new Error('Missing test binding');
    binding['installation_id'] = 'DEV-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
    expect(await authorizeConnectedAccount(request(TA), 'broker-read')).toBe(A);
  });
  it('a newly activated MT5 device cannot inherit the old reviewed installation link', async () => {
    const local = state.licenses[0];
    if (!local) throw new Error('Missing test license');
    local['device_id'] = 'new-device';
    await expect(authorizeConnectedAccount(request(TA), 'broker-read')).rejects.toThrow('central_installation_mismatch');
  });
  it('Binance read key cannot deposit, close or withdraw even with a write token', async () => {
    await expect(authorizeConnectedAccount(request(TB, TOKEN_B), 'broker-write')).rejects.toThrow('unauthorized');
  });
  it('customer A token cannot choose customer B by forging X-Ecosystem-Tenant', async () => {
    await expect(authorizeConnectedAccount(request(TB), 'broker-read')).rejects.toThrow('invalid_account_token');
  });
  it('a shared read key alone never falls back to a global account', async () => {
    const r = new Request('https://mt5.test/api/public/broker', { headers: { Authorization: 'Bearer test-read-key' } });
    await expect(authorizeConnectedAccount(r, 'broker-read')).rejects.toThrow('ecosystem_tenant_required');
  });
  it('preserved unmapped accounts are denied, not automatically assigned to a customer', async () => {
    state.bindings = [];
    await expect(authorizeConnectedAccount(request(TA), 'broker-read')).rejects.toThrow('account_id_required');
    expect(state.bindings).toEqual([]);
  });
  it('central licensing denial blocks a previously valid local connection', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: false, reason: 'revoked', expiresAt: null }));
    await expect(authorizeConnectedAccount(request(TA), 'broker-read')).rejects.toThrow('central_license_denied');
  });
  it('rejects a central license UUID that differs from the tenant UUID', () => {
    expect(() => verifiedCentralReply(reply(TB), identityA)).toThrow('central_identity_mismatch');
  });
  it('rejects malformed or failure replies even with ok fields present', () => {
    expect(() => verifiedCentralReply({ ok: true }, identityA)).toThrow();
    expect(() => verifiedCentralReply({ ok: false, reason: 'expired', expiresAt: null }, identityA)).toThrow();
  });
  it('treats 400 and 401 from the authority as denied', async () => {
    for (const status of [400, 401]) {
      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      await expect(resolveTenant(identityA)).rejects.toThrow('central_license_denied');
    }
  });
  it('reports a relay outage separately from invalid broker credentials', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await expect(resolveTenant(identityA)).rejects.toThrow('central_license_denied');
    fetchMock.mockRejectedValue(new TypeError('network'));
    await expect(resolveTenant(identityA)).rejects.toBeInstanceOf(TenantAuthorityUnavailable);
    expect(accountAuthorizationFailure(new TenantAuthorityUnavailable())).toMatchObject({ status: 503, body: { error: 'central_licensing_unavailable' } });
  });
  it('broker response carries the matching tenant at top level', () => {
    const view = brokerView({ accountId: A, tenantId: TA, shared: toShared(freshAccountState(A, 1800000000000)), logs: [], full: true, result: null, serverTime: 1800000000000 });
    expect(view.tenantId).toBe(TA);
    expect(view.account.balance).toBe(0);
  });
  it('withdrawal records, verification and receipts carry the source central tenant', () => {
    const t: Transfer = { accountId: A, tenantId: TA, transferId: 'transfer-a', sourceAccount: 'a', address: 'TKnownAddress', walletId: 'wallet-a', debitUsd: 100, creditUsdt: 100, status: 'debited', delivery: 'pending', attempts: 0, createdAt: '2026-11-27T12:00:00Z' };
    expect(publicTransfer(t).tenantId).toBe(TA);
    expect(verificationView(t).tenantId).toBe(TA);
    expect(receiptBody(t)).toMatchObject({ tenantId: TA, accountId: A, debitUsd: 100, creditUsdt: 100 });
  });
  it('resolves a Binance destination with the source tenant before any debit', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true, walletId: 'wallet-a', tenantId: TA }));
    expect(await binanceeClient(A).resolve('TKnownAddress')).toEqual({ kind: 'ok', walletId: 'wallet-a' });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get('X-Ecosystem-Tenant')).toBe(TA);
    expect(JSON.parse(String(init.body))).toMatchObject({ tenantId: TA, asset: 'USDT', network: 'TRC20' });
  });
  it('a Binance wallet resolved for another tenant never authorizes a debit', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true, walletId: 'wallet-b', tenantId: TB }));
    expect(await binanceeClient(A).resolve('TKnownAddress')).toEqual({ kind: 'unavailable' });
  });
});