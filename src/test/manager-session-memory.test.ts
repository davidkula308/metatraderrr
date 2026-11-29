import { beforeEach, describe, expect, it, vi } from 'vitest';

const token = `v2.${'a'.repeat(64)}`;
describe('manager authority is confined to the current document', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear(); sessionStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: unknown, options: RequestInit) => {
      const body = JSON.parse(String(options.body)) as { action: string };
      return Response.json(body.action === 'login' ? { ok: true, managerToken: token } : { ok: true });
    }));
  });
  it('login works through memory headers without writing any browser storage', async () => {
    const client = await import('@/lib/licensing/client');
    const local = vi.spyOn(Storage.prototype, 'setItem');
    await client.licensingRequest({ action: 'login', identifier: 'made-up-manager-password' });
    expect(await client.licenseHeaders()).toEqual({ 'x-license-manager': token });
    await client.licensingRequest({ action: 'list' });
    expect(fetch).toHaveBeenLastCalledWith('/api/public/licensing', expect.objectContaining({ headers: { 'content-type': 'application/json', 'x-license-manager': token } }));
    expect(local).not.toHaveBeenCalled();
    local.mockRestore();
  });
  it('a fresh document cannot restore manager access', async () => {
    const client = await import('@/lib/licensing/client');
    await client.licensingRequest({ action: 'login', identifier: 'made-up-manager-password' });
    expect(await client.licenseHeaders()).toHaveProperty('x-license-manager', token);
    vi.resetModules();
    const reopened = await import('@/lib/licensing/client');
    expect(await reopened.licenseHeaders()).toEqual({});
  });
  it('page exit clears authority even when the browser retains the document', async () => {
    const client = await import('@/lib/licensing/client');
    await client.licensingRequest({ action: 'login', identifier: 'made-up-manager-password' });
    window.dispatchEvent(new Event('pagehide'));
    expect(await client.licenseHeaders()).toEqual({});
  });
  it('failed server sign-out still removes local manager access', async () => {
    const client = await import('@/lib/licensing/client');
    await client.licensingRequest({ action: 'login', identifier: 'made-up-manager-password' });
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Offline'));
    await expect(client.licensingRequest({ action: 'logout' })).rejects.toThrow('Offline');
    expect(await client.licenseHeaders()).toEqual({});
  });
  it('reopening the manager requires a fresh login without removing customer activation', async () => {
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, '11111111-1111-4111-8111-111111111111');
    await client.licensingRequest({ action: 'login', identifier: 'made-up-manager-password' });
    client.forgetManagerSession();
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBe('11111111-1111-4111-8111-111111111111');
    localStorage.removeItem(client.LICENSE_STORAGE);
    expect(await client.licenseHeaders()).toEqual({});
  });
});