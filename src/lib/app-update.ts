/** Android app wrapper bridge (present only inside the installed app). */
interface AndroidBridge {
  versionCode: () => number;
  reload: () => void;
  clearCacheAndReload: () => void;
  downloadApk?: () => void;
}

export const APP_ORIGIN = "https://metatraderrr.lovable.app";
export const APK_URL = `${APP_ORIGIN}/downloads/tradesim5.apk`;

/** Native updates must come from the published installation, never a preview host. */
export function downloadApk() {
  const bridge = androidBridge();
  if (bridge?.downloadApk) bridge.downloadApk();
  else window.location.assign(`${APK_URL}?t=${Date.now()}`);
}

export function androidBridge(): AndroidBridge | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { AndroidApp?: AndroidBridge }).AndroidApp ?? null;
}

export function isAndroidApp(): boolean {
  return androidBridge() !== null;
}

/** Script and stylesheet files the page was built with; they change name whenever a new version is published. */
export function assetSignature(html: string): string {
  const re = /<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g;
  const out: string[] = [];
  for (const m of html.matchAll(re)) if (m[1]) out.push(m[1]);
  return [...new Set(out)].sort().join("|");
}

let baseline: Promise<{ path: string; sig: string } | null> | null = null;

async function pageSignature(path: string): Promise<string | null> {
  try {
    const res = await fetch(`${path}${path.includes("?") ? "&" : "?"}update=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    return res.ok ? assetSignature(await res.text()) || null : null;
  } catch {
    return null;
  }
}

/** Remember which version this page is running (call once when the app starts). */
export function captureBaseline() {
  if (baseline || typeof window === "undefined") return;
  const path = window.location.pathname;
  baseline = pageSignature(path).then((sig) => (sig ? { path, sig } : null));
}

export type UpdateResult =
  | { kind: "updating" }
  | { kind: "latest" }
  | { kind: "newApk"; url: string }
  | { kind: "offline" };

/**
 * Check the site for a newer version. When one exists the app clears its saved files and
 * reloads; when the Android wrapper itself is outdated, the caller offers the new APK.
 */
export async function fetchLatestUpdate(): Promise<UpdateResult> {
  captureBaseline();
  const base = await baseline;
  const fresh = await pageSignature(base?.path ?? "/");
  if (fresh === null) return { kind: "offline" };

  const bridge = androidBridge();
  if (bridge) {
    try {
      const response = await fetch(`${APP_ORIGIN}/downloads/app.json?t=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Update information unavailable');
      const info = (await response.json()) as {
        versionCode: number;
        url: string;
      };
      if (Number.isSafeInteger(info.versionCode) && info.versionCode > bridge.versionCode()) return { kind: "newApk", url: APK_URL };
    } catch {
      /* no app info: just refresh the site */
    }
  }

  // Always clear saved files and reload: the installed app may be showing an old saved copy
  // even when the site reports the same version, so "already latest" must never block a refresh.
  void base;
  await applyUpdate();
  return { kind: "updating" };
}

export async function applyUpdate() {
  try {
    if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
  } catch {
    /* nothing cached */
  }
  const bridge = androidBridge();
  setTimeout(() => {
    if (bridge) bridge.clearCacheAndReload();
    else window.location.reload();
  }, 600);
}
