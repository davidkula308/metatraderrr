import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptLicenseKey, encryptLicenseKey } from '@/lib/licensing/key-vault.server';

describe('private generated license keys', () => {
  beforeEach(() => { vi.stubGlobal('crypto', webcrypto); vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', 'unit-test-only-secret-not-a-live-credential'); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it('retrieves the complete generated key without storing plaintext', async () => {
    const stored = await encryptLicenseKey('MT5-MADE-UP-FULL-KEY', 'account-a');
    expect(stored).not.toContain('MT5-MADE-UP-FULL-KEY');
    expect(await decryptLicenseKey(stored, 'account-a')).toBe('MT5-MADE-UP-FULL-KEY');
  });
  it('cannot reveal one customer key through another account', async () => {
    const stored = await encryptLicenseKey('MT5-MADE-UP-FULL-KEY', 'account-a');
    await expect(decryptLicenseKey(stored, 'account-b')).rejects.toThrow('Private key storage unavailable');
  });
  it('fails closed when private storage is not configured', async () => {
    vi.stubEnv('LICENSE_KEY_ENCRYPTION_SECRET', '');
    await expect(encryptLicenseKey('MT5-MADE-UP-FULL-KEY', 'account-a')).rejects.toThrow('Private key storage unavailable');
  });
});