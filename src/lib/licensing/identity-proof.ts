import { z } from 'zod';

export const IDENTITY_PROOF_TTL_MS = 5 * 60_000;
export const identityScope = z.enum(['broker-read', 'broker-write', 'crypto-read']);
export const identityApp = z.enum(['exness', 'binance']);
export const identityClaims = z.object({
  v: z.literal(1), iss: z.literal('mt5'), aud: z.literal('binance'),
  environmentId: z.uuid(), sourceAccount: z.string().min(1).max(128),
  scope: identityScope, app: identityApp,
  connectionHash: z.string().regex(/^[a-f0-9]{64}$/), licenseVersion: z.number().int().nonnegative(),
  issuedAt: z.number().int().nonnegative(), expiresAt: z.number().int().positive(),
}).strict();
export type IdentityClaims = z.infer<typeof identityClaims>;
export type IdentityAuthority = Pick<IdentityClaims, 'environmentId' | 'sourceAccount' | 'scope' | 'app' | 'connectionHash' | 'licenseVersion'>;
export const publicIdentity = (c: IdentityAuthority) => ({ environmentId: c.environmentId, sourceAccount: c.sourceAccount, scope: c.scope, app: c.app });
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const signingKey = (secret: string) => {
  if (secret.length < 32) throw new Error('identity_service_unavailable');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
};

/** Connection fingerprints are signed; raw connection tokens are never included. */
export async function mintIdentityProof(authority: IdentityAuthority, secret: string, now = Date.now()) {
  const claims = identityClaims.parse({ ...authority, v: 1, iss: 'mt5', aud: 'binance', issuedAt: now, expiresAt: now + IDENTITY_PROOF_TTL_MS });
  const payload = encode(new TextEncoder().encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret), new TextEncoder().encode(`mt5-identity-v1.${payload}`));
  return { proof: `${payload}.${encode(new Uint8Array(signature))}`, expiresAt: claims.expiresAt };
}

export async function verifyIdentityProof(proof: string, secret: string, now = Date.now()): Promise<IdentityClaims> {
  if (proof.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(proof)) throw new Error('invalid_proof');
  const [payload, signature] = proof.split('.');
  if (!payload || !signature) throw new Error('invalid_proof');
  const valid = await crypto.subtle.verify('HMAC', await signingKey(secret), decode(signature), new TextEncoder().encode(`mt5-identity-v1.${payload}`));
  if (!valid) throw new Error('invalid_proof');
  const claims = identityClaims.parse(JSON.parse(new TextDecoder().decode(decode(payload))));
  if (claims.issuedAt > now || claims.expiresAt <= now || claims.expiresAt - claims.issuedAt !== IDENTITY_PROOF_TTL_MS) throw new Error('invalid_proof');
  return claims;
}