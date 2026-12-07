import { z } from 'zod';
import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { hex, normalizeLicenseCredential, sha } from './crypto';
import { brokerAuthorized } from '@/lib/trading/broker-feed.server';
import { decryptLicenseKey, encryptLicenseKey } from './key-vault.server';

const TARGET_ALIASES: Record<string, string> = { broker: 'exness', binancee: 'binance', bot: 'remote', hft: 'remote' };
/** Apps forward what the customer pasted: a label, line breaks or mobile dashes must not make a valid code unreadable. */
export function normalizeLinkCode(value: string) {
  const text = normalizeLicenseCredential(value);
  const found = [...new Set(text.match(/MT5-LINK-[A-F0-9]{32}/g) ?? [])];
  return found.length === 1 ? found[0] ?? text : text;
}
const linkTarget = z.string().max(40).transform(value => { const name = value.trim().toLowerCase(); return TARGET_ALIASES[name] ?? name; }).pipe(z.enum(['remote', 'exness', 'binance']));
export const redeemInput = z.object({ target: linkTarget, code: z.string().max(400).transform(normalizeLinkCode).pipe(z.string().regex(/^MT5-LINK-[A-F0-9]{32}$/)) });
const claimed = z.object({ accountId: z.uuid(), licenseVersion: z.number().int(), encryptedToken: z.string(), scope: z.enum(['remote', 'broker-write', 'crypto-read']), sourceAccount: z.string().nullable(), usesRemaining: z.number().int().nonnegative() });
const pairingFailure = z.object({ error: z.enum(['code_used_or_expired', 'wrong_target', 'customer_account_unavailable', 'customer_service_unavailable']) });

/** Bounded code redemptions reuse one credential without disconnecting earlier installations. */
export async function redeemPairing(request: Request, body: unknown): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  const parsed = redeemInput.safeParse(body);
  if (!parsed.success) {
    // Paths and codes only: a refused request must be diagnosable without recording what was pasted.
    console.warn('link code request refused', parsed.error.issues.map(issue => `${issue.path.join('.') || 'body'}:${issue.code}`).join(','));
    return Response.json({ ok: false, error: 'invalid_link_request' }, { status: 400, headers });
  }
  const { target, code } = parsed.data;
  const key = target === 'remote' ? process.env['REMOTE_CONTROL_KEY'] : target === 'exness' ? process.env['BROKER_KEY'] : process.env['BINANCEE_SIMULATOR_READ_KEY'];
  if (!await brokerAuthorized(request, key)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401, headers });
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'server';
  const limit = await db.rpc('license_rate_allow', { p_bucket: `pairing:${await sha(ip)}`, p_limit: 30 });
  if (limit.error || !limit.data) return Response.json({ ok: false, error: 'rate_limited' }, { status: 429, headers });
  const hash = await sha(code);
  const vaultContext = `pairing:${hash}:${target}`;
  const candidate = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  let encrypted: string;
  try { encrypted = await encryptLicenseKey(candidate, vaultContext); }
  catch { return Response.json({ ok: false, error: 'customer_service_unavailable' }, { status: 503, headers }); }
  const claim = await db.rpc('account_pairing_redeem', { p_hash: hash, p_target: target, p_token_hash: await sha(candidate), p_encrypted_token: encrypted });
  const account = claimed.safeParse(claim.data);
  if (claim.error || !account.success) {
    const failure = pairingFailure.safeParse(claim.data);
    if (claim.error || (failure.success && failure.data.error.endsWith('_unavailable'))) return Response.json({ ok: false, error: failure.success ? failure.data.error : 'customer_service_unavailable' }, { status: 503, headers });
    if (target === 'binance') {
      if (failure.success) return Response.json({ ok: false, error: failure.data.error }, { status: failure.data.error === 'wrong_target' ? 422 : 410, headers });
      return Response.json({ ok: false, error: 'code_used_or_expired' }, { status: 410, headers });
    }
    return Response.json({ ok: false, error: 'invalid_or_expired_link_code' }, { status: 403, headers });
  }
  let identity: { environmentId: string; sourceAccount: string } | null = null;
  if (target === 'binance') {
    const login = account.data.sourceAccount;
    if (!login) return Response.json({ ok: false, error: 'customer_account_unavailable' }, { status: 503, headers });
    identity = { environmentId: account.data.accountId, sourceAccount: login };
  }
  let token: string;
  try { token = await decryptLicenseKey(account.data.encryptedToken, vaultContext); }
  catch { return Response.json({ ok: false, error: 'customer_service_unavailable' }, { status: 503, headers }); }
  return Response.json({ ok: true, token, accountToken: token, accountId: account.data.accountId, scope: account.data.scope, usesRemaining: account.data.usesRemaining, ...(identity ?? {}) }, { headers });
}
