import { z } from 'zod';
export const customerIdSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/);
export const CUSTOMER_STORAGE = 'mt5:customer:v1';
export const APP_NAMES: Record<string, string> = { simulator: 'MetaTrader 5', broker: 'Exness', remote: 'High-frequency bot', binance: 'Binance' };
export function requireCustomer(selected: unknown, expected: string): string {
  if (typeof selected !== 'string' || !selected.trim()) throw new Error('customer_required');
  const value = customerIdSchema.safeParse(selected);
  if (!value.success || value.data !== expected) throw new Error('customer_id_mismatch');
  return expected;
}
