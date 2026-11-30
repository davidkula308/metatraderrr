import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { proofMessage, sha, signature64 } from '@/lib/licensing/crypto';

const fixture = vi.hoisted(() => ({ manager: false, rpc: vi.fn(), license: null as Record<string, unknown> | null }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: fixture.rpc,
  from(table: string) {
    const query = { delete: () => query, select: () => query, eq: () => query, single: async () => ({ error: null, data: fixture.license }), maybeSingle: async () => ({ error: null, data:
      table === 'license_manager_sessions' ? (fixture.manager ? { expires_at: new Date(Date.now() + 60000).toISOString() } : null) :
      table === 'app_licenses' ? fixture.license : table === 'customer_labels' ? { customer_id: 'CUSTOMER-A' } : null,
    }) };
    return query;
  },
} }));
import { handleLicensing, authorizeTerminal } from '@/lib/licensing/licensing.server';

const account = '11111111-1111-4111-8111-111111111111';
async function proof(id = 'activate') {
  const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const publicKey = await webcrypto.subtle.exportKey('jwk', keys.publicKey);
  const time = String(Date.now()), nonce = webcrypto.randomUUID();
  return { app: 'simulator', id, time, nonce, publicKey, deviceId: await sha(`${publicKey.x}:${publicKey.y}`),
    signature: signature64(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, new TextEncoder().encode(proofMessage('simulator', id, time, nonce)))),
  };
}
function request(body: unknown) {
  return new Request('https://example.test/api/public/licensing', { method: 'POST', headers: { 'x-license-manager': `v2.${'a'.repeat(64)}` }, body: JSON.stringify(body) });
}
describe('device activation authority', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto); fixture.manager = false; fixture.license = null;
    fixture.rpc.mockReset().mockImplementation(async (name: string) => ({ error: null, data: name.includes('bind') || name === 'manager_activate_current_device' ? { id: account, customerId: 'CUSTOMER-A' } : true }));
  });
  it('normal activation uses the submitted Customer ID and key with the signed current device', async () => {
    const device = await proof();
    const reply = await handleLicensing(request({ action: 'activate', key: ' MT5-TEST-LICENSE ', customerId: ' customer-a ', proof: device }));
    expect(reply.status).toBe(200);
    expect(fixture.rpc).toHaveBeenCalledWith('customer_license_bind', expect.objectContaining({ p_hash: await sha('MT5-TEST-LICENSE'), p_customer: 'CUSTOMER-A', p_device: device.deviceId, p_app: 'simulator' }));
  });
  it('current-device overwrite is unavailable without a verified manager session', async () => {
    expect((await handleLicensing(request({ action: 'activate-current-device', id: account, proof: await proof() }))).status).toBe(401);
    expect(fixture.rpc).not.toHaveBeenCalledWith('manager_activate_current_device', expect.anything());
  });
  it('accepts a full key and Customer ID pasted with mobile spaces, invisible characters and typographic hyphens', async () => {
    const reply = await handleLicensing(request({ action: 'activate', key: '\u200B mt5\u2011test\u2011license \n', customerId: ' customer\u2013a\uFEFF ', proof: await proof() }));
    expect(reply.status).toBe(200);
    expect(fixture.rpc).toHaveBeenCalledWith('customer_license_bind', expect.objectContaining({ p_hash: await sha('MT5-TEST-LICENSE'), p_customer: 'CUSTOMER-A' }));
  });
  it('rejects a key suffix before consuming a nonce or registering a device', async () => {
    const reply = await handleLicensing(request({ action: 'activate', key: 'ABCD1234', customerId: 'CUSTOMER-A', proof: await proof() }));
    expect(reply.status).toBe(400);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it('accepts the License Manager paired clipboard text in each activation field', async () => {
    const copied = 'Customer ID: CUSTOMER-A\nLicense key: MT5-TEST-LICENSE';
    const reply = await handleLicensing(request({ action: 'activate', key: copied, customerId: copied, proof: await proof() }));
    expect(reply.status).toBe(200);
    expect(fixture.rpc).toHaveBeenCalledWith('customer_license_bind', expect.objectContaining({ p_hash: await sha('MT5-TEST-LICENSE'), p_customer: 'CUSTOMER-A' }));
  });
  it('rejects malformed device proofs without binding a customer', async () => {
    const device = await proof();
    const reply = await handleLicensing(request({ action: 'activate', key: 'MT5-TEST-LICENSE', customerId: 'CUSTOMER-A', proof: { ...device, nonce: 'not-a-uuid' } }));
    expect(reply.status).toBe(400);
    expect(fixture.rpc).not.toHaveBeenCalled();
  });
  it('a signed manager overwrite uses the atomic current-device operation for only the selected license', async () => {
    fixture.manager = true; const device = await proof();
    expect((await handleLicensing(request({ action: 'activate-current-device', id: account, proof: device }))).status).toBe(200);
    expect(fixture.rpc).toHaveBeenCalledWith('manager_activate_current_device', { p_account: account, p_device: device.deviceId, p_key: expect.objectContaining({ kty: 'EC' }) });
  });
  it('a manager token does not turn an activated customer into the owner account', async () => {
    fixture.manager = true; const device = await proof(account);
    fixture.license = { status: 'active', apps: ['simulator'], expires_at: null, device_id: device.deviceId, account_access_version: 1 };
    const req = new Request('https://example.test', { headers: { 'x-license-manager': `v2.${'a'.repeat(64)}`, 'x-app-license': JSON.stringify(device) } });
    expect(await authorizeTerminal(req)).toBe(account);
  });
  it('license checking validates the selected license even while a manager is signed in', async () => {
    fixture.manager = true;
    const reply = await handleLicensing(request({ action: 'check', proof: await proof(account) }));
    expect(await reply.json()).toEqual({ allowed: false, error: 'Activate a license to continue' });
  });
  it('current-device display returns only the key suffix for the verified simulator device', async () => {
    const device = await proof(account);
    fixture.license = { key_label: 'TEST1234', customer: 'Test A', status: 'active', apps: ['simulator'], expires_at: null, device_id: device.deviceId, account_access_version: 1, key_hash: 'must-not-return' };
    const reply = await handleLicensing(request({ action: 'current-device', proof: device }));
    expect(reply.status).toBe(200);
    expect(await reply.json()).toEqual({ keyLabel: 'TEST1234', customer: 'Test A', customerId: 'CUSTOMER-A', expiresAt: null });
  });
  it('a manager cannot display a different device’s key using an unrelated device proof', async () => {
    fixture.manager = true;
    fixture.license = { status: 'active', apps: ['simulator'], expires_at: null, device_id: 'b'.repeat(64), account_access_version: 1 };
    expect((await handleLicensing(request({ action: 'current-device', proof: await proof(account) }))).status).toBe(403);
  });
  it('removal only releases the account and simulator device named in a fresh signed proof', async () => {
    const device = await proof(account);
    expect((await handleLicensing(request({ action: 'remove-current-device', proof: device }))).status).toBe(200);
    expect(fixture.rpc).toHaveBeenCalledWith('remove_current_simulator_license', { p_account: account, p_device: device.deviceId });
    expect(fixture.rpc).not.toHaveBeenCalledWith('reset_customer_devices', expect.anything());
  });
  it('failed registration removal is not reported as successful', async () => {
    fixture.rpc.mockImplementation(async (name: string) => ({ error: null, data: name !== 'remove_current_simulator_license' }));
    expect((await handleLicensing(request({ action: 'remove-current-device', proof: await proof(account) }))).status).toBe(403);
  });
});