import { timingSafeEqual } from "node:crypto";
import { remoteConfigSchema, type RemoteConfig } from "./remote-config";

export const remoteCors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Account-Id, X-App-License, X-Account-Token, X-Ecosystem-Tenant, X-Controller-Scope, X-Controller-Token",
  "Cache-Control": "no-store",
};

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

  const scopeId = validateIsolationHeaders(request);
  if (!scopeId) return Response.json({ ok: false, error: "Tenant scope required" }, { status: 400, headers: remoteCors });
  if (request.method === "GET") {
    if (!read) return Response.json({ ok: false }, { status: 405, headers: remoteCors });
    try { return Response.json({ ...isolationAck(scopeId), ...await read() }, { headers: remoteCors }); }
    catch { return Response.json({ ok: false, error: "Could not load account; retry" }, { status: 503, headers: remoteCors }); }
  }
  if (Number(request.headers.get("Content-Length")) > 350_000) return Response.json({ ok: false }, { status: 413, headers: remoteCors });
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 350_000) return Response.json({ ok: false }, { status: 413, headers: remoteCors });
  let data: unknown;
  try { data = JSON.parse(body); } catch { return Response.json({ ok: false }, { status: 400, headers: remoteCors }); }
  const parsed = remoteConfigSchema.safeParse(data);
  if (!parsed.success) return Response.json({ ok: false, error: "Invalid settings", fields: parsed.error.issues.map((issue) => issue.path.join(".")) }, { status: 400, headers: remoteCors });
  const bodyScope = typeof data === "object" && data !== null ? (data as Record<string, unknown>)['scopeId'] : undefined;
  if (bodyScope !== scopeId) return Response.json({ ok: false, error: "Tenant scope mismatch" }, { status: 400, headers: remoteCors });
  try {
    const saved = Object.keys(parsed.data).length ? await save(parsed.data) : undefined;
    const readback = !saved && read ? await read() : null;
    return Response.json({ ...isolationAck(scopeId), ...(saved && typeof saved === "object" ? saved : readback && typeof readback === "object" ? readback : {}) }, { headers: remoteCors });
  } catch {
    return Response.json({ ok: false, error: "Could not save settings; retry" }, { status: 503, headers: remoteCors });
  }
}

export type RemoteIsolationContext = { scopeId: string; token: string };

function validateIsolationHeaders(request: Request): string | null {
  const scopeId = request.headers.get("X-Controller-Scope")?.trim() ?? "";
  const token = request.headers.get("X-Controller-Token")?.trim() ?? "";
  if (!/^license:[0-9a-f-]{36}$/.test(scopeId) && !/^tenant:[0-9a-f-]{36}$/.test(scopeId)) return null;
  if (!/^\w{64,200}$/.test(token)) return null;
  return scopeId;
}

export function isolationAck(scopeId: string) {
  return { ok: true, isolationVersion: 1, scopeId };
}