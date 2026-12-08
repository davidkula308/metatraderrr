import { useSyncExternalStore } from "react";

/** Chart view switches are personal to this device, like the other view preferences. */
export const CHART_PREFS_KEY = "mt5sim:chart-prefs:v1";
export const CHART_TYPES = ["bar", "candles", "line", "heikin"] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export const CHART_SWITCHES = [
  "volumes",
  "tickVolumes",
  "periodSeparators",
  "askLine",
  "countdown",
  "freeMovement",
  "ohlc",
  "dataWindow",
  "tradeOrders",
] as const;
export type ChartSwitch = (typeof CHART_SWITCHES)[number];
export type ChartPrefs = { type: ChartType } & Record<ChartSwitch, boolean>;

export const DEFAULT_CHART_PREFS: ChartPrefs = {
  type: "candles",
  volumes: false,
  tickVolumes: false,
  periodSeparators: false,
  askLine: false,
  countdown: false,
  freeMovement: false,
  ohlc: false,
  dataWindow: false,
  tradeOrders: true,
};

/** Unknown or damaged saved values fall back to the defaults field by field. */
export function parseChartPrefs(raw: string | null): ChartPrefs {
  const prefs = { ...DEFAULT_CHART_PREFS };
  if (!raw) return prefs;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return prefs;
    const record = saved as Record<string, unknown>;
    const type = record["type"];
    if (CHART_TYPES.includes(type as ChartType)) prefs.type = type as ChartType;
    for (const key of CHART_SWITCHES) {
      const value = record[key];
      if (typeof value === "boolean") prefs[key] = value;
    }
  } catch {
    /* keep defaults */
  }
  return prefs;
}

let current = DEFAULT_CHART_PREFS;
const listeners = new Set<() => void>();

export function hydrateChartPrefs() {
  try {
    current = parseChartPrefs(window.localStorage.getItem(CHART_PREFS_KEY));
  } catch {
    current = DEFAULT_CHART_PREFS;
  }
  listeners.forEach((listener) => listener());
}

export function setChartPrefs(patch: Partial<ChartPrefs>) {
  current = { ...current, ...patch };
  try {
    window.localStorage.setItem(CHART_PREFS_KEY, JSON.stringify(current));
  } catch {
    /* keep the session preference */
  }
  listeners.forEach((listener) => listener());
}

export function useChartPrefs() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => current,
    () => DEFAULT_CHART_PREFS,
  );
}
