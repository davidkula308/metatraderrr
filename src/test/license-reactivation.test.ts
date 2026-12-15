import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const account = '11111111-1111-4111-8111-111111111111';
const fixture = vi.hoisted(() => ({ manager: true, status: 'revoked', collision: false, update: vi.fn(), filters: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: fixture.rpc,
  from(table: string) {
    let writing = false;
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => { if (writing) fixture.filters(column, value); return query; },
      update: (patch: { status: string }) => { writing = true; fixture.update(patch); return query; },
      single: async () => ({ error: null, data: { id: account, status: fixture.status, activated_at: '2026-01-01T00:00:00Z' } }),
      maybeSingle: async () => {
        if (table === 'license_manager_sessions') return { error: null, data: fixture.manager ? { expires_at: new Date(Date.now() + 60000).toISOString() } : null };
        if (writing && !fixture.collision) { fixture.status = 'active'; return { error: null, data: { id: account } }; }
        return { error: null, data: null };
      },
    };
    return query;
  },
} }));
import { handleLicensing } from '@/lib/licensing/licensing.server';
const request = (change = 'reactivate') => new Request('https://example.test/api/public/licensing', {
  method: 'POST', headers: { 'x-license-manager': `v2.${'b'.repeat(64)}` }, body: JSON.stringify({ action: 'update', id: account, change }),
});

describe('revoked key reactivation', () => {
  beforeEach(() => { vi.stubGlobal('crypto', webcrypto); fixture.manager = true; fixture.status = 'revoked'; fixture.collision = false; vi.clearAllMocks(); });
  afterEach(() => vi.unstubAllGlobals());
  it('requires verified manager authorization', async () => {
    fixture.manager = false;
    expect((await handleLicensing(request())).status).toBe(401);
    expect(fixture.update).not.toHaveBeenCalled();
  });
  it('changes only status, preserving the key, expiry, devices, account and revoked app versions', async () => {
    const response = await handleLicensing(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(fixture.update).toHaveBeenCalledExactlyOnceWith({ status: 'active' });
    expect(fixture.filters).toHaveBeenCalledWith('id', account);
    expect(fixture.filters).toHaveBeenCalledWith('status', 'revoked');
    expect(fixture.rpc).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('allows a retry after the first restoration succeeded', async () => {
    expect((await handleLicensing(request())).status).toBe(200);
    expect((await handleLicensing(request())).status).toBe(200);
    expect(fixture.update).toHaveBeenCalledTimes(2);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it('does not overwrite a concurrent status change', async () => {
    fixture.collision = true;
    const response = await handleLicensing(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'License changed elsewhere. Refresh and try again.' });
    expect(fixture.status).toBe('revoked');
  });
  it('still blocks other edits on a revoked key', async () => {
    expect((await handleLicensing(request('resume'))).status).toBe(409);
    expect(fixture.update).not.toHaveBeenCalled();
  });
  it('does not use reactivation to resume a suspended key', async () => {
    fixture.status = 'suspended';
    expect((await handleLicensing(request())).status).toBe(409);
    expect(fixture.update).not.toHaveBeenCalled();
  });
});
