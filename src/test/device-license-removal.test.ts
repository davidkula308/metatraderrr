import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAccess, currentDeviceLicense, licenseHeaders, LICENSE_REMOVED, LICENSE_STORAGE, removeDeviceLicense } from '@/lib/licensing/client';
import { getState, setState } from '@/lib/trading/store';
import { webcrypto } from 'node:crypto';

vi.stubGlobal('crypto', webcrypto);
vi.stubGlobal('indexedDB', { open: () => {
  const request: { result: unknown; onsuccess?: () => void } = { result: { close() {}, transaction: () => ({ objectStore: () => ({ get: () => {
    const read: { result?: unknown; onsuccess?: () => void } = {};
    void webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']).then(async keys => {
      read.result = { privateKey: keys.privateKey, publicKey: await webcrypto.subtle.exportKey('jwk', keys.publicKey), id: 'a'.repeat(64) };
      read.onsuccess?.();
    });
    return read;
  } }) }) } };
  queueMicrotask(() => request.onsuccess?.());
  return request;
} });

describe('remove the saved key from this device', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LICENSE_STORAGE, '11111111-1111-4111-8111-111111111111');
    localStorage.setItem('mt5:customer-id', 'TEST-CUSTOMER');
    localStorage.setItem('mt5-license-ok', '1');
    localStorage.setItem('mt5sim:adminCode', 'test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ok: true })));
  });
  it('clears the saved license/customer and account cache, but retains interface preferences', async () => {
    localStorage.setItem('mt5:interface', 'ios');
    setState(s => ({ ...s, account: { ...s.account, name: 'Test A', balance: 123 } }));
    await removeDeviceLicense();
    for (const key of [LICENSE_STORAGE, 'mt5:customer-id', 'mt5-license-ok', 'mt5sim:adminCode']) expect(localStorage.getItem(key)).toBeNull();
    expect(getState().account.balance).toBe(0);
    expect(getState().account.name).toBe('');
    expect(localStorage.getItem('mt5:interface')).toBe('ios');
    expect(fetch).toHaveBeenCalledWith('/api/public/licensing', expect.objectContaining({ body: JSON.stringify({ action: 'logout' }) }));
  });
  it('requires another key even if a manager cookie would otherwise grant access', async () => {
    await removeDeviceLicense();
    vi.mocked(fetch).mockClear();
    expect(await checkAccess()).toEqual({ allowed: false, error: 'Enter another license key to continue' });
    await expect(licenseHeaders()).rejects.toThrow('Enter a license key');
    expect(await currentDeviceLicense()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps the device locked when manager sign-out cannot reach the server', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ok: true })).mockRejectedValue(new Error('Offline'));
    await removeDeviceLicense();
    expect(localStorage.getItem(LICENSE_REMOVED)).toBe('1');
    expect((await checkAccess()).allowed).toBe(false);
  });
  it('preserves the saved key if signed registration removal fails', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('Offline'));
    await expect(removeDeviceLicense()).rejects.toThrow('Offline');
    expect(localStorage.getItem(LICENSE_STORAGE)).toBe('11111111-1111-4111-8111-111111111111');
    expect(localStorage.getItem(LICENSE_REMOVED)).toBeNull();
  });
});