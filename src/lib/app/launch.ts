const LAUNCH_KEY = "mt5:launched";
let fresh: boolean | undefined;

/** True for a new app open, false for a page reload in the same session. Browser only. */
export function isFreshLaunch(): boolean {
  if (fresh === undefined) {
    try {
      fresh = sessionStorage.getItem(LAUNCH_KEY) !== "1";
      sessionStorage.setItem(LAUNCH_KEY, "1");
    } catch {
      fresh = false;
    }
  }
  return fresh;
}

/** Pages a fresh launch never redirects away from. */
export function keepsLaunchPage(pathname: string) {
  return pathname === "/" || pathname.startsWith("/admin") || pathname.startsWith("/licenses");
}

export function resetLaunchForTests() {
  fresh = undefined;
}
