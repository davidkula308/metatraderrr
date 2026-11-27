import { describe, expect, it } from 'vitest';
import { PAIRING_LIFETIME_MS, pairingScopes, requirePairingLicense } from '@/lib/trading/pairing-rules';
const license = { status: 'active', apps: ['simulator', 'broker', 'remote'], expires_at: null, device_id: 'device-a', account_access_version: 3 };
describe('private app-link rules', () => {
  it('a link code expires in five minutes', () => expect(PAIRING_LIFETIME_MS).toBe(300000));
  it('Exness receives only its broker connection', () => expect(pairingScopes('exness')).toEqual(['broker-write']));
  it('Remote and High Frequency Bot receive only remote control access', () => expect(pairingScopes('remote')).toEqual(['remote']));
  it('Binancee cannot trade or withdraw directly through its read connection', () => expect(pairingScopes('binancee')).toEqual(['broker-read', 'crypto-read']));
  it('a license without remote permission cannot link the controller', () => expect(() => requirePairingLicense({ ...license, apps: ['simulator', 'broker'] }, 'remote', 3, 0)).toThrow());
  it('a license without broker permission cannot link Binancee', () => expect(() => requirePairingLicense({ ...license, apps: ['simulator', 'remote'] }, 'binancee', 3, 0)).toThrow());
  it('a reset invalidates a previously generated code', () => expect(() => requirePairingLicense(license, 'exness', 2, 0)).toThrow());
  it('a suspended license cannot link', () => expect(() => requirePairingLicense({ ...license, status: 'suspended' }, 'exness', 3, 0)).toThrow());
  it('an expired license cannot link', () => expect(() => requirePairingLicense({ ...license, expires_at: '2026-11-27T00:00:00Z' }, 'exness', 3, Date.parse('2026-11-27T06:40:00Z'))).toThrow());
  it('an active authorized license can link', () => expect(() => requirePairingLicense(license, 'exness', 3, 0)).not.toThrow());
});