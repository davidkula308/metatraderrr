import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const account = '11111111-1111-4111-8111-111111111111';
const customerId = 'TEST-CUSTOMER';
const managerToken = `v2.${'a'.repeat(64)}`;

describe('one-time customer setup survives reopening without saving manager sign-in', () => {
  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear(); sessionStorage.clear();
    vi.stubGlobal('crypto', webcrypto);
    const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const identity = { privateKey: keys.privateKey, publicKey: await webcrypto.subtle.exportKey('jwk', keys.publicKey), id: 'b'.repeat(64) };
    vi.stubGlobal('indexedDB', { open: () => {
      const request = { result: { close() {}, transaction: () => ({ objectStore: () => ({ get: () => {
        const read = { result: identity, onsuccess: null as (() => void) | null };
        queueMicrotask(() => read.onsuccess?.());
        return read;
      } }) }) }, onsuccess: null as (() => void) | null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    } });
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: vi.fn().mockResolvedValue(true) } });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: unknown, options: RequestInit) => {
      const body = JSON.parse(String(options.body)) as { action: string };
      if (body.action === 'activate') return Response.json({ id: account, customerId });
      if (body.action === 'login') return Response.json({ managerToken });
      return Response.json({ allowed: true });
    }));
  });

  it('reuses the saved customer and signing identity after reload without another activation', async () => {
    const client = await import('@/lib/licensing/client');
    await client.activateDevice({ key: 'MT5-TEST', customerId });
    const first = JSON.parse((await client.licenseHeaders())['x-app-license'] ?? '{}') as Record<string, unknown>;
    await client.licensingRequest({ action: 'login', identifier: 'test-manager' });
    vi.resetModules();
    vi.mocked(fetch).mockClear();
    const reopened = await import('@/lib/licensing/client');
    expect(await reopened.checkAccess()).toEqual({ allowed: true });
    const headers = await reopened.licenseHeaders();
    const next = JSON.parse(headers['x-app-license'] ?? '{}') as Record<string, unknown>;
    expect(localStorage.getItem(reopened.LICENSE_STORAGE)).toBe(account);
    expect(localStorage.getItem('mt5:customer-id')).toBe(customerId);
    expect(next['id']).toBe(account);
    expect(next['deviceId']).toBe(first['deviceId']);
    expect(next['publicKey']).toEqual(first['publicKey']);
    expect(next['nonce']).not.toBe(first['nonce']);
    expect(headers['x-license-manager']).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/public/licensing', expect.objectContaining({ body: expect.stringContaining('"action":"check"') }));
  });

  it('manager sign-out keeps customer activation and saved configuration intact', async () => {
    const client = await import('@/lib/licensing/client');
    await client.activateDevice({ key: 'MT5-TEST', customerId });
    localStorage.setItem('mt5:interface', 'ios');
    localStorage.setItem('mt5sim:local:v2', JSON.stringify({ chart: { symbol: 'BTCUSD' } }));
    await client.licensingRequest({ action: 'login', identifier: 'test-manager' });
    await client.licensingRequest({ action: 'logout' });
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBe(account);
    expect(localStorage.getItem('mt5:customer-id')).toBe(customerId);
    expect(localStorage.getItem('mt5:interface')).toBe('ios');
    expect(JSON.parse(localStorage.getItem('mt5sim:local:v2') ?? '{}')).toEqual({ chart: { symbol: 'BTCUSD' } });
    expect((await client.licenseHeaders())['x-license-manager']).toBeUndefined();
    expect(await client.checkAccess()).toEqual({ allowed: true });
  });

  it('requests persistent storage but retains activation if the browser refuses it', async () => {
    vi.mocked(navigator.storage.persist).mockRejectedValue(new Error('Not supported'));
    const client = await import('@/lib/licensing/client');
    await expect(client.activateDevice({ key: 'MT5-TEST', customerId })).resolves.toEqual({ id: account, customerId });
    expect(navigator.storage.persist).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBe(account);
    expect(localStorage.getItem('mt5-license-ok')).toBe('1');
  });
});