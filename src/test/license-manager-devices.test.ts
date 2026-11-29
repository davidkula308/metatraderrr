import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proofMessage, sha, signature64 } from '@/lib/licensing/crypto';
const account = '11111111-1111-4111-8111-111111111111';
const fixture = vi.hoisted(() => ({ manager: false, extra: null as { device_id: string } | null, encrypted: null as string | null, rpc: vi.fn(), limit: 1 }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: fixture.rpc,
  from(table: string) {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ error: null, data:
      table === 'license_manager_sessions' ? (fixture.manager ? { expires_at: new Date(Date.now() + 60000).toISOString() } : null) :
      table === 'app_licenses' ? { status: 'active', apps: ['simulator'], expires_at: null, device_id: 'a'.repeat(64), account_access_version: 1 } :
      table === 'license_extra_devices' ? fixture.extra :
      table === 'license_device_options' ? { encrypted_key: fixture.encrypted } :
      table === 'customer_labels' ? { customer_id: 'CUSTOMER-A' } : null,
    }) };
    return query;
  },
} }));
import { handleLicensing, authorizeTerminal } from '@/lib/licensing/licensing.server';
import { encryptLicenseKey } from '@/lib/licensing/key-vault.server';
function request(body: unknown) {
  return new Request('https://example.test/api/public/licensing', { method: 'POST', headers: { 'x-license-manager': `v2.${'b'.repeat(64)}` }, body: JSON.stringify(body) });
}
async function deviceProof() {
  const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const publicKey = await webcrypto.subtle.exportKey('jwk', keys.publicKey);
  const time = String(Date.now()), nonce = webcrypto.randomUUID();
  return { app: 'simulator', id: account, time, nonce, publicKey, deviceId: await sha(`${publicKey.x}:${publicKey.y}`), signature: signature64(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, new TextEncoder().encode(proofMessage('simulator', account, time, nonce)))) };
}
describe('manager extra devices and private key access', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto); vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', 'unit-test-secret');
    fixture.manager = false; fixture.extra = null; fixture.encrypted = null; fixture.limit = 1;
    fixture.rpc.mockReset().mockImplementation(async (name: string) => ({ error: null, data: name === 'add_license_device_slot' ? ++fixture.limit : true }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it('does not let a customer add slots or reveal full keys', async () => {
    expect((await handleLicensing(request({ action: 'add-device', id: account }))).status).toBe(401);
    expect((await handleLicensing(request({ action: 'reveal-key', id: account }))).status).toBe(401);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it('adds exactly one extra device on the selected key through the atomic manager operation', async () => {
    fixture.manager = true;
    const reply = await handleLicensing(request({ action: 'add-device', id: account }));
    expect(await reply.json()).toEqual({ deviceLimit: 2 });
    expect(fixture.rpc).toHaveBeenCalledWith('add_license_device_slot', { p_account: account });
    expect(fixture.rpc).not.toHaveBeenCalledWith('reset_customer_devices', expect.anything());
  });
  it('reveals the full generated key only to a verified manager', async () => {
    fixture.manager = true; fixture.encrypted = await encryptLicenseKey('MT5-MADE-UP-FULL-KEY', account);
    const reply = await handleLicensing(request({ action: 'reveal-key', id: account }));
    expect(await reply.json()).toEqual({ key: 'MT5-MADE-UP-FULL-KEY' });
    expect(reply.headers.get('cache-control')).toBe('no-store');
  });
  it('does not fabricate missing full keys from old hashes', async () => {
    fixture.manager = true;
    expect((await handleLicensing(request({ action: 'reveal-key', id: account }))).status).toBe(409);
  });
  it('allows a registered extra device to read the same customer account', async () => {
    const proof = await deviceProof(); fixture.extra = { device_id: proof.deviceId };
    expect(await authorizeTerminal(new Request('https://example.test', { headers: { 'x-app-license': JSON.stringify(proof) } }))).toBe(account);
  });
  it('still rejects a signed but unregistered device', async () => {
    const proof = await deviceProof();
    await expect(authorizeTerminal(new Request('https://example.test', { headers: { 'x-app-license': JSON.stringify(proof) } }))).rejects.toThrow('Device not registered');
  });
});