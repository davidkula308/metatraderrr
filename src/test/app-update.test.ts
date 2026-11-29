import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_ORIGIN, APK_URL, assetSignature, downloadApk, fetchLatestUpdate } from "@/lib/app-update";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining(`${APP_ORIGIN}/downloads/app.json`), { cache: "no-store" });
  });
});
