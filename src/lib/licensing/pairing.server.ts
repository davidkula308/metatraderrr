import { z } from 'zod';
import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { hex, sha } from './crypto';
import { brokerAuthorized } from '@/lib/trading/broker-feed.server';

export const redeemInput = z.object({ target: z.enum(['remote', 'exness']), code: z.string().trim().toUpperCase().pipe(z.string().regex(/^MT5-LINK-[A-F0-9]{32}$/)) });
const claimed = z.object({ accountId: z.uuid(), licenseVersion: z.number().int() });

/** Exchanges a manager-issued single-use code for this customer's server-side account token. */
export async function redeemPairing(request: Request, body: unknown): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  const parsed = redeemInput.safeParse(body);
  if (!parsed.success) return Response.json({ ok: false, error: 'invalid_link_request' }, { status: 400, headers });
  const { target, code } = parsed.data;
  const key = target === 'remote' ? process.env['REMOTE_CONTROL_KEY'] : process.env['BROKER_KEY'];
  if (!await brokerAuthorized(request, key)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401, headers });
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'server';
  const limit = await db.rpc('license_rate_allow', { p_bucket: `pairing:${await sha(ip)}`, p_limit: 30 });
  if (limit.error || !limit.data) return Response.json({ ok: false, error: 'rate_limited' }, { status: 429, headers });
  const claim = await db.rpc('account_pairing_claim', { p_hash: await sha(code), p_target: target });
  const account = claimed.safeParse(claim.data);
  if (claim.error || !account.success) return Response.json({ ok: false, error: 'invalid_or_expired_link_code' }, { status: 403, headers });
  const scope = target === 'remote' ? 'remote' : 'broker-write';
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const saved = await db.from('account_connections').upsert({ account_id: account.data.accountId, scope, proof_app: target === 'remote' ? 'remote' : 'broker', license_version: account.data.licenseVersion, token_hash: await sha(token) }, { onConflict: 'account_id,scope' });
  if (saved.error) return Response.json({ ok: false, error: 'customer_service_unavailable' }, { status: 503, headers });
  return Response.json({ ok: true, token, accountToken: token, accountId: account.data.accountId, scope }, { headers });
}
