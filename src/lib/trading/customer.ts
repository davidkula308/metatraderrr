import { OWNER_ACCOUNT_ID } from './account-scope';

/** Existing owner funds, positions and history are kept under this Customer ID. */
export const OWNER_CUSTOMER_ID = 'OWNER-MAIN';
export const CUSTOMER_STORAGE = 'mt5:customer:v1';
export const CUSTOMER_ID_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

export class CustomerError extends Error {}

export function normalizeCustomerId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const id = raw.trim().toUpperCase();
  return CUSTOMER_ID_PATTERN.test(id) ? id : null;
}

/**
 * Stable storage key for a Customer ID. Version nibble 8 keeps derived IDs apart from
 * license UUIDs (v4) and the reserved owner ID, so no customer can land on another account.
 */
export async function customerAccountId(customerId: string): Promise<string> {
  if (customerId === OWNER_CUSTOMER_ID) return OWNER_ACCOUNT_ID;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mt5-customer:${customerId}`)));
  const b = digest.slice(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x80;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** X-Customer-Id header first, then `customerId` in the query string, then in the JSON body. */
export function readCustomerId(request: Request, body?: unknown): string {
  const fromBody = body && typeof body === 'object' ? (body as Record<string, unknown>)['customerId'] : undefined;
  const raw = request.headers.get('x-customer-id') ?? new URL(request.url).searchParams.get('customerId') ?? fromBody;
  const id = normalizeCustomerId(raw);
  if (!id) throw new CustomerError('customer_required');
  return id;
}
