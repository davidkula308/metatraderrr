import { useSyncExternalStore } from "react";
import { getSymbolsVersion, subscribeSymbols, SYMBOLS, syntheticSymbols, type SymbolSpec } from "./symbols";

export type SymbolGroup = "pairs" | "deriv";
export const SYMBOL_GROUPS: { value: SymbolGroup; label: string }[] = [
  { value: "pairs", label: "Pairs" },
  { value: "deriv", label: "Deriv indices" },
];

/** Symbols of one group; re-renders when Deriv's list arrives. */
export function useSymbolGroup(group: SymbolGroup): SymbolSpec[] {
  useSyncExternalStore(subscribeSymbols, getSymbolsVersion, getSymbolsVersion);
  return group === "deriv" ? syntheticSymbols() : SYMBOLS;
}
