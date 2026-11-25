export const encode = (value: string) => new TextEncoder().encode(value);
export function hex(bytes: ArrayBuffer) { return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join(''); }
export async function sha(value: string) { return hex(await crypto.subtle.digest('SHA-256', encode(value))); }
export function proofMessage(app: string, id: string, time: string, nonce: string) { return `${app}:${id}:${time}:${nonce}`; }
export function signature64(buffer: ArrayBuffer) { return btoa(String.fromCharCode(...new Uint8Array(buffer))); }
export function signatureBytes(value: string) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
