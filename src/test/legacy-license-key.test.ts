import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha } from '@/lib/licensing/crypto';

const account = '11111111-1111-4111-8111-111111111111';
const fixture = vi.hoisted(() => ({ manager: false, saved: null as string | null, failed: false, rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: fixture.rpc,
  from() {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ error: null, data: fixture.manager ? { expires_at: new Date(Date.now() + 60000).toISOString() } : null }) };
    return query;
  },
} }));
import { handleLicensing } from '@/lib/licensing/licensing.server';
import { decryptLicenseKey } from '@/lib/licensing/key-vault.server';

const request = () => new Request('https://example.test/api/public/licensing', {
  method: 'POST', headers: { 'x-license-manager': `v2.${'b'.repeat(64)}` }, body: JSON.stringify({ action: 'replace-legacy-key', id: account }),
});

describe('legacy license key replacement', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', 'unit-test-secret');
    fixture.manager = true; fixture.saved = null; fixture.failed = false;
    fixture.rpc.mockReset().mockImplementation(async (_name: string, parameters: { p_encrypted: string }) => {
      if (fixture.failed) return { error: { message: 'private database diagnostic' }, data: null };
      fixture.saved ??= parameters.p_encrypted;
      return { error: null, data: fixture.saved };
    });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it('requires a fresh verified manager session', async () => {
    fixture.manager = false;
    expect((await handleLicensing(request())).status).toBe(401);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it('saves a new encrypted key and matching activation hash for only the selected customer', async () => {
    const response = await handleLicensing(request());
    const body = await response.json() as { key: string };
    expect(body.key).toMatch(/^MT5-(?:[A-F0-9]{8}-){3}[A-F0-9]{8}$/);
    expect(fixture.saved).not.toBeNull();
    if (!fixture.saved) throw new Error('Replacement was not saved');
    expect(await decryptLicenseKey(fixture.saved, account)).toBe(body.key);
    expect(fixture.rpc).toHaveBeenCalledExactlyOnceWith('replace_legacy_license_key', {
      p_account: account, p_hash: await sha(body.key), p_label: body.key.slice(-8), p_encrypted: fixture.saved,
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('returns the same durable key after repeated requests instead of rotating it again', async () => {
    const first = await (await handleLicensing(request())).json() as { key: string };
    const second = await (await handleLicensing(request())).json() as { key: string };
    expect(second.key).toBe(first.key);
    expect(fixture.rpc).toHaveBeenCalledTimes(2);
  });
  it('fails closed without exposing storage diagnostics', async () => {
    fixture.failed = true;
    const response = await handleLicensing(request());
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain('private database diagnostic');
    expect(fixture.saved).toBeNull();
  });
  it('does not change the old key if private encryption is unavailable', async () => {
    vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', '');
    expect((await handleLicensing(request())).status).toBe(403);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
});