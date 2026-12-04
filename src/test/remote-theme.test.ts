import { describe, expect, it } from 'vitest';
import { initialState } from '@/lib/trading/ops';
import { applyRemoteConfig } from '@/lib/trading/remote';
import { isDarkTheme, resolveDark } from '@/lib/interface';

describe('theme stays put while the controller config is unavailable', () => {
  it('keeps the last shown light theme instead of flashing dark', () => {
    expect(resolveDark(null, undefined, true, 'light')).toBe(false);
  });
  it('the device choice still wins over the last shown theme', () => {
    expect(resolveDark('dark', undefined, false, 'light')).toBe(true);
  });
  it('a loaded controller theme replaces the last shown theme', () => {
    expect(resolveDark(null, 'light', true, 'dark')).toBe(false);
  });
});

describe('remote theme persistence', () => {
  it('an HFT version counter restart still applies a newer dark selection', () => {
    const base = applyRemoteConfig(initialState(1000), { version: 100, updatedAt: 1000, simTheme: 'light' }, 1000);
    const dark = applyRemoteConfig(base, { version: 1, updatedAt: 2000, simTheme: 'dark' }, 2000);
    expect(isDarkTheme(dark.remote?.config.simTheme, false)).toBe(true);
  });
  it('an old retry cannot replace a newer dark selection with light', () => {
    const base = applyRemoteConfig(initialState(1000), { version: 100, updatedAt: 2000, simTheme: 'dark' }, 2000);
    const retry = applyRemoteConfig(base, { version: 101, updatedAt: 1000, simTheme: 'light' }, 3000);
    expect(isDarkTheme(retry.remote?.config.simTheme, false)).toBe(true);
  });
});
