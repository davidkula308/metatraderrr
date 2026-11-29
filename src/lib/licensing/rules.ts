export const LICENSE_APPS = ['simulator', 'remote', 'broker', 'binance'] as const;
export type LicenseApp = typeof LICENSE_APPS[number];
export function expiryFor(days: number | null, activated: boolean, now: number): string | null {
  return days === null || !activated ? null : new Date(now + days * 86_400_000).toISOString();
}
export function licenseError(row: { status: string; apps: string[]; expires_at: string | null; device_id: string | null }, device: string, app: string, now: number): string | null {
  if (row.status !== 'active') return `License ${row.status}`;
  if (!row.apps.includes(app)) return 'License does not include this app';
  if (row.expires_at && Date.parse(row.expires_at) <= now) return 'License expired';
  if (row.device_id !== device) return 'Device not registered with this key. Please contact admin to register your new device or get a new key.';
  return null;
}
