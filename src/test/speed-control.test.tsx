import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const dispatch = vi.fn(async (_cmd: unknown): Promise<object | null> => ({}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const sendSpeedToBroker = vi.fn(async (): Promise<object | null> => null);
vi.mock("@/lib/trading/store", () => ({ dispatch: (cmd: unknown) => dispatch(cmd), sendSpeedToBroker: () => sendSpeedToBroker() }));

import { SpeedControl } from "@/components/mt5/screens/SpeedControl";
import type { AdminConfig } from "@/lib/trading/types";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const admin = { symbol: "XAUUSD", lot: 0.01, openStyle: "batch", batchSize: 6, cooldownAfter: 7, cooldownSeconds: 7 } as AdminConfig;

describe("Admin speed control", () => {
  it("starts at the standard 100% and saves the chosen speed with the execution settings", async () => {
    render(<SpeedControl admin={admin} />);
    expect(screen.getByTestId("speed-value").textContent).toBe("100%");
    const slider = screen.getByRole("slider");
    slider.focus();
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(screen.getByTestId("speed-value").textContent).toBe("110%");
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save speed & execution settings" }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
    expect(dispatch.mock.calls[0]?.[0]).toEqual({ t: "admin", patch: { markSpeed: 110, openStyle: "batch", batchSize: 6, cooldownAfter: 7, cooldownSeconds: 7 } });
  });

  it("a save the server did not accept is reported as failed, not saved", async () => {
    dispatch.mockClear(); toast.success.mockClear(); toast.error.mockClear();
    dispatch.mockResolvedValueOnce(null);
    render(<SpeedControl admin={admin} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Save speed & execution settings" })[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("the preview moves its profit values while it is playing", async () => {
    render(<SpeedControl admin={admin} />);
    const before = screen.getByTestId("speed-preview").textContent;
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(screen.getByTestId("speed-preview").textContent).not.toBe(before));
    expect(screen.getByRole("button", { name: "Stop preview" })).toBeTruthy();
  });

  it("passes a saved speed on to FBSS and says so when the FBSS account is on screen", async () => {
    dispatch.mockClear(); toast.success.mockClear();
    sendSpeedToBroker.mockResolvedValueOnce({ ok: true, synced: true, forwarded: false, speed: 100 });
    render(<SpeedControl admin={admin} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Save speed & execution settings" })[0]!);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Speed 100% saved here and at FBSS"));
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
