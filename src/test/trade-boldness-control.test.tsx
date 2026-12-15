import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TradeBoldness } from "@/components/mt5/screens/TradeBoldness";
import { TRADE_BOLDNESS_KEY, hydrateInterface, setTradeBoldness, setTradeTextSize, TRADE_TEXT_SIZE_KEY, useTradeBoldness } from "@/lib/interface";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => { localStorage.clear(); setTradeBoldness(40); setTradeTextSize(100); });

describe("Admin Trade boldness control", () => {
  it("notifies other screens on Save and restores the saved percentage after reopening", () => {
    let observed = 0;
    function TradePreference() {
      observed = useTradeBoldness();
      return null;
    }
    const view = render(<><TradeBoldness /><TradePreference /></>);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Trade boldness percentage" }), { target: { value: "63" } });
    expect(observed).toBe(40);
    fireEvent.click(screen.getByRole("button", { name: "Save text settings" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Save text settings" }));
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("63");
  });
  it("slider keyboard steps advance by exactly one percentage", () => {
    render(<TradeBoldness />);
    fireEvent.keyDown(screen.getAllByRole("slider")[0]!, { key: "ArrowRight" });
    expect(screen.getByRole("spinbutton", { name: "Trade boldness percentage" })).toHaveValue(41);
  });
  it("does not save an empty, fractional, negative or over-100 percentage", () => {
    render(<TradeBoldness />);
    for (const value of ["", "41.5", "-1", "101"]) {
      fireEvent.change(screen.getByRole("spinbutton", { name: "Trade boldness percentage" }), { target: { value } });
      expect(screen.getByRole("button", { name: "Save text settings" })).toBeDisabled();
      expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("40");
    }
  });
  it("font size changes by one and applies only when Save is clicked", () => {
    render(<TradeBoldness />);
    fireEvent.click(screen.getByRole("button", { name: "Larger text" }));
    expect(screen.getByRole("spinbutton", { name: "Trade text size percentage" })).toHaveValue(101);
    expect(localStorage.getItem(TRADE_TEXT_SIZE_KEY)).toBe("100");
    fireEvent.change(screen.getByRole("spinbutton", { name: "Trade text size percentage" }), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Save text settings" }));
    expect(localStorage.getItem(TRADE_TEXT_SIZE_KEY)).toBe("120");
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("40");
  });
  it("Reset prepares the default but preserves the saved preference until Save", () => {
    setTradeBoldness(63);
    render(<TradeBoldness />);
    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(screen.getByRole("spinbutton", { name: "Trade boldness percentage" })).toHaveValue(50);
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("63");
    fireEvent.click(screen.getByRole("button", { name: "Save text settings" }));
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("50");
  });
});
