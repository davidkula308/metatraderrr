let currentManifest: string | null = null;
/** Personal branding comes from the verified account snapshot, never a public owner record. */
export function refreshHomeScreenLinks(name: string, v: string | number = Date.now(), icon = '') {
  const set = (sel: string, make: () => HTMLElement, attr: string, val: string) => {
    let el = document.head.querySelector(sel) as HTMLElement | null;
    if (!el) { el = make(); document.head.appendChild(el); }
    el.setAttribute(attr, val);
  };
  const link = (rel: string) => () => Object.assign(document.createElement("link"), { rel });
  const meta = (n: string) => () => Object.assign(document.createElement("meta"), { name: n });
  const origin = window.location.origin;
  const iconUrl = icon || `${origin}/app-icon.png?v=${v}`;
  const dark = document.documentElement.classList.contains('dark');
  const themeColor = dark ? '#000000' : '#ffffff';
  const manifest = URL.createObjectURL(new Blob([JSON.stringify({ id: `${origin}/`, name, short_name: name, start_url: `${origin}/`, scope: `${origin}/`, display: 'standalone', background_color: themeColor, theme_color: themeColor, icons: [{ src: iconUrl, sizes: '512x512', purpose: 'any' }] })], { type: 'application/manifest+json' }));
  set('link[rel="manifest"]', link("manifest"), "href", manifest);
  if (currentManifest) URL.revokeObjectURL(currentManifest);
  currentManifest = manifest;
  set('link[rel="apple-touch-icon"]', link("apple-touch-icon"), "href", iconUrl);
  set('meta[name="theme-color"]', meta('theme-color'), 'content', themeColor);
  set('meta[name="apple-mobile-web-app-title"]', meta("apple-mobile-web-app-title"), "content", name);
  set('meta[name="application-name"]', meta("application-name"), "content", name);
  const fav = document.head.querySelector('link[rel="icon"]');
  if (fav) { fav.setAttribute("href", iconUrl); fav.removeAttribute("type"); }
}


/** Keep every phone's page pointing at the admin's current icon (also used as the browser tab icon). */
export function brandingVersion(icon: string) {
  let h = 0;
  for (let i = 0; i < icon.length; i += 97) h = (h * 31 + icon.charCodeAt(i)) | 0;
  return `${icon.length}-${h >>> 0}`;
}
