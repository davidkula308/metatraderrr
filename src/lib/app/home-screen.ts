import { getState } from '@/lib/trading/store';

let manifestUrl: string | null = null;

/** Point the page at the freshly saved manifest/icon so the phone stops using its cached copy. */
export function refreshHomeScreenLinks(name: string, v: string | number = Date.now()) {
  const set = (sel: string, make: () => HTMLElement, attr: string, val: string) => {
    let el = document.head.querySelector(sel) as HTMLElement | null;
    if (!el) { el = make(); document.head.appendChild(el); }
    el.setAttribute(attr, val);
  };
  const link = (rel: string) => () => Object.assign(document.createElement("link"), { rel });
  const meta = (n: string) => () => Object.assign(document.createElement("meta"), { name: n });
  const icon = getState().admin.appIcon || new URL(`/app-icon.png?v=${v}`, location.origin).href;
  const oldUrl = manifestUrl;
  manifestUrl = URL.createObjectURL(new Blob([JSON.stringify({
    id: new URL('/', location.origin).href,
    name, short_name: name, start_url: new URL('/', location.origin).href,
    scope: new URL('/', location.origin).href, display: 'standalone',
    background_color: getComputedStyle(document.body).backgroundColor,
    theme_color: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || getComputedStyle(document.body).backgroundColor,
    icons: [{ src: icon, sizes: '512x512', purpose: 'any' }],
  })], { type: 'application/manifest+json' }));
  set('link[rel="manifest"]', link("manifest"), "href", manifestUrl);
  if (oldUrl) URL.revokeObjectURL(oldUrl);
  set('link[rel="apple-touch-icon"]', link("apple-touch-icon"), "href", icon);
  set('meta[name="apple-mobile-web-app-title"]', meta("apple-mobile-web-app-title"), "content", name);
  set('meta[name="application-name"]', meta("application-name"), "content", name);
  const fav = document.head.querySelector('link[rel="icon"]');
  if (fav) { fav.setAttribute("href", icon); fav.removeAttribute("type"); }
}


/** Keep every phone's page pointing at the admin's current icon (also used as the browser tab icon). */
export function brandingVersion(icon: string) {
  let h = 0;
  for (let i = 0; i < icon.length; i += 97) h = (h * 31 + icon.charCodeAt(i)) | 0;
  return `${icon.length}-${h >>> 0}`;
}
