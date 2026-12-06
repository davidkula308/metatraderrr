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

export function hydrateInterface() {
  current = readInterface(window.localStorage);
  chartGrid = readChartGrid(window.localStorage);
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
