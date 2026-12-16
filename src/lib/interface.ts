import { useSyncExternalStore } from "react";

export type AppInterface = "android" | "ios";
export const INTERFACE_KEY = "mt5sim:interface:v1";
export function isDarkTheme(theme: "auto" | "dark" | "light" | undefined, systemDark: boolean): boolean {
  return theme === "auto" ? systemDark : theme !== "light";
}
export type DeviceTheme = "dark" | "light";
export const THEME_KEY = "mt5sim:theme:v1";
export function readTheme(storage: Pick<Storage, "getItem">): DeviceTheme | null {
  try { const value = storage.getItem(THEME_KEY); return value === "dark" || value === "light" ? value : null; }
  catch { return null; }
}
/** The theme last put on screen, so startup and config gaps keep it instead of flashing the default. */
export const APPLIED_THEME_KEY = "mt5sim:theme:applied:v1";
export function readAppliedTheme(storage: Pick<Storage, "getItem">): DeviceTheme | null {
  try { const value = storage.getItem(APPLIED_THEME_KEY); return value === "dark" || value === "light" ? value : null; }
  catch { return null; }
}
export function saveAppliedTheme(storage: Pick<Storage, "setItem">, dark: boolean) {
  try { storage.setItem(APPLIED_THEME_KEY, dark ? "dark" : "light"); } catch { /* keep the on-screen theme */ }
}
/** This device's own Settings choice wins; without one the controller's theme applies; until that loads, the last shown theme stays. */
export function resolveDark(device: DeviceTheme | null, remote: "auto" | "dark" | "light" | undefined, systemDark: boolean, lastApplied: DeviceTheme | null = null): boolean {
  if (device) return device === "dark";
  if (remote) return isDarkTheme(remote, systemDark);
  return lastApplied ? lastApplied === "dark" : true;
}
let current: AppInterface = "android";
let deviceTheme: DeviceTheme | null = null;
let darkNow = true;
const listeners = new Set<() => void>();

export function readInterface(storage: Pick<Storage, "getItem">): AppInterface {
  try { return storage.getItem(INTERFACE_KEY) === "ios" ? "ios" : "android"; }
  catch { return "android"; }
}

/** Chart grid lines: a device-only view switch, on unless this device turned it off. */
export const CHART_GRID_KEY = "mt5sim:chart-grid:v1";
export function readChartGrid(storage: Pick<Storage, "getItem">): boolean {
  try { return storage.getItem(CHART_GRID_KEY) !== "off"; }
  catch { return true; }
}
let chartGrid = true;
export function setChartGrid(value: boolean) {
  chartGrid = value;
  try { window.localStorage.setItem(CHART_GRID_KEY, value ? "on" : "off"); } catch { /* keep the session preference */ }
  listeners.forEach((listener) => listener());
}
export function useChartGrid() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => chartGrid, () => true);
}

/** Open trade right-hand price: off keeps separate shared prices for buys vs sells (default); on shares one live price across both. */
export const SAME_TRADE_PRICE_KEY = "mt5sim:same-trade-price:v1";
export function readSameTradePrice(storage: Pick<Storage, "getItem">): boolean {
  try { return storage.getItem(SAME_TRADE_PRICE_KEY) === "on"; }
  catch { return false; }
}
let sameTradePrice = false;
export function setSameTradePrice(value: boolean) {
  sameTradePrice = value;
  try { window.localStorage.setItem(SAME_TRADE_PRICE_KEY, value ? "on" : "off"); } catch { /* keep the session preference */ }
  listeners.forEach((listener) => listener());
}
export function useSameTradePrice() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => sameTradePrice, () => false);
}

/** Trade tab text boldness: a device-only view setting, 0% (lightest) to 100% (boldest). v3 starts every phone at the December 15 reference look because the scale changed. */
export const TRADE_BOLDNESS_KEY = "mt5sim:trade-boldness:v3";
export const TRADE_BOLDNESS_DEFAULT = 50;
export const TRADE_BOLDNESS_MAX = 100;
export function clampTradeBoldness(value: number): number {
  if (!Number.isFinite(value)) return TRADE_BOLDNESS_DEFAULT;
  return Math.min(TRADE_BOLDNESS_MAX, Math.max(0, Math.round(value)));
}
export function readTradeBoldness(storage: Pick<Storage, "getItem">): number {
  try {
    const raw = storage.getItem(TRADE_BOLDNESS_KEY);
    return raw === null || raw.trim() === "" ? TRADE_BOLDNESS_DEFAULT : clampTradeBoldness(Number(raw));
  } catch { return TRADE_BOLDNESS_DEFAULT; }
}
function between(percent: number, lowest: number, standard: number, boldest: number): number {
  const half = TRADE_BOLDNESS_DEFAULT;
  return Math.round(percent <= half
    ? lowest + ((standard - lowest) * percent) / half
    : standard + ((boldest - standard) * (percent - half)) / (TRADE_BOLDNESS_MAX - half));
}
/** heavy: P/L title, Positions, symbols and profits. summary: Balance/Equity/Margin words and figures. light: open and current prices. The default matches the December 15 reference (700 / 600 / 400). */
export function tradeWeights(level: number): { heavy: number; summary: number; light: number } {
  const percent = clampTradeBoldness(level);
  return { heavy: between(percent, 300, 700, 900), summary: between(percent, 200, 600, 900), light: between(percent, 100, 400, 700) };
}
let tradeBoldness = TRADE_BOLDNESS_DEFAULT;
function applyTradeBoldness() {
  if (typeof document === "undefined") return;
  const { heavy, summary, light } = tradeWeights(tradeBoldness);
  document.documentElement.style.setProperty("--trade-weight-heavy", String(heavy));
  document.documentElement.style.setProperty("--trade-weight-summary", String(summary));
  document.documentElement.style.setProperty("--trade-weight-light", String(light));
}
export function setTradeBoldness(value: number) {
  tradeBoldness = clampTradeBoldness(value);
  try { window.localStorage.setItem(TRADE_BOLDNESS_KEY, String(tradeBoldness)); } catch { /* keep the session preference */ }
  applyTradeBoldness();
  listeners.forEach((listener) => listener());
}
export function useTradeBoldness() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => tradeBoldness, () => TRADE_BOLDNESS_DEFAULT);
}
/** Trade tab text size: a device-only view setting, as a percentage of the original size. */
export const TRADE_TEXT_SIZE_KEY = "mt5sim:trade-text-size:v1";
export const TRADE_TEXT_SIZE_DEFAULT = 100;
export const TRADE_TEXT_SIZE_MIN = 50;
export const TRADE_TEXT_SIZE_MAX = 200;
export function clampTradeTextSize(value: number): number {
  if (!Number.isFinite(value)) return TRADE_TEXT_SIZE_DEFAULT;
  return Math.min(TRADE_TEXT_SIZE_MAX, Math.max(TRADE_TEXT_SIZE_MIN, Math.round(value)));
}
export function readTradeTextSize(storage: Pick<Storage, "getItem">): number {
  try {
    const raw = storage.getItem(TRADE_TEXT_SIZE_KEY);
    return raw === null || raw.trim() === "" ? TRADE_TEXT_SIZE_DEFAULT : clampTradeTextSize(Number(raw));
  } catch { return TRADE_TEXT_SIZE_DEFAULT; }
}
export function tradeTextScale(percent: number): string {
  return String(clampTradeTextSize(percent) / 100);
}
let tradeTextSize = TRADE_TEXT_SIZE_DEFAULT;
function applyTradeTextSize() {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--trade-text-scale", tradeTextScale(tradeTextSize));
}
export function setTradeTextSize(value: number) {
  tradeTextSize = clampTradeTextSize(value);
  try { window.localStorage.setItem(TRADE_TEXT_SIZE_KEY, String(tradeTextSize)); } catch { /* keep the session preference */ }
  applyTradeTextSize();
  listeners.forEach((listener) => listener());
}
export function useTradeTextSize() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => tradeTextSize, () => TRADE_TEXT_SIZE_DEFAULT);
}

export function hydrateInterface() {
  tradeBoldness = readTradeBoldness(window.localStorage);
  applyTradeBoldness();
  tradeTextSize = readTradeTextSize(window.localStorage);
  applyTradeTextSize();
  current = readInterface(window.localStorage);
  chartGrid = readChartGrid(window.localStorage);
  sameTradePrice = readSameTradePrice(window.localStorage);
  deviceTheme = readTheme(window.localStorage);
  listeners.forEach((listener) => listener());
}

export function setInterface(value: AppInterface) {
  current = value;
  try { window.localStorage.setItem(INTERFACE_KEY, value); } catch { /* keep the session preference */ }
  listeners.forEach((listener) => listener());
}

export function useAppInterface() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => current, () => "android" as AppInterface);
}

export function setDeviceTheme(value: DeviceTheme) {
  deviceTheme = value;
  try { window.localStorage.setItem(THEME_KEY, value); } catch { /* keep the session preference */ }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useDeviceTheme() {
  return useSyncExternalStore(subscribe, () => deviceTheme, () => null);
}

/** The frame reports the theme actually on screen so Settings can show it. */
export function reportDark(value: boolean) {
  if (darkNow === value) return;
  darkNow = value;
  listeners.forEach((listener) => listener());
}

export function useDarkTheme() {
  return useSyncExternalStore(subscribe, () => darkNow, () => true);
}
