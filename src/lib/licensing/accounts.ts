import { licenseError, type LicenseApp } from './rules';

export const OWNER_ACCOUNT = '00000000-0000-4000-8000-000000000001';
export const connectionScope = (app: LicenseApp) => app === 'remote' ? 'remote' : app === 'binance' ? 'crypto-read' : app === 'broker' ? 'broker-write' : null;
export class AccountAccessError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function assertAccountConnection(
  connection: { scope: string; proof_app: string; license_version: number } | null,
  license: { status: string; apps: string[]; expires_at: string | null; device_id: string | null; account_access_version: number } | null,
  scopes: readonly string[], now: number,
) {
  if (!connection || !license) throw new AccountAccessError(401, 'customer_connection_required');
  if (!scopes.includes(connection.scope)) throw new AccountAccessError(403, 'customer_scope_denied');
  if (connection.license_version !== license.account_access_version) throw new AccountAccessError(403, 'customer_connection_expired');
  const error = licenseError(license, license.device_id ?? '', connection.proof_app, now);
  if (!license.device_id || error) throw new AccountAccessError(403, error || 'customer_device_required');
}