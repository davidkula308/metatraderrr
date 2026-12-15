import { z } from 'zod';
import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { encode, hex, normalizeCustomerId, normalizeLicenseKey, proofMessage, sha, signatureBytes } from './crypto';
import { expiryFor, licenseError, LICENSE_APPS } from './rules';
import { OWNER_ACCOUNT, connectionScope } from './accounts';
import { encryptLicenseKey, decryptLicenseKey } from './key-vault.server';
import { installationConnection } from './connections.server';

const credential = z.string().min(8).max(128);
const publicKey = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().regex(/^[A-Za-z0-9_-]{43}$/), y: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const proofSchema = z.object({ app: z.enum(LICENSE_APPS), id: z.union([z.literal('activate'), z.uuid()]), time: z.string().regex(/^\d{13}$/), nonce: z.uuid(), signature: z.string().max(128), deviceId: z.string().regex(/^[a-f0-9]{64}$/), publicKey });
const term = z.number().int().min(1).max(36500).nullable();
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('login'), identifier: credential }),
  z.object({ action: z.literal('logout') }),
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('reveal-key'), id: z.uuid() }),
  z.object({ action: z.literal('replace-legacy-key'), id: z.uuid() }),
  z.object({ action: z.literal('add-device'), id: z.uuid() }),
  z.object({ action: z.literal('activate'), key: z.string().transform(normalizeLicenseKey).pipe(z.string().min(10).max(100)), customerId: z.string().transform(normalizeCustomerId).pipe(z.string().min(4).max(80)).optional(), proof: proofSchema }),
  z.object({ action: z.literal('connect'), proof: proofSchema }),
  z.object({ action: z.literal('check'), proof: proofSchema.optional() }),
  z.object({ action: z.literal('current-device'), proof: proofSchema }),
  z.object({ action: z.literal('device-key'), proof: proofSchema }),
  z.object({ action: z.literal('remove-current-device'), proof: proofSchema }),
  z.object({ action: z.literal('generate'), customer: z.string().max(80), days: term, apps: z.array(z.enum(LICENSE_APPS)).min(1).max(4) }),
  z.object({ action: z.literal('update'), id: z.uuid(), change: z.enum(['suspend', 'resume', 'reactivate', 'revoke', 'term', 'device', 'apps']), days: term.optional(), apps: z.array(z.enum(LICENSE_APPS)).min(1).max(4).optional() }),
  z.object({ action: z.literal('identifier'), current: credential, replacement: credential }),
  z.object({ action: z.literal('pair'), id: z.uuid(), target: z.enum(['remote', 'exness', 'binance']) }),
  z.object({ action: z.literal('activate-current-device'), id: z.uuid(), proof: proofSchema }),
]);
const SESSION_COOKIE = 'mt5_license_manager';
const cookieValue = (request: Request) => request.headers.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
const sessionCookie = (value: string, age: number, request: Request) => `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
async function throttle(request: Request, area: string, max: number) {
  const address = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const { data, error } = await db.rpc('license_rate_allow', { p_bucket: `${area}:${await sha(address)}`, p_limit: max });
  if (error) throw new Error('License service unavailable');
  if (!data) throw new Error('Too many attempts. Try again in 10 minutes.');
}
async function passwordHash(value: string, salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer)) {
  const key = await crypto.subtle.importKey('raw', encode(value), 'PBKDF2', false, ['deriveBits']);
  const hash = hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encode(salt), iterations: 100000 }, key, 256));
  return `${salt}:${hash}`;
}
async function passwordMatches(value: string, stored: string) {
  const [salt] = stored.split(':');
  if (!salt) return false;
  const actual = await passwordHash(value, salt);
  let diff = actual.length ^ stored.length;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ (stored.charCodeAt(i) || 0);
  return diff === 0;
}
async function managerCredential() {
  const loaded = await db.from('license_manager_config').select('credential_hash').eq('id', 1).maybeSingle();
  if (loaded.error) throw new Error('License service unavailable');
  if (loaded.data) return loaded.data.credential_hash;
  const initial = process.env['LICENSE_MANAGER_INITIAL_IDENTIFIER'];
  if (!initial) throw new Error('License manager is not configured');
  const hashed = await passwordHash(initial);
  const inserted = await db.from('license_manager_config').insert({ id: 1, credential_hash: hashed });
  if (!inserted.error) return hashed;
  const raced = await db.from('license_manager_config').select('credential_hash').eq('id', 1).single();
  if (!raced.data) throw new Error('License service unavailable');
  return raced.data.credential_hash;
}
export async function isManager(request: Request) {
  const token = request.headers.get('x-license-manager');
  // Legacy saved cookies/tokens never authorize a manager again.
  if (!token || !/^v2\.[a-f0-9]{64}$/.test(token)) return false;
  const { data, error } = await db.from('license_manager_sessions').select('expires_at').eq('token_hash', await sha(token)).maybeSingle();
  if (error) throw new Error('License service unavailable');
  return Boolean(data && Date.parse(data.expires_at) > Date.now());
}
async function validProof(raw: unknown) {
  const proof = proofSchema.parse(raw);
  if (Math.abs(Date.now() - Number(proof.time)) > 60000) throw new Error('Device clock is incorrect. Enable automatic date and time.');
  if (proof.deviceId !== await sha(`${proof.publicKey.x}:${proof.publicKey.y}`)) throw new Error('Device verification failed');
  try {
    const key = await crypto.subtle.importKey('jwk', proof.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signatureBytes(proof.signature), encode(proofMessage(proof.app, proof.id, proof.time, proof.nonce)));
    if (!ok) throw new Error();
  } catch { throw new Error('Device verification failed'); }
  const nonce = await db.rpc('license_consume_nonce', { p_nonce: proof.nonce });
  if (nonce.error || !nonce.data) throw new Error('Device verification expired. Try again.');
  return proof;
}
async function verifyLicense(raw: unknown, requiredApp?: string) {
  const proof = await validProof(raw);
  if (requiredApp && proof.app !== requiredApp) throw new Error('License does not include this app');
  const { data, error } = await db.from('app_licenses').select('status,apps,expires_at,device_id,account_access_version').eq('id', proof.id).maybeSingle();
  if (error) throw new Error('License service unavailable');
  if (!data) throw new Error('Activate a license to continue');
  const device = await db.from('customer_app_devices').select('device_id').eq('account_id', proof.id).eq('app', proof.app).maybeSingle();
  if (device.error) throw new Error('License service unavailable');
  let registeredDevice = device.data?.device_id ?? (proof.app === 'simulator' ? data.device_id : null);
  if (proof.app === 'simulator' && registeredDevice !== proof.deviceId) {
    const extra = await db.from('license_extra_devices').select('device_id').eq('account_id', proof.id).eq('device_id', proof.deviceId).maybeSingle();
    if (extra.error) throw new Error('License service unavailable');
    if (extra.data) registeredDevice = extra.data.device_id;
  }
  const denied = licenseError({ ...data, device_id: registeredDevice }, proof.deviceId, proof.app, Date.now());
  if (denied) throw new Error(denied);
  const label = await db.from('customer_labels').select('customer_id').eq('account_id', proof.id).maybeSingle();
  if (label.error || !label.data) throw new Error('Customer ID is not registered');
  return { allowed: true, accountId: proof.id, customerId: label.data.customer_id, expiresAt: data.expires_at, deviceId: registeredDevice, licenseVersion: data.account_access_version, app: proof.app };
}
export async function authorizeTerminal(request: Request) {
  const header = request.headers.get('x-app-license');
  if (!header && await isManager(request)) return OWNER_ACCOUNT;
  if (!header || header.length > 3000) throw new Error('Activate a license to continue');
  const access = await verifyLicense(JSON.parse(header), 'simulator');
  return access.accountId;
}
export async function handleLicensing(request: Request): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Set-Cookie': sessionCookie('', 0, request) });
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers });
  try {
    const text = await request.text();
    if (text.length > 16000) return respond({ error: 'Request too large' }, 413);
    const data = input.parse(JSON.parse(text));
    // Browser manager requests must originate here. Other apps can use a server-side proxy.
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return respond({ error: 'Origin not allowed' }, 403);
    if (data.action === 'login') {
      await throttle(request, 'manager-login', 10);
      if (!await passwordMatches(data.identifier, await managerCredential())) return respond({ error: 'Incorrect manager identifier' }, 401);
      const token = `v2.${hex(crypto.getRandomValues(new Uint8Array(32)).buffer)}`;
      const saved = await db.from('license_manager_sessions').insert({ token_hash: await sha(token), expires_at: new Date(Date.now() + 8 * 3600000).toISOString() });
      if (saved.error) throw new Error('License service unavailable');
      return respond({ ok: true, managerToken: token });
    }
    if (data.action === 'logout') {
      const token = request.headers.get('x-license-manager') || cookieValue(request);
      if (token) {
        const removed = await db.from('license_manager_sessions').delete().eq('token_hash', await sha(token));
        if (removed.error) throw new Error('License service unavailable');
      }
      return respond({ ok: true });
    }
    if (data.action === 'check') {
      if (!data.proof && await isManager(request)) return respond({ allowed: true, manager: true });
      if (!data.proof) return respond({ allowed: false });
      try { return respond(await verifyLicense(data.proof)); }
      catch (error) { return respond({ allowed: false, error: error instanceof Error ? error.message : 'License unavailable' }); }
    }
    if (data.action === 'current-device') {
      const access = await verifyLicense(data.proof, 'simulator');
      const license = await db.from('app_licenses').select('key_label,customer,created_at').eq('id', access.accountId).single();
      if (license.error || !license.data) throw new Error('License service unavailable');
      return respond({ keyLabel: license.data.key_label, customer: license.data.customer, customerId: access.customerId, expiresAt: access.expiresAt, createdAt: license.data.created_at });
    }
    if (data.action === 'device-key') {
      // Only the registered, currently licensed installation may read back its own key.
      await throttle(request, 'license-device-key', 30);
      const access = await verifyLicense(data.proof, 'simulator');
      const stored = await db.from('license_device_options').select('encrypted_key').eq('account_id', access.accountId).maybeSingle();
      if (stored.error) throw new Error('Private key storage unavailable');
      if (!stored.data?.encrypted_key) return respond({ error: 'This older key cannot be shown in full. Ask the License Manager for a replacement key.' }, 409);
      return respond({ key: await decryptLicenseKey(stored.data.encrypted_key, access.accountId) });
    }
    if (data.action === 'remove-current-device') {
      const proof = await validProof(data.proof);
      if (proof.app !== 'simulator' || proof.id === 'activate') return respond({ error: 'Invalid device removal' }, 400);
      const removed = await db.rpc('remove_current_simulator_license', { p_account: proof.id, p_device: proof.deviceId });
      if (removed.error || !removed.data) throw new Error('Could not remove this device’s registration');
      const token = request.headers.get('x-license-manager') || cookieValue(request);
      if (token) await db.from('license_manager_sessions').delete().eq('token_hash', await sha(token));
      headers.set('Set-Cookie', sessionCookie('', 0, request));
      return respond({ ok: true });
    }
    if (data.action === 'activate') {
      await throttle(request, 'license-activate', 30);
      const proof = await validProof(data.proof);
      if (proof.id !== 'activate') throw new Error('Invalid activation');
      if (!data.customerId) return respond({ error: 'Enter the Customer ID supplied with your license' }, 400);
      const bound = await db.rpc('customer_license_bind', { p_hash: await sha(data.key.trim().toUpperCase()), p_customer: data.customerId.trim().toUpperCase(), p_device: proof.deviceId, p_key: proof.publicKey as Json, p_app: proof.app });
      if (bound.error) throw new Error('License service unavailable');
      const result = bound.data as { id?: string; error?: string };
      if (result.error) return respond({ error: result.error }, 403);
      return respond(result);
    }
    if (data.action === 'connect') {
      await throttle(request, 'license-connect', 30);
      const access = await verifyLicense(data.proof);
      const scope = connectionScope(access.app);
      if (!scope) return respond({ error: 'Connect from Exness, HFT or Binance' }, 400);
      const token = await installationConnection(access, scope);
      return respond({ accountToken: token, customerId: access.customerId, scope });
    }
    if (!await isManager(request)) return respond({ error: 'Manager sign-in required' }, 401);
    if (data.action === 'replace-legacy-key') {
      const key = `MT5-${hex(crypto.getRandomValues(new Uint8Array(16)).buffer).toUpperCase().match(/.{1,8}/g)?.join('-')}`;
      const encryptedKey = await encryptLicenseKey(key, data.id);
      const saved = await db.rpc('replace_legacy_license_key', { p_account: data.id, p_hash: await sha(key), p_label: key.slice(-8), p_encrypted: encryptedKey });
      if (saved.error || !saved.data) throw new Error('Could not replace this older key. No customer registration was changed.');
      // A concurrent/retried request receives the first durable replacement, not its new candidate.
      return respond({ key: await decryptLicenseKey(saved.data, data.id) });
    }
    if (data.action === 'add-device') {
      const added = await db.rpc('add_license_device_slot', { p_account: data.id });
      if (added.error || !added.data) throw new Error('Could not add an extra device');
      return respond({ deviceLimit: added.data });
    }
    if (data.action === 'reveal-key') {
      const stored = await db.from('license_device_options').select('encrypted_key').eq('account_id', data.id).maybeSingle();
      if (stored.error) throw new Error('Private key storage unavailable');
      if (!stored.data?.encrypted_key) return respond({ error: 'The original key cannot be recovered from its hash. Choose Replace lost key to save a viewable replacement for this same customer.' }, 409);
      return respond({ key: await decryptLicenseKey(stored.data.encrypted_key, data.id) });
    }
    if (data.action === 'activate-current-device') {
      const proof = await validProof(data.proof);
      if (proof.id !== 'activate' || proof.app !== 'simulator') return respond({ error: 'Invalid activation' }, 400);
      const bound = await db.rpc('manager_activate_current_device', { p_account: data.id, p_device: proof.deviceId, p_key: proof.publicKey as Json });
      if (bound.error) throw new Error('Could not activate this device. No registration was changed.');
      const result = bound.data as { id?: string; error?: string };
      if (result.error) return respond({ error: result.error }, 403);
      return respond(result);
    }
    if (data.action === 'list') {
      const list = await db.from('app_licenses').select('id,key_label,customer,apps,status,duration_days,expires_at,device_id,activated_at,last_seen_at,created_at').order('created_at', { ascending: false }).limit(1000);
      if (list.error) throw new Error('License service unavailable');
      const labels = await db.from('customer_labels').select('account_id,customer_id');
      if (labels.error) throw new Error('Could not load Customer IDs');
      const options = await db.from('license_device_options').select('account_id,device_limit,encrypted_key');
      const devices = await db.from('license_extra_devices').select('account_id,device_id');
      if (options.error || devices.error) throw new Error('Could not load registered devices');
      return respond({ licenses: list.data.map(license => ({ ...license, customerId: labels.data.find(label => label.account_id === license.id)?.customer_id ?? null, hasStoredKey: Boolean(options.data.find(option => option.account_id === license.id)?.encrypted_key), deviceLimit: options.data.find(option => option.account_id === license.id)?.device_limit ?? 1, extraDevices: devices.data.filter(device => device.account_id === license.id).map(device => device.device_id) })) });
    }
    if (data.action === 'generate') {
      const key = `MT5-${hex(crypto.getRandomValues(new Uint8Array(16)).buffer).toUpperCase().match(/.{1,8}/g)?.join('-')}`;
      const id = crypto.randomUUID();
      const encryptedKey = await encryptLicenseKey(key, id);
      const created = await db.from('app_licenses').insert({ id, key_hash: await sha(key), key_label: key.slice(-8), customer: data.customer.trim(), apps: data.apps, duration_days: data.days }).select('id').single();
      if (created.error) throw new Error('Could not generate license');
      const stored = await db.from('license_device_options').insert({ account_id: created.data.id, encrypted_key: encryptedKey });
      if (stored.error) {
        await db.from('app_licenses').delete().eq('id', created.data.id);
        throw new Error('Could not save generated key privately');
      }
      const label = await db.from('customer_labels').select('customer_id').eq('account_id', created.data.id).single();
      if (label.error) throw new Error('Could not load Customer ID');
      return respond({ key, id: created.data.id, customerId: label.data.customer_id });
    }
    if (data.action === 'pair') {
      const license = await db.from('app_licenses').select('status,apps,device_id,expires_at,account_access_version').eq('id', data.id).single();
      if (license.error) throw new Error('License not found');
      const app = data.target === 'remote' ? 'remote' : data.target === 'binance' ? 'binance' : 'broker';
      if (license.data.status !== 'active' || (license.data.expires_at && Date.parse(license.data.expires_at) <= Date.now())) return respond({ error: 'This license is not active' }, 409);
      if (!license.data.device_id) return respond({ error: 'Activate this license in MT5 first' }, 409);
      if (!license.data.apps.includes(app)) return respond({ error: `Allow ${data.target === 'remote' ? 'Remote' : data.target === 'binance' ? 'Binance' : 'Broker'} on this license first, then save apps` }, 409);
      const code = `MT5-LINK-${hex(crypto.getRandomValues(new Uint8Array(16)).buffer).toUpperCase()}`;
      const expiresAt = null;
      const options = await db.from('license_device_options').select('device_limit').eq('account_id', data.id).maybeSingle();
      if (options.error) throw new Error('Could not load device allowance');
      const maxUses = options.data?.device_limit ?? 1;
      // Keep the legacy required timestamp compatible; redemption no longer checks it.
      const saved = await db.from('account_pairings').insert({ code_hash: await sha(code), account_id: data.id, target: data.target, license_version: license.data.account_access_version, expires_at: 'infinity', max_uses: maxUses });
      if (saved.error) throw new Error('Could not create link code');
      return respond({ code, expiresAt, maxUses });
    }
    if (data.action === 'identifier') {
      if (!await passwordMatches(data.current, await managerCredential())) return respond({ error: 'Incorrect current identifier' }, 401);
      const changed = await db.from('license_manager_config').update({ credential_hash: await passwordHash(data.replacement) }).eq('id', 1);
      if (changed.error) throw new Error('Could not change identifier');
      const cleared = await db.from('license_manager_sessions').delete().neq('token_hash', '');
      if (cleared.error) throw new Error('Identifier changed; sign out of other sessions and try again');
      headers.set('Set-Cookie', sessionCookie('', 0, request));
      return respond({ ok: true, signedOut: true });
    }
    const current = await db.from('app_licenses').select('id,status,activated_at').eq('id', data.id).single();
    if (current.error) throw new Error('License not found');
    if (current.data.status === 'revoked' && data.change !== 'reactivate') return respond({ error: 'Reactivate this license before editing it.' }, 409);
    if (data.change === 'reactivate' && current.data.status !== 'revoked' && current.data.status !== 'active') return respond({ error: 'Only revoked licenses can be reactivated. Use Resume for suspended licenses.' }, 409);
    if (data.change === 'device') {
      const reset = await db.rpc('reset_customer_devices', { p_account: data.id });
      if (reset.error || !reset.data) throw new Error('Could not reset registered apps');
      return respond({ ok: true });
    }
    let patch: { status?: string; duration_days?: number | null; expires_at?: string | null; device_id?: null; device_key?: null; apps?: string[] };
    if (data.change === 'term') {
      if (data.days === undefined) throw new Error('Select a license duration');
      patch = { duration_days: data.days, expires_at: expiryFor(data.days, Boolean(current.data.activated_at), Date.now()) };
    } else if (data.change === 'apps') {
      if (!data.apps) throw new Error('Select at least one app');
      patch = { apps: data.apps };
    } else patch = { status: data.change === 'suspend' ? 'suspended' : data.change === 'resume' || data.change === 'reactivate' ? 'active' : 'revoked' };
    const updated = await db.from('app_licenses').update(patch).eq('id', data.id).eq('status', current.data.status).select('id').maybeSingle();
    if (updated.error || !updated.data) throw new Error('License changed elsewhere. Refresh and try again.');
    return respond({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      // Paths/codes only: never log keys, Customer IDs, signatures or device identity.
      console.warn('License request validation failed', error.issues.map(issue => ({ path: issue.path.join('.'), code: issue.code })));
      const field = error.issues[0]?.path[0];
      const message = field === 'key' ? 'Enter the full license key, not the short key shown in the list.'
        : field === 'customerId' ? 'Enter the Customer ID supplied with your license, not the account name.'
        : field === 'proof' ? 'This device could not send a valid verification. Enable automatic date and time, fetch the latest app updates, then try again.'
        : 'Invalid license request. Fetch the latest app updates and try again.';
      return respond({ error: message }, 400);
    }
    if (error instanceof SyntaxError) return respond({ error: 'The license request could not be read. Fetch the latest app updates and try again.' }, 400);
    return respond({ error: error instanceof Error ? error.message : 'License service unavailable' }, 403);
  }
}
