import { AccountAccessError } from './account-scope';

export const PAIRING_LIFETIME_MS = 5 * 60 * 1000;
export const PAIRING_TARGETS = ['exness', 'remote', 'binancee'] as const;
export type PairingTarget = typeof PAIRING_TARGETS[number];
export function pairingScopes(target: PairingTarget): ('broker-read' | 'broker-write' | 'remote' | 'crypto-read')[] {
  if (target === 'exness') return ['broker-write'];
  if (target === 'remote') return ['remote'];
  return ['broker-read', 'crypto-read'];
}
export function pairingApp(target: PairingTarget) { return target === 'remote' ? 'remote' : 'broker'; }
export function requirePairingLicense(license: { status: string; apps: string[]; expires_at: string | null; device_id: string | null; account_access_version: number }, target: PairingTarget, version: number, now: number) {
  if (license.status !== 'active' || !license.device_id || license.account_access_version !== version
    || !license.apps.includes(pairingApp(target)) || (license.expires_at !== null && Date.parse(license.expires_at) <= now)) {
    throw new AccountAccessError('invalid_pairing_license');
  }
}