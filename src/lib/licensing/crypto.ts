export const encode = (value: string) => new TextEncoder().encode(value);
/** Mobile clipboard formatting is not part of a generated customer credential. */
export function normalizeLicenseCredential(value: string) {
  return value.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, '-').replace(/\s+/g, '').toUpperCase();
}
function copiedCredential(value: string, label: string) {
  const matches = [...value.matchAll(new RegExp(`(?:^|\\n)[ \\t]*${label}:[ \\t]*([^\\r\\n]+)`, 'gi'))];
  // Accept the manager's paired clipboard format, never guess between duplicates.
  return normalizeLicenseCredential(matches.length === 1 ? matches[0]?.[1] ?? value : value);
}
export const normalizeLicenseKey = (value: string) => copiedCredential(value, 'License key');
export const normalizeCustomerId = (value: string) => copiedCredential(value, 'Customer ID');
export function hex(bytes: ArrayBuffer) { return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join(''); }
export async function sha(value: string) { return hex(await crypto.subtle.digest('SHA-256', encode(value))); }
export function proofMessage(app: string, id: string, time: string, nonce: string) { return `${app}:${id}:${time}:${nonce}`; }
export function signature64(buffer: ArrayBuffer) { return btoa(String.fromCharCode(...new Uint8Array(buffer))); }
export function signatureBytes(value: string) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
