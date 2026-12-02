import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, updates: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    const result = () => ({ error: null, data:
      table === 'license_manager_sessions' ? { expires_at: new Date(Date.now() + 60000).toISOString() } :
      table === 'app_licenses' ? { status: 'active', apps: ['broker', 'remote', 'binance'], device_id: 'test-device', expires_at: null, account_access_version: 3 } :
      table === 'license_device_options' ? { device_limit: 3 } : null,
    });
    const query = {
      select: () => query, eq: () => query, is: () => query,
      single: async () => result(), maybeSingle: async () => result(),
      update: fixture.updates,
      insert: async (row: Record<string, unknown>) => {
        if (table !== 'account_pairings') throw new Error('Unexpected insert');
        fixture.rows.push(row);
        return { error: null };
      },
    };
    return query;
  },
} }));
import { handleLicensing } from '@/lib/licensing/licensing.server';

beforeEach(() => { vi.stubGlobal('crypto', webcrypto); fixture.rows = []; fixture.updates.mockReset(); });
afterEach(() => vi.unstubAllGlobals());

describe('Non-expiring MT5 link generation', () => {
  it.each(['remote', 'exness', 'binance'])('creates %s codes without a deadline or expiring an older code', async target => {
    const codes: string[] = [];
    for (let i = 0; i < 2; i++) {
      const response = await handleLicensing(new Request('https://example.test/api/public/licensing', {
        method: 'POST', headers: { 'x-license-manager': `v2.${'a'.repeat(64)}` },
        body: JSON.stringify({ action: 'pair', id: '11111111-1111-4111-8111-111111111111', target }),
      }));
      expect(response.status).toBe(200);
      const body = await response.json() as { code: string; expiresAt: string | null; maxUses: number };
      expect(body.expiresAt).toBeNull();
      expect(body.maxUses).toBe(3);
      codes.push(body.code);
    }
    expect(new Set(codes).size).toBe(2);
    expect(fixture.rows).toHaveLength(2);
    expect(fixture.rows.every(row => row['expires_at'] === 'infinity' && row['max_uses'] === 3 && row['target'] === target)).toBe(true);
    expect(fixture.updates).not.toHaveBeenCalled();
  });
});