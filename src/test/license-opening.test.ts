import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const account = '11111111-1111-4111-8111-111111111111';
describe('explicit customer admission lasts only for the current opening', () => {
  beforeEach(async () => {
    window.dispatchEvent(new Event('pagehide'));
    vi.resetModules();
    localStorage.clear(); sessionStorage.clear();
    vi.stubGlobal('crypto', webcrypto);
    const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const identity = { privateKey: pair.privateKey, publicKey: await webcrypto.subtle.exportKey('jwk', pair.publicKey), id: 'b'.repeat(64) };
    vi.stubGlobal('indexedDB', { open: () => {
      const request = { result: { close() {}, transaction: () => ({ objectStore: () => ({ get: () => {
        const read = { result: identity, onsuccess: null as (() => void) | null };
        queueMicrotask(() => read.onsuccess?.()); return read;
      } }) }) }, onsuccess: null as (() => void) | null };
      queueMicrotask(() => request.onsuccess?.()); return request;
    } });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: unknown, options: RequestInit) => {
      const body = JSON.parse(String(options.body)) as { action: string };
      if (body.action === 'login') return Response.json({ managerToken: `v2.${'a'.repeat(64)}` });
      if (body.action === 'generate') return Response.json({ key: 'MADE-UP-KEY', id: account, customerId: 'TEST-CUSTOMER' });
      if (body.action === 'activate') return Response.json({ id: account, customerId: 'TEST-CUSTOMER' });
      return Response.json({ allowed: true });
    }));
  });

  it('manager login and generating/copying credentials do not save or unlock a customer', async () => {
    const client = await import('@/lib/licensing/client');
    await client.licensingRequest({ action: 'login', identifier: 'made-up-manager' });
    const credentials = await client.licensingRequest({ action: 'generate' });
    expect(credentials).toHaveProperty('customerId', 'TEST-CUSTOMER');
    const calls = vi.mocked(fetch).mock.calls.length;
    expect((await client.checkOpeningAccess()).allowed).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(calls);
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBeNull();
    expect(localStorage.getItem('mt5:customer-id')).toBeNull();
  });

  it('submitting both customer values explicitly saves and admits the customer', async () => {
    const client = await import('@/lib/licensing/client');
    await client.activateDevice({ key: 'MADE-UP-KEY', customerId: 'TEST-CUSTOMER' });
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBe(account);
    expect(localStorage.getItem('mt5:customer-id')).toBe('TEST-CUSTOMER');
    expect((await client.checkOpeningAccess()).allowed).toBe(true);
  });

  it('expiry never replaces the open screen, even after internal navigation, but locks after closure', async () => {
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, account);
    expect((await client.checkOpeningAccess()).allowed).toBe(true);
    vi.mocked(fetch).mockImplementation(async () => Response.json({ allowed: false, error: 'License expired' }));
    // Server authorization remains fresh and fails on expiry.
    expect((await client.checkAccess()).allowed).toBe(false);
    expect((await client.checkOpeningAccess()).allowed).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(await client.checkOpeningAccess()).toEqual({ allowed: false, error: 'License expired' });
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBe(account);
  });

  it('a cached approval cannot unlock an expired license on a new document', async () => {
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, account);
    localStorage.setItem('mt5-license-ok', '1');
    vi.mocked(fetch).mockImplementation(async () => Response.json({ allowed: false, error: 'License expired' }));
    expect((await client.checkOpeningAccess()).allowed).toBe(false);
  });

  it('explicit removal locks immediately instead of inheriting the open-screen admission', async () => {
    const client = await import('@/lib/licensing/client');
    await client.activateDevice({ key: 'MADE-UP-KEY', customerId: 'TEST-CUSTOMER' });
    await client.removeDeviceLicense();
    expect((await client.checkOpeningAccess()).allowed).toBe(false);
  });
});