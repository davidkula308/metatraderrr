import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { boundedCatchUp, LIVE_CATCH_UP_MS, MAX_CATCH_UP_MS } from '@/lib/trading/terminal.server';

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
const account = '11111111-1111-4111-8111-111111111111';

describe('a saved device stays connected through temporary failures', () => {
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
  });

  it('opens the saved setup when the license service cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, account);
    expect(await client.checkOpeningAccess()).toEqual({ allowed: true });
    expect(localStorage.getItem(client.LICENSE_STORAGE)).toBe(account);
  });

  it('opens the saved setup when the service reports a temporary error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ allowed: false, error: 'License service unavailable' })));
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, account);
    expect((await client.checkOpeningAccess()).allowed).toBe(true);
  });

  it.each(['License revoked', 'License suspended', 'License expired', 'Device not registered with this key. Please contact admin to register your new device or get a new key.'])('still locks on a clear refusal: %s', async (error) => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ allowed: false, error })));
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, account);
    expect(await client.checkOpeningAccess()).toEqual({ allowed: false, error });
  });

  it('never opens a device with no saved setup, even when the service is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const client = await import('@/lib/licensing/client');
    expect((await client.checkOpeningAccess()).allowed).toBe(false);
  });

  it('re-signs with the server time when the phone clock is wrong', async () => {
    const times: number[] = [];
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: unknown, options: RequestInit) => {
      const body = JSON.parse(String(options.body)) as { proof: { time: string } };
      times.push(Number(body.proof.time));
      const serverNow = Date.now() + 3_600_000;
      const ok = Math.abs(serverNow - Number(body.proof.time)) < 60_000;
      return Response.json(ok ? { allowed: true } : { allowed: false, error: 'Device clock is incorrect. Enable automatic date and time.' }, { headers: { date: new Date(serverNow).toUTCString() } });
    }));
    const client = await import('@/lib/licensing/client');
    localStorage.setItem(client.LICENSE_STORAGE, account);
    expect((await client.checkAccess()).allowed).toBe(true);
    expect(times).toHaveLength(2);
  });
});

describe('background catch-up is bounded', () => {
  it('simulates at most the last 20 seconds of a long gap', () => {
    const now = 1_800_000_000_000;
    expect(MAX_CATCH_UP_MS).toBe(20_000);
    expect(boundedCatchUp({ lastTick: now - 20 * 60_000 }, now).lastTick).toBe(now - 20_000);
    expect(boundedCatchUp({ lastTick: now - 5_000 }, now).lastTick).toBe(now - 5_000);
    // A phone coming back after a pause replays 3 seconds, not a burst of 20.
    expect(boundedCatchUp({ lastTick: now - 15_000 }, now, LIVE_CATCH_UP_MS).lastTick).toBe(now - 3_000);
  });
});
