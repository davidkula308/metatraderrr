import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('licensing service deadline', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('rejects a stalled login, aborts it and allows a fresh verified retry', async () => {
    let lateReply: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { lateReply = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const client = await import('@/lib/licensing/client');
    const login = client.licensingRequest({ action: 'login', identifier: 'test-only-password' });
    const rejection = expect(login).rejects.toThrow('taking too long');
    await vi.advanceTimersByTimeAsync(15_000);
    await rejection;
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(options?.signal?.aborted).toBe(true);
    const token = `v2.${'a'.repeat(64)}`;
    lateReply?.(Response.json({ managerToken: token }));
    await vi.advanceTimersByTimeAsync(0);
    expect(await client.licenseHeaders()).toEqual({});
    fetchMock.mockResolvedValueOnce(Response.json({ managerToken: token }));
    await client.licensingRequest({ action: 'login', identifier: 'test-only-password' });
    expect(await client.licenseHeaders()).toEqual({ 'x-license-manager': token });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also times out when headers arrive but the response body stalls', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ headers: new Headers(), json: () => new Promise(() => {}) }));
    const client = await import('@/lib/licensing/client');
    const request = client.licensingRequest({ action: 'list' });
    const rejection = expect(request).rejects.toThrow('taking too long');
    await vi.advanceTimersByTimeAsync(15_000);
    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });
});