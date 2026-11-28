import { CUSTOMER_STORAGE } from './customer';
import { proofMessage, sha, signature64 } from './crypto';
export const LICENSE_STORAGE = 'mt5:license:v1';
interface Identity { privateKey: CryptoKey; publicKey: JsonWebKey; id: string }
let identityPromise: Promise<Identity> | null = null;
function deviceIdentity(): Promise<Identity> {
  if (identityPromise) return identityPromise;
  identityPromise = new Promise((resolve, reject) => {
    const open = indexedDB.open('mt5-license-device', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('identity');
    open.onerror = () => reject(new Error('Device storage is unavailable'));
    open.onsuccess = async () => {
      const db = open.result;
      try {
        const existing = await new Promise<Identity | undefined>((done, fail) => {
          const req = db.transaction('identity').objectStore('identity').get('device');
          req.onsuccess = () => done(req.result as Identity | undefined);
          req.onerror = () => fail(new Error('Could not read device identity'));
        });
        if (existing) { resolve(existing); return; }
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey);
        const identity = { privateKey: pair.privateKey, publicKey, id: await sha(`${publicKey.x}:${publicKey.y}`) };
        await new Promise<void>((done, fail) => {
          const tx = db.transaction('identity', 'readwrite');
          tx.objectStore('identity').put(identity, 'device');
          tx.oncomplete = () => done(); tx.onerror = () => fail(new Error('Could not save device identity'));
        });
        resolve(identity);
      } catch (error) { reject(error); } finally { db.close(); }
    };
  });
  return identityPromise;
}
export async function deviceProof(id = 'activate') {
  const device = await deviceIdentity();
  const time = String(Date.now()), nonce = crypto.randomUUID();
  const signature = signature64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, device.privateKey, new TextEncoder().encode(proofMessage('simulator', id, time, nonce))));
  return { app: 'simulator' as const, id, time, nonce, signature, deviceId: device.id, publicKey: device.publicKey };
}
export async function licenseHeaders(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {};
  const id = localStorage.getItem(LICENSE_STORAGE);
  if (!id) return {};
  const proof = await deviceProof(id);
  return { 'x-app-license': JSON.stringify(proof), 'x-customer-id': localStorage.getItem(CUSTOMER_STORAGE) ?? '' };
}
export async function licensingRequest<T>(data: unknown): Promise<T> {
  const response = await fetch('/api/public/licensing', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'License service unavailable');
  return result;
}
export async function checkAccess() {
  const id = localStorage.getItem(LICENSE_STORAGE);
  return licensingRequest<{ allowed: boolean; manager?: boolean; customerId?: string; usedApps?: string[]; error?: string }>({ action: 'check', ...(localStorage.getItem(CUSTOMER_STORAGE) ? { customerId: localStorage.getItem(CUSTOMER_STORAGE) } : {}), ...(id ? { proof: await deviceProof(id) } : {}) });
}
