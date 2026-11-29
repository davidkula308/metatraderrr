import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_ORIGIN, APK_URL, assetSignature, downloadApk, fetchLatestUpdate } from "@/lib/app-update";

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("fetch latest updates", () => {
  it("sees a new version when the published files change", () => {
    const v1 = '<link rel="stylesheet" href="/assets/styles-a1.css"><script type="module" src="/assets/index-a1.js"></script>';
    const v2 = '<link rel="stylesheet" href="/assets/styles-a1.css"><script type="module" src="/assets/index-b2.js"></script>';
    expect(assetSignature(v1)).not.toBe(assetSignature(v2));
  });
  it("reports up to date when the files are the same", () => {
    const html = '<script src="/assets/index-a1.js"></script><link href="/assets/s.css" rel="stylesheet">';
    expect(assetSignature(html)).toBe(assetSignature(html + "<p>other text</p>"));
  });
  it("downloads the published APK from a browser rather than a preview installation", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    downloadApk();
    expect(assign).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/metatraderrr\.lovable\.app\/downloads\/tradesim5\.apk\?t=\d+$/));
  });
  it("uses the installed wrapper to open the APK download", () => {
    const nativeDownload = vi.fn();
    vi.stubGlobal("window", { AndroidApp: { downloadApk: nativeDownload } });
    downloadApk();
    expect(nativeDownload).toHaveBeenCalledOnce();
  });
  it("detects newer published APKs and ignores a different download address in the reply", async () => {
    vi.stubGlobal("window", { location: { pathname: "/settings" }, AndroidApp: { versionCode: () => 3 } });
    const fetcher = vi.fn(async (url: string) => url.includes("app.json")
      ? new Response(JSON.stringify({ versionCode: 4, url: "https://example.com/unsafe.apk" }))
      : new Response('<script src="/assets/current.js"></script>'));
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchLatestUpdate()).toEqual({ kind: "newApk", url: APK_URL });
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining(`${APP_ORIGIN}/downloads/app.json`), expect.objectContaining({ cache: "no-store", signal: expect.any(AbortSignal) }));
  });
  it("refreshes native web content even at the same APK version without removing saved activation", async () => {
    vi.useFakeTimers();
    const clearCacheAndReload = vi.fn();
    localStorage.setItem('mt5:license:v1', '11111111-1111-4111-8111-111111111111');
    localStorage.setItem('mt5sim:interface:v1', 'ios');
    vi.stubGlobal("window", { location: { pathname: "/settings" }, AndroidApp: { versionCode: () => 5, clearCacheAndReload } });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes('app.json')
      ? Response.json({ versionCode: 5 }) : new Response('<script src="/assets/current.js"></script>')));
    const updates = await import('@/lib/app-update');
    expect(await updates.fetchLatestUpdate()).toEqual({ kind: 'updating' });
    await vi.advanceTimersByTimeAsync(600);
    expect(clearCacheAndReload).toHaveBeenCalledOnce();
    expect(localStorage.getItem('mt5:license:v1')).toBe('11111111-1111-4111-8111-111111111111');
    expect(localStorage.getItem('mt5sim:interface:v1')).toBe('ios');
  });
  it("reports a failed fetch instead of pretending that updates succeeded", async () => {
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { pathname: '/settings', reload } });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    const updates = await import('@/lib/app-update');
    expect(await updates.fetchLatestUpdate()).toEqual({ kind: 'offline' });
    expect(reload).not.toHaveBeenCalled();
  });
  it("rejects an error page as a valid update response", async () => {
    vi.stubGlobal('window', { location: { pathname: '/settings' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Service unavailable</html>')));
    const updates = await import('@/lib/app-update');
    expect(await updates.fetchLatestUpdate()).toEqual({ kind: 'offline' });
  });
});
