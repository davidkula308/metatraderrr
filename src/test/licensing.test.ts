import { describe, expect, it } from 'vitest';
import { expiryFor, licenseError } from '@/lib/licensing/rules';
const now = Date.UTC(2026, 10, 25, 12);
const active = { status: 'active', apps: ['simulator', 'remote', 'broker'], expires_at: null, device_id: 'device-one' };
describe('License sales rules', () => {
  it('allows the registered device', () => expect(licenseError(active, 'device-one', 'simulator', now)).toBeNull());
  it('rejects a second device with the contact-admin message', () => expect(licenseError(active, 'device-two', 'simulator', now)).toBe('Device not registered with this key. Please contact admin to register your new device or get a new key.'));
  it('30 days is exactly 30 days from activation or renewal', () => expect(expiryFor(30, true, now)).toBe('2026-12-25T12:00:00.000Z'));
  it('lifetime has no expiry', () => expect(expiryFor(null, true, now)).toBeNull());
  it('custom seven-day term ends in seven days', () => expect(expiryFor(7, true, now)).toBe('2026-12-02T12:00:00.000Z'));
  it('unused licenses do not lose time before activation', () => expect(expiryFor(30, false, now)).toBeNull());
  it('suspension immediately denies access', () => expect(licenseError({ ...active, status: 'suspended' }, 'device-one', 'simulator', now)).toBe('License suspended'));
  it('revocation denies access', () => expect(licenseError({ ...active, status: 'revoked' }, 'device-one', 'simulator', now)).toBe('License revoked'));
  it('expires at the boundary, not one request later', () => expect(licenseError({ ...active, expires_at: new Date(now).toISOString() }, 'device-one', 'simulator', now)).toBe('License expired'));
  it('allows all three apps on an all-app license', () => {
    for (const app of ['simulator', 'remote', 'broker']) expect(licenseError(active, 'device-one', app, now)).toBeNull();
  });
  it('denies an app omitted from the license', () => expect(licenseError({ ...active, apps: ['simulator'] }, 'device-one', 'broker', now)).toBe('License does not include this app'));
  it('resetting a device denies the previous device', () => expect(licenseError({ ...active, device_id: null }, 'device-one', 'simulator', now)).toContain('Device not registered'));
});
