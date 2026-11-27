import { describe, expect, it } from 'vitest';
import { OWNER_ACCOUNT_ID } from '@/lib/trading/account-scope';
import { OWNER_CUSTOMER_ID, customerAccountId, normalizeCustomerId, readCustomerId } from '@/lib/trading/customer';

describe('customer accounts', () => {
  it('keeps existing owner data under OWNER-MAIN', async () => {
    expect(await customerAccountId(OWNER_CUSTOMER_ID)).toBe(OWNER_ACCOUNT_ID);
  });

  it('gives every Customer ID its own stable account', async () => {
    const a = await customerAccountId('CUS-7K3P9Q');
    expect(a).toBe(await customerAccountId('CUS-7K3P9Q'));
    expect(a).not.toBe(await customerAccountId('CUS-7K3P9R'));
    expect(a).not.toBe(OWNER_ACCOUNT_ID);
  });

  it('reads the header, then query, then body, and rejects a missing ID', () => {
    expect(readCustomerId(new Request('https://x/a', { headers: { 'X-Customer-Id': 'cus-1abc' } }))).toBe('CUS-1ABC');
    expect(readCustomerId(new Request('https://x/a?customerId=CUS-2ABC'))).toBe('CUS-2ABC');
    expect(readCustomerId(new Request('https://x/a'), { customerId: 'CUS-3ABC' })).toBe('CUS-3ABC');
    expect(() => readCustomerId(new Request('https://x/a'))).toThrow('customer_required');
    expect(normalizeCustomerId('bad id!')).toBeNull();
  });
});

