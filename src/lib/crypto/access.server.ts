import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { sha } from "@/lib/licensing/crypto";
import { assertCentralCustomer, assertCustomerConnection, CryptoAccessError, type CryptoAccount } from "./access";

export async function cryptoAccountFor(request: Request, scopes: readonly string[] = ["broker-write"]): Promise<CryptoAccount> {
  const token = request.headers.get("x-account-token");
  if (!token || token.length < 16 || token.length > 256) throw new CryptoAccessError(401, "customer_connection_required");
  const connection = await db.from("account_connections").select("account_id,scope,license_version").eq("token_hash", await sha(token)).maybeSingle();
  if (connection.error) throw new CryptoAccessError(503, "customer_service_unavailable");
  if (!connection.data) throw new CryptoAccessError(401, "customer_connection_required");
  const accountId = connection.data.account_id;
  const [license, mapping] = await Promise.all([
    db.from("app_licenses").select("status,apps,expires_at,account_access_version,device_id").eq("id", accountId).maybeSingle(),
    db.from("tenant_bindings").select("tenant_id,central_license_id,subject_id,installation_id").eq("account_id", accountId).maybeSingle(),
  ]);
  if (license.error || mapping.error) throw new CryptoAccessError(503, "customer_service_unavailable");
  assertCustomerConnection(connection.data, license.data, mapping.data, scopes, Date.now());
  if (!mapping.data) throw new CryptoAccessError(403, "customer_mapping_required");
  const base = process.env["BINANCEE_URL"]?.replace(/\/+$/, "");
  const key = process.env["LICENSE_MT5_RELAY_KEY"];
  if (!base || !key) throw new CryptoAccessError(503, "customer_service_unavailable");
  let response: Response;
  try {
    response = await fetch(`${base}/api/public/licenses/access`, {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "check", app: "mt5", subject: mapping.data.subject_id, deviceId: mapping.data.installation_id }),
      signal: AbortSignal.timeout(8000), redirect: "manual",
    });
  } catch { throw new CryptoAccessError(503, "customer_service_unavailable"); }
  if (!response.ok) throw new CryptoAccessError(response.status === 401 ? 401 : 503, "customer_service_unavailable");
  assertCentralCustomer(await response.json().catch(() => null), mapping.data.tenant_id);
  const row = await db.from("trading_accounts").select("state").eq("id", accountId).maybeSingle();
  if (row.error || !row.data) throw new CryptoAccessError(503, "customer_account_unavailable");
  const state = row.data.state as { account?: { login?: unknown } } | null;
  if (typeof state?.account?.login !== "string") throw new CryptoAccessError(503, "customer_account_unavailable");
  return { accountId, tenantId: mapping.data.tenant_id, sourceAccount: state.account.login, subject: mapping.data.subject_id, installation: mapping.data.installation_id };
}