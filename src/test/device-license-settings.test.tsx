import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CurrentDeviceLicense } from '@/components/mt5/CurrentDeviceLicense';
import { resolveDark } from '@/lib/interface';

const api = vi.hoisted(() => ({
  currentDeviceLicense: vi.fn(),
  deviceLicenseKey: vi.fn(),
  removeDeviceLicense: vi.fn(),
}));
vi.mock('@/lib/licensing/client', () => api);

describe('license details in Settings', () => {
  beforeEach(() => {
    api.currentDeviceLicense.mockReset().mockResolvedValue({ keyLabel: 'ABCD1234', customer: 'Test label', customerId: 'CUS-TEST', expiresAt: null, createdAt: '2026-11-01T10:00:00.000Z' });
    api.deviceLicenseKey.mockReset().mockResolvedValue('MT5-TESTTEST-ABCD1234');
    api.removeDeviceLicense.mockReset().mockReturnValue(new Promise(() => {}));
  });
  it('shows the key hidden, partially or in full, with its label and creation date', async () => {
    render(<CurrentDeviceLicense />);
    const key = await screen.findByTestId('license-key');
    expect(key.textContent).toBe('••••-ABCD1234');
    expect(screen.getByText('Test label')).toBeTruthy();
    expect(screen.getByText('Created')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
    expect(key.textContent).not.toContain('ABCD1234');
    expect(api.deviceLicenseKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Full' }));
    await waitFor(() => expect(key.textContent).toBe('MT5-TESTTEST-ABCD1234'));
  });
  it('removes the key only after the warning is accepted', async () => {
    render(<CurrentDeviceLicense />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove key from this device' }));
    expect(screen.getByText(/won’t be able to use it on this same device unless permitted by the License Manager/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.removeDeviceLicense).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove key from this device' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, I’m aware' }));
    expect(api.removeDeviceLicense).toHaveBeenCalledTimes(1);
  });
});

describe('device theme choice', () => {
  it('keeps the theme picked in Settings whatever the controller sends', () => {
    expect(resolveDark('dark', 'light', false)).toBe(true);
    expect(resolveDark('dark', 'auto', false)).toBe(true);
    expect(resolveDark('light', 'dark', true)).toBe(false);
  });
  it('follows the controller until this device picks a theme', () => {
    expect(resolveDark(null, 'light', true)).toBe(false);
    expect(resolveDark(null, 'dark', false)).toBe(true);
    expect(resolveDark(null, undefined, false)).toBe(true);
  });
});
