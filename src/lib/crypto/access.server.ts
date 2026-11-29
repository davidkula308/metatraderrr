import { connectedIdentity } from '@/lib/licensing/accounts.server';
import type { CryptoAccount } from './access';

export async function cryptoAccountFor(request: Request, scopes: readonly string[] = ["broker-write"]): Promise<CryptoAccount> {
  const authority = await connectedIdentity(request, scopes, 'exness');
  return { ...authority, accountId: authority.environmentId };
}