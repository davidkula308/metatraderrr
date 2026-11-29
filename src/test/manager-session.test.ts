import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encode, hex, sha } from '@/lib/licensing/crypto';

const fixture = vi.hoisted(() => ({ credential: '', sessions: new Map<string, string>(), key: '' }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: async () => ({ data: true, error: null }),
  from(table: string) {
    let hash = '', deleting = false;
    const query = {
      select: () => query,
      eq: (column: string, value: string | number) => { if (column === 'token_hash') hash = String(value); return query; },
      delete: () => { deleting = true; return query; },
      insert: async (row: { token_hash: string; expires_at: string }) => { fixture.sessions.set(row.token_hash, row.expires_at); return { error: null }; },
      maybeSingle: async () => ({ error: null, data: table === 'license_manager_config' ? { credential_hash: fixture.credential } : fixture.sessions.has(hash) ? { expires_at: fixture.sessions.get(hash) } : null }),
      then: (resolve: (value: { error: null }) => unknown) => { if (deleting) fixture.sessions.delete(hash); return Promise.resolve(resolve({ error: null })); },
    };
    return query;
  },
} }));
import { handleLicensing, isManager, authorizeTerminal } from '@/lib/licensing/licensing.server';
function request(data: unknown, headers: Record<string, string> = {}) {
  return new Request('https://example.test/api/public/licensing', { method: 'POST', headers, body: JSON.stringify(data) });
}
describe('manager sign-ins are never persisted in browser cookies', () => {
  beforeEach(async () => {
    vi.stubGlobal('crypto', webcrypto);
    fixture.sessions.clear();
    fixture.key = 'made-up-manager-password';
    const salt = 'test-salt';
    const key = await crypto.subtle.importKey('raw', encode(fixture.key), 'PBKDF2', false, ['deriveBits']);
    fixture.credential = `${salt}:${hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encode(salt), iterations: 100000 }, key, 256))}`;
  });
  it('login clears the old cookie and returns only a versioned, server-verified token', async () => {
    const response = await handleLicensing(request({ action: 'login', identifier: fixture.key }));
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBe('mt5_license_manager=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure');
    const body = await response.json() as { managerToken: string };
    expect(body.managerToken).toMatch(/^v2\.[a-f0-9]{64}$/);
    expect(fixture.sessions.has(await sha(body.managerToken))).toBe(true);
    expect(await isManager(request({}, { 'x-license-manager': body.managerToken }))).toBe(true);
    expect(await isManager(request({}))).toBe(false);
  });
  it('previously saved cookies cannot unlock manager checks, actions or owner terminal access', async () => {
    const legacy = 'a'.repeat(64);
    fixture.sessions.set(await sha(legacy), new Date(Date.now() + 60000).toISOString());
    const headers = { cookie: `mt5_license_manager=${legacy}` };
    expect(await isManager(request({}, headers))).toBe(false);
    expect(await (await handleLicensing(request({ action: 'check' }, headers))).json()).toEqual({ allowed: false });
    expect((await handleLicensing(request({ action: 'list' }, headers))).status).toBe(401);
    await expect(authorizeTerminal(request({}, headers))).rejects.toThrow('Activate a license');
    expect(await isManager(request({}, { 'x-license-manager': legacy }))).toBe(false);
  });
  it('sign out revokes the current token and also succeeds without a saved session', async () => {
    const login = await handleLicensing(request({ action: 'login', identifier: fixture.key }));
    const body = await login.json() as { managerToken: string };
    const headers = { 'x-license-manager': body.managerToken };
    expect((await handleLicensing(request({ action: 'logout' }, headers))).status).toBe(200);
    expect(await isManager(request({}, headers))).toBe(false);
    expect((await handleLicensing(request({ action: 'logout' }))).status).toBe(200);
  });
});