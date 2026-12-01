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
/** This device's own Settings choice wins; without one the controller's theme applies. */
export function resolveDark(device: DeviceTheme | null, remote: "auto" | "dark" | "light" | undefined, systemDark: boolean): boolean {
  return device ? device === "dark" : isDarkTheme(remote, systemDark);
}
let current: AppInterface = "android";
let deviceTheme: DeviceTheme | null = null;
let darkNow = true;
const listeners = new Set<() => void>();

export function readInterface(storage: Pick<Storage, "getItem">): AppInterface {
  try { return storage.getItem(INTERFACE_KEY) === "ios" ? "ios" : "android"; }
  catch { return "android"; }
}

export function hydrateInterface() {
  current = readInterface(window.localStorage);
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
