import { z } from "zod";

const tenantMapping = z.object({
  ok: z.literal(true),
  tenantId: z.string().uuid(),
  appId: z.literal("mt5"),
  subjectId: z.string(),
  installationId: z.string().nullable().optional(),
  licenseId: z.string().uuid().nullable().optional(),
  accountRef: z.string().nullable().optional(),
});

export type ResolvedTenant = z.infer<typeof tenantMapping>;

export async function resolveTenant(input: { subjectId: string; licenseId?: string; installationId?: string }) {
  const base = (process.env["TENANT_AUTHORITY_URL"] ?? "").replace(/\/+$/, "");
  const key = process.env["MT5_TENANT_RELAY_KEY"];
  if (!base || !key) throw new Error("Tenant authority is not configured");
  const res = await fetch(`${base}/api/public/tenants/resolve`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ app: "mt5", subjectId: input.subjectId,
      ...(input.licenseId ? { licenseId: input.licenseId } : {}),
      ...(input.installationId ? { installationId: input.installationId } : {}) }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Tenant authority unavailable");
  const parsed = tenantMapping.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}
