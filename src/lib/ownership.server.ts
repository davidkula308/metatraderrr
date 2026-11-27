export type TenantContext = { tenantId: string; appId: "mt5"; licenseId: string; installationId: string };

export function assertTenantOwned(context: TenantContext, resourceTenantId: string | null | undefined) {
  if (!context.tenantId || !resourceTenantId || context.tenantId !== resourceTenantId)
    throw new Error("Cross-tenant resource access denied");
  return true;
}

export function assertTenantTicket(context: TenantContext, ownerTenantId: string | null | undefined, ticket: string) {
  if (!ticket || !ownerTenantId) throw new Error("Invalid tenant-owned terminal resource");
  return assertTenantOwned(context, ownerTenantId);
}

export function tenantCacheKey(context: TenantContext, kind: string) {
  return `mt5:${context.tenantId}:${context.installationId}:${kind}`;
}
