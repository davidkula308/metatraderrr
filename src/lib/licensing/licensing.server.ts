import { z } from 'zod';
import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { encode, hex, proofMessage, sha, signatureBytes } from './crypto';
import { expiryFor, licenseError, LICENSE_APPS } from './rules';
import { customerIdSchema } from './customer';
import { customerForAccount, customerApps, requireAccountCustomer } from './customer.server';
import { OWNER_ACCOUNT_ID } from '@/lib/trading/account-scope';
import { authorizeAccountTenant, resolveTenant, TenantAuthorityUnavailable } from '@/lib/tenant.server';

const credential = z.string().min(8).max(128);
const publicKey = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string().regex(/^[A-Za-z0-9_-]{43}$/), y: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const proofSchema = z.object({ app: z.enum(LICENSE_APPS), id: z.union([z.literal('activate'), z.uuid()]), time: z.string().regex(/^\d{13}$/), nonce: z.uuid(), signature: z.string().max(128), deviceId: z.string().regex(/^[a-f0-9]{64}$/), publicKey });
const term = z.number().int().min(1).max(36500).nullable();
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('login'), identifier: credential }),
  z.object({ action: z.literal('logout') }),
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('activate'), key: z.string().min(10).max(100), customerId: customerIdSchema, proof: proofSchema }),
  z.object({ action: z.literal('check'), customerId: customerIdSchema.optional(), proof: proofSchema.optional() }),
  z.object({ action: z.literal('generate'), customer: z.string().max(80), days: term, apps: z.array(z.enum(LICENSE_APPS)).min(1).max(4) }),
  z.object({ action: z.literal('update'), id: z.uuid(), change: z.enum(['suspend', 'resume', 'revoke', 'term', 'device', 'apps']), days: term.optional(), apps: z.array(z.enum(LICENSE_APPS)).min(1).max(4).optional() }),
  z.object({ action: z.literal('identifier'), current: credential, replacement: credential }),
  z.object({ action: z.literal('mapTenant'), accountId: z.uuid(), licenseId: z.uuid(), subjectId: z.string().min(1).max(200), installationId: z.string().min(1).max(200), reviewed: z.literal(true) }),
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
  const token = cookieValue(request);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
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
export async function verifyLicense(raw: unknown, requiredApp?: string) {
  const proof = await validProof(raw);
  if (requiredApp && proof.app !== requiredApp) throw new Error('License does not include this app');
  const { data, error } = await db.from('app_licenses').select('status,apps,expires_at,device_id,account_access_version').eq('id', proof.id).maybeSingle();
  if (error) throw new Error('License service unavailable');
  if (!data) throw new Error('Activate a license to continue');
  const device = await db.from('customer_app_devices').select('device_id').eq('account_id', proof.id).eq('app', proof.app).maybeSingle();
  const denied = licenseError({ ...data, device_id: device.data?.device_id ?? null }, proof.deviceId, proof.app, Date.now());
  if (denied) throw new Error(denied);
  if (!device.data) throw new Error('Device verification failed');
  return { allowed: true, expiresAt: data.expires_at, deviceId: proof.deviceId, accountId: proof.id, licenseVersion: data.account_access_version, proofApp: proof.app };
}
export async function authorizeTerminal(request: Request) {
  if (await isManager(request)) return OWNER_ACCOUNT_ID;
  const header = request.headers.get('x-app-license');
  if (!header || header.length > 3000) throw new Error('Activate a license to continue');
  const verified = await verifyLicense(JSON.parse(header), 'simulator');
  await requireAccountCustomer(verified.accountId, request.headers.get('x-customer-id'));
  await authorizeAccountTenant(verified.accountId);
  return verified.accountId;
}
export async function handleLicensing(request: Request): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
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
      const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      const saved = await db.from('license_manager_sessions').insert({ token_hash: await sha(token), expires_at: new Date(Date.now() + 8 * 3600000).toISOString() });
      if (saved.error) throw new Error('License service unavailable');
      headers.set('Set-Cookie', sessionCookie(token, 8 * 3600, request));
      return respond({ ok: true });
    }
    if (data.action === 'check') {
      if (await isManager(request)) return respond({ allowed: true, manager: true, accountId: OWNER_ACCOUNT_ID });
      if (!data.proof) return respond({ allowed: false });
      try {
        const verified = await verifyLicense(data.proof);
        const customerId = await requireAccountCustomer(verified.accountId, data.customerId);
        const tenantId = await authorizeAccountTenant(verified.accountId);
        return respond({ ...verified, customerId, usedApps: await customerApps(verified.accountId), tenantId });
      }
      catch (error) { return respond({ allowed: false, error: error instanceof Error ? error.message : 'License unavailable' }); }
    }
    if (data.action === 'activate') {
      await throttle(request, 'license-activate', 30);
      const proof = await validProof(data.proof);
      if (proof.id !== 'activate') throw new Error('Invalid activation');
      const bound = await db.rpc('customer_license_bind', { p_customer: data.customerId, p_hash: await sha(data.key.trim().toUpperCase()), p_device: proof.deviceId, p_key: proof.publicKey as Json, p_app: proof.app });
      if (bound.error) throw new Error('License service unavailable');
      const result = bound.data as { id?: string; error?: string };
      if (result.error) return respond({ error: result.error }, 403);
      return respond({ ...result, accountId: result.id });
    }
    if (!await isManager(request)) return respond({ error: 'Manager sign-in required' }, 401);
    if (data.action === 'mapTenant') {
      if (data.accountId !== OWNER_ACCOUNT_ID) {
        const { data: local } = await db.from('app_licenses').select('device_id').eq('id', data.accountId).single();
        if (!local?.device_id) return respond({ error: 'Activate this customer’s MT5 installation before reviewing ownership' }, 403);
      }
      const central = await resolveTenant({ licenseId: data.licenseId, subjectId: data.subjectId, installationId: data.installationId });
      const { data: mapped, error } = await db.rpc('tenant_review_mapping', { p_account: data.accountId, p_tenant: central.licenseId, p_subject: central.subjectId, p_installation: central.installationId });
      if (error || !mapped) return respond({ error: 'Mapping already exists or conflicts. No records were moved.' }, 409);
      return respond({ ok: true, tenantId: central.licenseId, accountId: data.accountId });
    }
    if (data.action === 'logout') {
      const token = cookieValue(request);
      if (token) await db.from('license_manager_sessions').delete().eq('token_hash', await sha(token));
      headers.set('Set-Cookie', sessionCookie('', 0, request));
      return respond({ ok: true });
    }
    if (data.action === 'list') {
      const list = await db.from('app_licenses').select('id,key_label,customer,apps,status,duration_days,expires_at,device_id,activated_at,last_seen_at,created_at').order('created_at', { ascending: false }).limit(1000);
      if (list.error) throw new Error('License service unavailable');
      return respond({ licenses: list.data?.map(row => ({ ...row, accountId: row.id })) });
    }
    if (data.action === 'generate') {
      const key = `MT5-${hex(crypto.getRandomValues(new Uint8Array(16)).buffer).toUpperCase().match(/.{1,8}/g)?.join('-')}`;
      const created = await db.from('app_licenses').insert({ key_hash: await sha(key), key_label: key.slice(-8), customer: data.customer.trim(), apps: data.apps, duration_days: data.days }).select('id').single();
      if (created.error) throw new Error('Could not generate license');
      const customerId = `CUS-${hex(crypto.getRandomValues(new Uint8Array(5)).buffer).toUpperCase()}`;
      const label = await db.from('customer_labels').insert({ customer_id: customerId, account_id: created.data.id });
      if (label.error) throw new Error('Could not assign Customer ID');
      return respond({ key, customerId, id: created.data.id });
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
    if (current.data.status === 'revoked') return respond({ error: 'Revoked licenses cannot be restored. Generate a new key.' }, 409);
    let patch: { status?: string; duration_days?: number | null; expires_at?: string | null; device_id?: null; device_key?: null; apps?: string[] };
    if (data.change === 'device') patch = { device_id: null, device_key: null };
    else if (data.change === 'term') {
      if (data.days === undefined) throw new Error('Select a license duration');
      patch = { duration_days: data.days, expires_at: expiryFor(data.days, Boolean(current.data.activated_at), Date.now()) };
    } else if (data.change === 'apps') {
      if (!data.apps) throw new Error('Select at least one app');
      patch = { apps: data.apps };
    } else patch = { status: data.change === 'suspend' ? 'suspended' : data.change === 'resume' ? 'active' : 'revoked' };
    const updated = await db.from('app_licenses').update(patch).eq('id', data.id).eq('status', current.data.status).select('id').maybeSingle();
    if (updated.error || !updated.data) throw new Error('License changed elsewhere. Refresh and try again.');
    if (data.change === 'device') {
      const devices = await db.from('customer_app_devices').delete().eq('account_id', data.id);
      if (devices.error) throw new Error('Could not reset app registrations');
    }
    return respond({ ok: true });
  } catch (error) {
    if (error instanceof TenantAuthorityUnavailable) return respond({ error: 'Binance licensing connection unavailable. No data has been changed.' }, 503);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return respond({ error: 'Invalid license request' }, 400);
    return respond({ error: error instanceof Error ? error.message : 'License service unavailable' }, 403);
  }
}
