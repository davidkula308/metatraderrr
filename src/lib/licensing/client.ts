import { normalizeCustomerId, normalizeLicenseKey, proofMessage, sha, signature64 } from './crypto';
import { clearClientAccount } from '@/lib/trading/store';
import { z } from 'zod';
export const LICENSE_STORAGE = 'mt5:license:v1';
export const LICENSE_REMOVED = 'mt5:license:removed';
interface Identity { privateKey: CryptoKey; publicKey: JsonWebKey; id: string; activation?: { id: string; customerId: string } }
let identityPromise: Promise<Identity> | null = null;
// Manager authority lasts only in this document's memory, never browser storage.
let managerToken: string | null = null;
// Screen admission is document-only, separate from fresh server authorization.
let admittedCustomer: string | null = null;
// Phones with a wrong clock sign proofs with the server's time, learned from its replies.
let serverClockOffset = 0;
function learnServerClock(response: Response) {
  const stamp = Date.parse(response.headers.get('date') ?? '');
  if (!Number.isFinite(stamp)) return;
  const offset = stamp - Date.now();
  serverClockOffset = Math.abs(offset) > 20_000 ? offset : 0;
}
/** Only a clear refusal locks a saved device; outages and slow networks never ask for the key again. */
const DEFINITE_DENIAL = /^License (revoked|suspended|expired)|not registered|does not include this app|Activate a license|Enter (a|another|your) /i;
function forgetOpeningAccess() { admittedCustomer = null; }
function admitCustomer(id: string) {
  admittedCustomer = id;
  window.addEventListener('pagehide', forgetOpeningAccess, { once: true });
}
export function forgetManagerSession() { managerToken = null; }
function managerHeaders(): Record<string, string> {
  return managerToken ? { 'x-license-manager': managerToken } : {};
}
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
  identityPromise = identityPromise.catch(error => { identityPromise = null; throw error; });
  return identityPromise;
}
async function saveActivation(activation: Identity['activation']) {
  const device = await deviceIdentity();
  const saved: Identity = { privateKey: device.privateKey, publicKey: device.publicKey, id: device.id, ...(activation ? { activation } : {}) };
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('mt5-license-device', 1);
    open.onerror = () => reject(new Error('Device storage is unavailable'));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('identity', 'readwrite');
        tx.objectStore('identity').put(saved, 'device');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = tx.onabort = () => { db.close(); reject(new Error('Could not save customer setup')); };
      } catch (error) { db.close(); reject(error); }
    };
  });
  identityPromise = Promise.resolve(saved);
}
async function savedLicenseId() {
  if (localStorage.getItem(LICENSE_REMOVED) === '1') return null;
  const id = localStorage.getItem(LICENSE_STORAGE);
  if (id) return id;
  let device: Identity;
  try { device = await deviceIdentity(); } catch { return null; }
  const saved = activationResult.safeParse(device.activation);
  if (!saved.success || localStorage.getItem(LICENSE_REMOVED) === '1') return null;
  // Backup identifies the account only; fresh signed server verification still gates opening/actions.
  localStorage.setItem(LICENSE_STORAGE, saved.data.id);
  localStorage.setItem('mt5:customer-id', saved.data.customerId);
  return saved.data.id;
}
export async function deviceProof(id = 'activate') {
  const device = await deviceIdentity();
  const time = String(Date.now() + serverClockOffset), nonce = crypto.randomUUID();
  const signature = signature64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, device.privateKey, new TextEncoder().encode(proofMessage('simulator', id, time, nonce))));
  return { app: 'simulator' as const, id, time, nonce, signature, deviceId: device.id, publicKey: device.publicKey };
}
export async function licenseHeaders(): Promise<Record<string, string>> {
  if (typeof window === 'undefined') return {};
  if (localStorage.getItem(LICENSE_REMOVED) === '1') throw new Error('Enter a license key to continue');
  const id = await savedLicenseId();
  if (!id) return managerHeaders();
  const proof = await deviceProof(id);
  return { ...managerHeaders(), 'x-app-license': JSON.stringify(proof) };
}
export async function licensingRequest<T>(data: unknown): Promise<T> {
  const action = typeof data === 'object' && data !== null && 'action' in data ? data.action : null;
  // Never let a stalled service leave activation or manager controls busy forever.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (action === 'login') forgetManagerSession();
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('License service is taking too long to respond. Please try again.'));
        controller.abort();
      }, 15_000);
    });
    const request = async () => {
      const response = await fetch('/api/public/licensing', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', ...managerHeaders() }, body: JSON.stringify(data), signal: controller.signal });
      learnServerClock(response);
      const result = await response.json() as T & { error?: string; managerToken?: string; signedOut?: boolean };
      return { response, result };
    };
    // Include body reading in the deadline; a response with a stalled body also hangs.
    const { response, result } = await Promise.race([request(), timeout]);
    if (response.status === 401) forgetManagerSession();
    if (!response.ok) throw new Error(result.error || 'License service unavailable');
    if (action === 'login') {
      if (!result.managerToken || !/^v2\.[a-f0-9]{64}$/.test(result.managerToken)) throw new Error('Manager sign-in unavailable');
      managerToken = result.managerToken;
      // Also discard authority when the document enters the back/forward cache.
      window.addEventListener('pagehide', forgetManagerSession, { once: true });
    }
    if (result.signedOut) forgetManagerSession();
    return result;
  } finally {
    clearTimeout(timer);
    if (action === 'logout' || action === 'remove-current-device') forgetManagerSession();
  }
}
export async function checkAccess() {
  if (localStorage.getItem(LICENSE_REMOVED) === '1') return { allowed: false, error: 'Enter another license key to continue' };
  const id = await savedLicenseId();
  const ask = async () => licensingRequest<{ allowed: boolean; manager?: boolean; error?: string }>({ action: 'check', ...(id ? { proof: await deviceProof(id) } : {}) });
  const first = await ask();
  // The first reply teaches this phone the server's time; sign once more with it.
  return !first.allowed && id && /clock/i.test(first.error ?? '') && serverClockOffset ? ask() : first;
}

/** Manager login/copying never admits a customer; expiry is checked on each opening. */
export async function checkOpeningAccess(): Promise<{ allowed: boolean; error?: string }> {
  const id = await savedLicenseId();
  if (!id || localStorage.getItem(LICENSE_REMOVED) === '1') {
    forgetOpeningAccess();
    return { allowed: false, error: 'Enter your Customer ID and license key to unlock' };
  }
  if (admittedCustomer === id) return { allowed: true };
  let access: { allowed: boolean; manager?: boolean; error?: string };
  try { access = await checkAccess(); }
  catch { access = { allowed: false, error: 'License service unavailable' }; }
  // A different activation/removal during verification cannot admit the old account.
  if (localStorage.getItem(LICENSE_STORAGE) !== id || localStorage.getItem(LICENSE_REMOVED) === '1') return { allowed: false };
  if (access.allowed && !access.manager) {
    const customerId = localStorage.getItem('mt5:customer-id');
    if (customerId) { try { await saveActivation({ id, customerId }); } catch { /* retain existing local setup */ } }
    admitCustomer(id);
    return { allowed: true };
  }
  if (!access.allowed && !access.manager && !DEFINITE_DENIAL.test(access.error ?? 'Enter')) {
    // Temporary failure: open the saved setup; every account request is still verified by the server.
    admitCustomer(id);
    return { allowed: true };
  }
  return { allowed: false, error: access.error || 'Enter your Customer ID and license key to unlock' };
}

export interface CurrentDeviceLicense { keyLabel: string; customer: string; customerId: string; expiresAt: string | null; createdAt?: string }
export async function currentDeviceLicense(): Promise<CurrentDeviceLicense | null> {
  const id = await savedLicenseId();
  if (!id || localStorage.getItem(LICENSE_REMOVED) === '1') return null;
  return licensingRequest<CurrentDeviceLicense>({ action: 'current-device', proof: await deviceProof(id) });
}
/** The full key is read back only for this registered installation, with a fresh device proof. */
export async function deviceLicenseKey(): Promise<string> {
  const id = await savedLicenseId();
  if (!id || localStorage.getItem(LICENSE_REMOVED) === '1') throw new Error('No active key saved on this device.');
  const result = await licensingRequest<{ key: string }>({ action: 'device-key', proof: await deviceProof(id) });
  return result.key;
}
/** Forget only this installation's saved authority; do not revoke or reset customer records. */
export async function removeDeviceLicense() {
  const id = await savedLicenseId();
  if (id) await licensingRequest({ action: 'remove-current-device', proof: await deviceProof(id) });
  forgetOpeningAccess();
  localStorage.setItem(LICENSE_REMOVED, '1');
  try { await saveActivation(undefined); } catch { /* explicit removal marker prevents recovery */ }
  localStorage.removeItem(LICENSE_STORAGE);
  localStorage.removeItem('mt5:customer-id');
  localStorage.removeItem('mt5-license-ok');
  localStorage.removeItem('mt5sim:adminCode');
  sessionStorage.removeItem('mt5sim:adminCode');
  clearClientAccount();
  // Manager authority must not reopen the owner terminal after local removal.
  try { await licensingRequest({ action: 'logout' }); } catch { /* local lock remains enforced */ }
}

const activationResult = z.object({ id: z.uuid(), customerId: z.string().min(4) });
/** Verify before replacing local authority; failed activation preserves the old license. */
export async function activateDevice(request: { key: string; customerId: string } | { id: string }) {
  const proof = await deviceProof();
  const result = activationResult.parse(await licensingRequest(
    'id' in request
      ? { action: 'activate-current-device', id: request.id, proof }
      : { action: 'activate', key: normalizeLicenseKey(request.key), customerId: normalizeCustomerId(request.customerId), proof },
  ));
  const access = await licensingRequest<{ allowed: boolean; error?: string }>({ action: 'check', proof: await deviceProof(result.id) });
  if (!access.allowed) throw new Error(access.error || 'Activation could not be verified');
  clearClientAccount();
  localStorage.setItem(LICENSE_STORAGE, result.id);
  localStorage.setItem('mt5:customer-id', result.customerId);
  localStorage.setItem('mt5-license-ok', '1');
  localStorage.removeItem(LICENSE_REMOVED);
  admitCustomer(result.id);
  try { await saveActivation(result); } catch { /* keep the verified local setup if backup storage is unavailable */ }
  // Ask supported browsers to protect the saved installation identity from eviction.
  // This never stores manager authority, and a refusal must not undo activation.
  try { await navigator.storage?.persist?.(); } catch { /* browser keeps its normal storage policy */ }
  return result;
}
