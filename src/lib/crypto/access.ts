export class CryptoAccessError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export interface CryptoAccount {
  accountId: string;
  tenantId: string;
  sourceAccount: string;
  subject: string;
  installation: string;
}

export function assertCustomerConnection(
  connection: { scope: string; license_version: number } | null,
  license: { status: string; apps: string[]; expires_at: string | null; account_access_version: number; device_id: string | null } | null,
  mapping: { tenant_id: string; central_license_id: string } | null,
  scopes: readonly string[], now: number,
) {
  if (!connection || !scopes.includes(connection.scope)) throw new CryptoAccessError(401, "customer_connection_required");
  if (!license || license.status !== "active" || !license.apps.includes("broker") || !license.device_id ||
    (license.expires_at && Date.parse(license.expires_at) <= now) || connection.license_version !== license.account_access_version) {
    throw new CryptoAccessError(403, "customer_license_invalid");
  }
  if (!mapping || mapping.tenant_id !== mapping.central_license_id) throw new CryptoAccessError(403, "customer_mapping_required");
}

export function assertCentralCustomer(body: unknown, tenantId: string) {
  const value = body as { ok?: unknown; licenseId?: unknown } | null;
  if (value?.ok !== true) throw new CryptoAccessError(403, "customer_license_invalid");
  if (typeof value.licenseId !== "string") throw new CryptoAccessError(503, "central_customer_identity_missing");
  if (value.licenseId !== tenantId) throw new CryptoAccessError(403, "customer_mismatch");
}