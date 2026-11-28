import { useSyncExternalStore } from "react";

export type AppInterface = "android" | "ios";
export const INTERFACE_KEY = "mt5sim:interface:v1";
export function isDarkTheme(theme: "auto" | "dark" | "light" | undefined, systemDark: boolean): boolean {
  return theme === "auto" ? systemDark : theme !== "light";
}
let current: AppInterface = "android";
const listeners = new Set<() => void>();

export function readInterface(storage: Pick<Storage, "getItem">): AppInterface {
  try { return storage.getItem(INTERFACE_KEY) === "ios" ? "ios" : "android"; }
  catch { return "android"; }
}

export function hydrateInterface() {
  current = readInterface(window.localStorage);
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