import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from '@/lib/clipboard';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('copy actions in installed and web apps', () => {
  it('uses Android clipboard when installed', async () => {
    const copy = vi.fn();
    vi.stubGlobal('window', { AndroidApp: { copyText: copy } });
    await copyText('TEST-CUSTOMER');
    expect(copy).toHaveBeenCalledWith('TEST-CUSTOMER');
  });
  it('uses the browser clipboard on the web', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await copyText('TEST-LINK-CODE');
    expect(writeText).toHaveBeenCalledWith('TEST-LINK-CODE');
  });
  it('falls back when an older WebView rejects clipboard permissions', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } });
    const exec = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });
    await copyText('TEST-LICENSE');
    expect(exec).toHaveBeenCalledWith('copy');
  });
  it('reports failure rather than pretending to copy', async () => {
    vi.stubGlobal('navigator', {});
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn().mockReturnValue(false) });
    await expect(copyText('TEST-LICENSE')).rejects.toThrow('Copy unavailable');
  });
});