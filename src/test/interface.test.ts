import { describe, expect, it } from "vitest";
import { INTERFACE_KEY, isDarkTheme, readInterface, setInterface } from "@/lib/interface";
import { applySnapshot, getState } from "@/lib/trading/store";
import { applyCommand, collectLogs, toShared, withRealQuotes, type LogEntry } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";

describe("device interface preference", () => {
  it("keeps the same running account, positions, balances and history when switching interfaces", () => {
    let account = withRealQuotes(initialState(0), [{ symbol: "XAUUSD", price: 3620, prevClose: 3620, high: 3630, low: 3610 }], 0);
    account = { ...account, account: { ...account.account, name: "Interface verification", balance: 5000, deposit: 5000 }, engine: { ...account.engine, status: "running", startAt: 1 } };
    account = applyCommand(account, { t: "open", symbol: "XAUUSD", side: "buy", volume: 0.01 }, 1).state;
    expect(account.positions).toHaveLength(1);
    const logs: LogEntry[] = collectLogs(account).map((log, index) => ({ ...log, id: index + 1 }));
    applySnapshot({ accountId: "same-licensed-account", shared: toShared(account), logs, full: true, serverTime: 1, result: null });
    const running = getState();
    setInterface("ios");
    expect(getState()).toBe(running);
    expect(getState().account.name).toBe("Interface verification");
    expect(getState().account.balance).toBe(5000);
    expect(getState().account.deposit).toBe(5000);
    expect(getState().positions).toHaveLength(1);
    expect(getState().positions[0]?.volume).toBe(0.01);
    expect(getState().engine.status).toBe("running");
    expect(getState().engine.startAt).toBe(1);
    expect(getState().orders).toHaveLength(1);
    const updated = { ...account, account: { ...account.account, name: "Updated on iPhone", balance: 5100 } };
    applySnapshot({ accountId: "same-licensed-account", shared: toShared(updated), logs: [], full: false, serverTime: 2, result: null });
    setInterface("android");
    expect(getState().account.name).toBe("Updated on iPhone");
    expect(getState().account.balance).toBe(5100);
    expect(getState().positions).toHaveLength(1);
    expect(getState().orders).toHaveLength(1);
    expect(getState().engine.status).toBe("running");
  });
  it("defaults to dark even on a light-theme device", () => {
    expect(isDarkTheme(undefined, false)).toBe(true);
    expect(isDarkTheme(undefined, true)).toBe(true);
  });
  it("preserves explicitly selected themes", () => {
    expect(isDarkTheme("light", true)).toBe(false);
    expect(isDarkTheme("dark", false)).toBe(true);
    expect(isDarkTheme("auto", false)).toBe(false);
    expect(isDarkTheme("auto", true)).toBe(true);
  });
  it("defaults to the current Android interface", () => {
    expect(readInterface({ getItem: () => null })).toBe("android");
  });
  it("saves iOS on this device and restores it from storage", () => {
    localStorage.clear();
    setInterface("ios");
    expect(localStorage.getItem(INTERFACE_KEY)).toBe("ios");
    expect(readInterface(localStorage)).toBe("ios");
    expect(readInterface({ getItem: () => null })).toBe("android");
    setInterface("android");
    expect(readInterface(localStorage)).toBe("android");
  });
  it("falls back safely for invalid or inaccessible stored preferences", () => {
    expect(readInterface({ getItem: () => "invalid" })).toBe("android");
    expect(readInterface({ getItem: () => { throw new Error("Storage unavailable"); } })).toBe("android");
  });
});