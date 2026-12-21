import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { applyCommand, needsAdmin } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import type { TerminalState } from "@/lib/trading/types";

const dispatch = vi.fn(async (_cmd: unknown): Promise<object | null> => ({}));
const unlink = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
const state = vi.hoisted(() => ({ current: null as unknown as TerminalState }));
vi.mock("@/lib/trading/store", () => ({ dispatch: (cmd: unknown) => dispatch(cmd), useTerminal: () => state.current }));
vi.mock("@/components/mt5/FbsLink", () => ({ useUnlinkFbs: () => ({ mutateAsync: unlink }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DeleteAccounts } from "@/components/mt5/screens/DeleteAccounts";

describe("Admin account deletion", () => {
  beforeEach(() => {
    dispatch.mockClear();
    unlink.mockClear();
    state.current = initialState(0);
  });

  it("hides and restores only the default account's Manage Accounts card", () => {
    const hidden = applyCommand(state.current, { t: "accountVisibility", hidden: true }, 1).state;
    expect(hidden.account.manageHidden).toBe(true);
    expect(hidden.account.balance).toBe(state.current.account.balance);
    expect(hidden.history).toBe(state.current.history);
    const restored = applyCommand(hidden, { t: "accountVisibility", hidden: false }, 2).state;
    expect(restored.account.manageHidden).toBe(false);
    expect(needsAdmin({ t: "accountVisibility", hidden: true })).toBe(true);
  });

  it("confirms before deleting the default account", async () => {
    render(<DeleteAccounts />);
    fireEvent.click(screen.getByRole("button", { name: "Delete default account" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith({ t: "accountVisibility", hidden: true }));
  });

  it("offers deletion for the added FBSS account too", async () => {
    state.current = { ...state.current, account: { ...state.current.account, other: { kind: "fbs", name: "My FBSS", login: "24810487", server: "FBS-Live" } } };
    render(<DeleteAccounts />);
    fireEvent.click(screen.getByRole("button", { name: "Delete FBSS account" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(unlink).toHaveBeenCalledTimes(1));
    expect(dispatch).not.toHaveBeenCalled();
  });
});
