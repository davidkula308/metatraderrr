import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TradeBoldness } from "@/components/mt5/screens/TradeBoldness";
import { TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_KEY, setTradeBoldness } from "@/lib/interface";

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

describe("Admin Trade boldness control", () => {
  it("plus and minus move the saved boldness one step and Reset returns to the default", () => {
    setTradeBoldness(TRADE_BOLDNESS_DEFAULT);
    render(<TradeBoldness />);
    expect(screen.getByTestId("trade-boldness-value").textContent).toBe("Boldness 40%");
    fireEvent.click(screen.getByRole("button", { name: "More bold" }));
    expect(screen.getByTestId("trade-boldness-value").textContent).toBe("Boldness 50%");
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe("5");
    expect(document.documentElement.style.getPropertyValue("--trade-weight-heavy")).toBe("550");
    fireEvent.click(screen.getByRole("button", { name: "Less bold" }));
    fireEvent.click(screen.getByRole("button", { name: "Less bold" }));
    expect(screen.getByTestId("trade-boldness-value").textContent).toBe("Boldness 30%");
    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(localStorage.getItem(TRADE_BOLDNESS_KEY)).toBe(String(TRADE_BOLDNESS_DEFAULT));
  });
});
