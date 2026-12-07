import { timingSafeEqual } from "node:crypto";
import { remoteConfigSchema, RemoteConfigError, type RemoteConfig } from "./remote-config";
import { AccountAccessError } from '@/lib/licensing/accounts';
import { resolveSymbol } from "@/lib/market/symbols";

export const remoteCors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Account-Token",
  "Cache-Control": "no-store",
};

/** 503 means the database could not be reached; the controller may repeat the same request. */
function failure(error: unknown, unavailable: string): Response {
  if (error instanceof AccountAccessError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers: remoteCors });
  if (error instanceof RemoteConfigError) return Response.json({ ok: false, error: error.message }, { status: 400, headers: remoteCors });
  // Database message only; requests, tokens and settings are never logged.
  console.error("[remote] unavailable:", error instanceof Error ? error.message.slice(0, 200) : "unknown");
  return Response.json({ ok: false, error: unavailable }, { status: 503, headers: { ...remoteCors, "Retry-After": "1", "Access-Control-Expose-Headers": "Retry-After" } });
}

/** The controller's address: readings never write an idle account; settings and commands are saved in turn. */
export async function handleRemoteAccount(request: Request, key: string | undefined, account: () => Promise<string>): Promise<Response> {
  const view = async (remoteConfig?: RemoteConfig) => {
    const accountId = await account();
    const { runCycle } = await import("./terminal.server");
    const { remoteAccountView } = await import("./broker-feed.server");
    return remoteAccountView(await runCycle({ accountId, noLogs: true, ...(remoteConfig ? { remoteConfig } : { idleRead: true }) }));
  };
  return handleRemoteRequest(request, key, view, () => view());
}

/** Hash before comparison so even malformed header lengths take the same comparison path. */
export async function handleRemoteRequest(request: Request, key: string | undefined, save: (config: RemoteConfig) => Promise<unknown>, read?: () => Promise<Record<string, unknown>>): Promise<Response> {
  const header = request.headers.get("Authorization");
  if (!key || !header) return Response.json({ ok: false }, { status: 401, headers: remoteCors });
  const encoder = new TextEncoder();
  const [actual, expected] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(header)),
    crypto.subtle.digest("SHA-256", encoder.encode(`Bearer ${key}`)),
  ]);
  if (!timingSafeEqual(new Uint8Array(actual), new Uint8Array(expected))) return Response.json({ ok: false }, { status: 401, headers: remoteCors });
  if (request.method === "GET") {
    if (!read) return Response.json({ ok: false }, { status: 405, headers: remoteCors });
    try { return Response.json({ ok: true, ...await read() }, { headers: remoteCors }); }
    catch (error) { return failure(error, "Could not load account; retry"); }
  }
  // Bound data URLs and all payloads before parsing or touching saved state.
  if (Number(request.headers.get("Content-Length")) > 350_000) return Response.json({ ok: false }, { status: 413, headers: remoteCors });
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 350_000) return Response.json({ ok: false }, { status: 413, headers: remoteCors });
  let data: unknown;
  try { data = JSON.parse(body); } catch { return Response.json({ ok: false }, { status: 400, headers: remoteCors }); }
  const wanted = (data as { symbol?: unknown } | null)?.symbol;
  if (typeof wanted === "string" && wanted.length <= 60 && !resolveSymbol(wanted)) {
    // Not in the saved list: read Deriv's current index list once before deciding.
    const { loadDerivSymbols } = await import("@/lib/market/deriv.server");
    await loadDerivSymbols(true);
  }
  const parsed = remoteConfigSchema.safeParse(data);
  if (!parsed.success && parsed.error.issues.some((issue) => issue.path[0] === "symbol")) {
    return Response.json({ ok: false, error: `Unknown symbol ${JSON.stringify(String(wanted).slice(0, 60))}: use an MT5 pair or a Deriv synthetic index name. Nothing was changed.`,
      fields: parsed.error.issues.map((issue) => issue.path.join(".")) }, { status: 400, headers: remoteCors });
  }
  if (!parsed.success) return Response.json({ ok: false, error: "Invalid settings", fields: parsed.error.issues.map((issue) => issue.path.join(".")) }, { status: 400, headers: remoteCors });
  try {
    const saved = Object.keys(parsed.data).length ? await save(parsed.data) : undefined;
    return Response.json({ ok: true, ...(saved && typeof saved === "object" ? saved : read ? await read() : {}) }, { headers: remoteCors });
  } catch (error) {
    return failure(error, "Could not save settings; retry");
  }
}