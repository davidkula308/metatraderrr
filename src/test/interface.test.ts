import { describe, expect, it } from "vitest";
import { INTERFACE_KEY, isDarkTheme, readInterface, setInterface } from "@/lib/interface";

describe("device interface preference", () => {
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