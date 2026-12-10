import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TradeBoldness } from "@/components/mt5/screens/TradeBoldness";
import { TRADE_BOLDNESS_KEY, hydrateInterface, setInterface, setTradeBoldness, useTradeBoldness } from "@/lib/interface";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => { localStorage.clear(); setTradeBoldness(40); });

describe("Admin Trade boldness control", () => {
  it("says the Trade tab will not change while the phone uses the Android look", () => {
    setInterface("android");
    const view = render(<TradeBoldness />);
    expect(screen.getByRole("note").textContent).toContain("Android look");
    view.unmount();
    setInterface("ios");
    render(<TradeBoldness />);
    expect(screen.queryByRole("note")).toBeNull();
    setInterface("android");
  });
  it("notifies other screens on Save and restores the saved percentage after reopening", () => {
    let observed = 0;
    function TradePreference() {
      observed = useTradeBoldness();
      return null;
    }
    const view = render(<><TradeBoldness /><TradePreference /></>);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Trade boldness percentage" }), { target: { value: "63" } });
    expect(observed).toBe(40);
    fireEvent.click(screen.getByRole("button", { name: "Save boldness" }));
    expect(observed).toBe(63);
    view.unmount();
    localStorage.setItem(TRADE_BOLDNESS_KEY, "64");
    hydrateInterface();
    render(<TradePreference />);
    expect(observed).toBe(64);
  });
  it("plus and minus change the percentage by exactly one without saving", () => {
    render(<TradeBoldness />);
    const input = screen.getByRole("spinbutton", { name: "Trade boldness percentage" });
    fireEvent.click(screen.getByRole("button", { name: "More bold" }));
    expect(input).toHaveValue(41);
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("40");
    fireEvent.click(screen.getByRole("button", { name: "Less bold" }));
    expect(input).toHaveValue(40);
  });
  it("accepts a typed percentage and applies it only when Save is clicked", () => {
    render(<TradeBoldness />);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Trade boldness percentage" }), { target: { value: "63" } });
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("40");
    fireEvent.click(screen.getByRole("button", { name: "Save boldness" }));
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("63");
  });
  it("slider keyboard steps advance by exactly one percentage", () => {
    render(<TradeBoldness />);
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
    expect(screen.getByRole("spinbutton", { name: "Trade boldness percentage" })).toHaveValue(41);
  });
  it("does not save an empty, fractional, negative or over-100 percentage", () => {
    render(<TradeBoldness />);
    for (const value of ["", "41.5", "-1", "101"]) {
      fireEvent.change(screen.getByRole("spinbutton", { name: "Trade boldness percentage" }), { target: { value } });
      expect(screen.getByRole("button", { name: "Save boldness" })).toBeDisabled();
      expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("40");
    }
  });
  it("Reset prepares the default but preserves the saved preference until Save", () => {
    setTradeBoldness(63);
    render(<TradeBoldness />);
    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(screen.getByRole("spinbutton", { name: "Trade boldness percentage" })).toHaveValue(40);
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("63");
    fireEvent.click(screen.getByRole("button", { name: "Save boldness" }));
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("40");
  });
});
