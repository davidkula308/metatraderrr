import { z } from 'zod';
import { brokerAuthorized } from '@/lib/trading/broker-feed.server';
import { AccountAccessError } from './accounts';
import { connectedIdentity, identityAuthorityForHash } from './accounts.server';
import { mintIdentityProof, publicIdentity, verifyIdentityProof, type IdentityAuthority } from './identity-proof';

const headers = { 'Cache-Control': 'no-store' };
const brokerScopes = ['broker-read', 'broker-write'];
const binanceScopes = ['crypto-read'];
const secret = () => {
  const value = process.env['MT5_IDENTITY_PROOF_SECRET'];
  if (!value || value.length < 32) throw new AccountAccessError(503, 'identity_service_unavailable');
  return value;
};

export async function requireCurrentIdentity(authority: IdentityAuthority) {
  const current = await identityAuthorityForHash(authority.connectionHash, [authority.scope], authority.app);
  if (current.environmentId !== authority.environmentId || current.sourceAccount !== authority.sourceAccount || current.licenseVersion !== authority.licenseVersion) throw new AccountAccessError(403, 'invalid_proof');
  return current;
}

export async function proofForIdentity(authority: IdentityAuthority) {
  return mintIdentityProof(await requireCurrentIdentity(authority), secret());
}

export async function verifyActiveIdentity(proof: string) {
  const claims = await verifyIdentityProof(proof, secret());
  await requireCurrentIdentity(claims);
  return publicIdentity(claims);
}

export async function issueAccountIdentity(request: Request): Promise<Response> {
  const broker = await brokerAuthorized(request, process.env['BROKER_KEY']);
  const binance = !broker && await brokerAuthorized(request, process.env['BINANCEE_SIMULATOR_READ_KEY']);
  if (!broker && !binance) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401, headers });
  try {
    const authority = await connectedIdentity(request, broker ? brokerScopes : binanceScopes, broker ? 'exness' : 'binance');
    const signed = await proofForIdentity(authority);
    return Response.json({ ok: true, identity: { environmentId: authority.environmentId, sourceAccount: authority.sourceAccount, scope: authority.scope }, ...signed }, { headers });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof AccountAccessError ? error.message : 'identity_service_unavailable' }, { status: error instanceof AccountAccessError ? error.status : 503, headers });
  }
}

export async function verifyAccountIdentity(request: Request): Promise<Response> {
  if (!await brokerAuthorized(request, process.env['BINANCEE_LINK_KEY'])) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401, headers });
  try {
    const text = await request.text();
    if (text.length > 6000) throw new Error('invalid_proof');
    const { proof } = z.object({ proof: z.string().min(1).max(4096) }).strict().parse(JSON.parse(text));
    return Response.json({ ok: true, identity: await verifyActiveIdentity(proof) }, { headers });
  } catch {
    return Response.json({ ok: false, error: 'invalid_proof' }, { status: 403, headers });
  }
}