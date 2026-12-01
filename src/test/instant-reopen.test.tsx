import { useLayoutEffect } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const access = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@/lib/licensing/client", () => ({
  LICENSE_STORAGE: "mt5:license:v1",
  LICENSE_REMOVED: "mt5:license:removed",
  checkOpeningAccess: access.check,
  activateDevice: vi.fn(),
}));

import { LicenseGate } from "@/components/mt5/LicenseGate";
import { QuotesScreen } from "@/components/mt5/screens/Quotes";
import { isFreshLaunch, keepsLaunchPage, resetLaunchForTests } from "@/lib/app/launch";
import { LAST_CUSTOMER_KEY, SAVED_DATA_KEY, shouldSaveQuery, startSavedData } from "@/lib/app/saved-data";
import { applySnapshot, clearClientAccount, getState, type Snapshot } from "@/lib/trading/store";
import { toShared } from "@/lib/trading/commands";
import { initialState } from "@/lib/trading/ops";
import type { Quote } from "@/lib/trading/types";

const gold: Quote = { symbol: "XAUUSD", bid: 2345.67, ask: 2345.9, prevClose: 2340, high: 2350, low: 2335, time: 0, dir: 1 } as Quote;

function serverUpdate(): Snapshot {
  const base = initialState(0);
  return {
    accountId: "account-a",
    shared: toShared({ ...base, account: { ...base.account, name: "Made-up Customer", balance: 4321.5 }, display: { XAUUSD: gold } }),
    logs: [], full: true, serverTime: Date.now(), result: null,
  };
}

function signIn(customer: string) {
  localStorage.setItem("mt5:license:v1", "license-" + customer);
  localStorage.setItem("mt5:customer-id", customer);
  localStorage.setItem("mt5-license-ok", "1");
}

/** One app session that loads data from the server and is then closed. */
async function sessionThatLoadsData() {
  const client = new QueryClient();
  const stop = startSavedData(client);
  await vi.advanceTimersByTimeAsync(10);
  applySnapshot(serverUpdate());
  await vi.advanceTimersByTimeAsync(5000);
  stop();
  clearClientAccount();
}

function Root() {
  const client = useQueryClient();
  useLayoutEffect(() => startSavedData(client), [client]);
  return <LicenseGate><Outlet /></LicenseGate>;
}

async function reopen() {
  const root = createRootRoute({ component: Root });
  const home = createRoute({ getParentRoute: () => root, path: "/", component: QuotesScreen });
  const router = createRouter({ routeTree: root.addChildren([home]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router as never} /></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
}

describe("instant reopen with saved data", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear(); sessionStorage.clear();
    clearClientAccount();
    access.check.mockReset();
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("renders Home with the saved data before the network answers", async () => {
    signIn("CUST-A");
    await sessionThatLoadsData();
    expect(localStorage.getItem(SAVED_DATA_KEY)).toContain("4321.5");
    access.check.mockReturnValue(new Promise(() => {})); // the server never answers

    await reopen();

    expect(screen.getAllByText("Quotes").length).toBeGreaterThan(0);
    expect(screen.getByText("XAUUSD")).toBeInTheDocument();
    expect(screen.queryByText(/Loading|Connecting to live prices/)).toBeNull();
    expect(getState().account.balance).toBe(4321.5);
    expect(getState().account.name).toBe("Made-up Customer");
  });

  it("closes access as before when the server says the license is no longer valid", async () => {
    signIn("CUST-A");
    await sessionThatLoadsData();
    access.check.mockResolvedValue({ allowed: false, error: "License expired" });

    await reopen();

    expect(screen.getByText("License expired")).toBeInTheDocument();
    expect(screen.queryByText("XAUUSD")).toBeNull();
    expect(getState().account.balance).toBe(0);
  });

  it("shows a loading state only when nothing has been saved yet", async () => {
    access.check.mockReturnValue(new Promise(() => {}));
    await reopen();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
  });

  it("clears saved data only when a different customer signs in on the device", async () => {
    signIn("CUST-A");
    await sessionThatLoadsData();
    // Same customer reopening keeps the data.
    const stop = startSavedData(new QueryClient());
    await vi.advanceTimersByTimeAsync(2000);
    stop();
    clearClientAccount(); // the first customer's setup is removed from the screen
    expect(localStorage.getItem(SAVED_DATA_KEY)).toContain("4321.5");
    // A different customer does not see or keep it.
    signIn("CUST-B");
    access.check.mockReturnValue(new Promise(() => {}));
    await reopen();
    expect(localStorage.getItem(LAST_CUSTOMER_KEY)).toBe("CUST-B");
    expect(localStorage.getItem(SAVED_DATA_KEY) ?? "").not.toContain("4321.5");
    expect(getState().account.balance).toBe(0);
    expect(screen.queryByText("XAUUSD")).toBeNull();
  });

  it("never saves admin, license-manager or failed queries", async () => {
    const client = new QueryClient();
    client.setQueryData(["news"], ["headline"]);
    client.setQueryData(["admin", "settings"], { code: "made-up" });
    client.setQueryData(["licenses"], [{ key: "MADE-UP-KEY" }]);
    await client.prefetchQuery({ queryKey: ["calendar"], queryFn: () => Promise.reject(new Error("offline")), retry: false });
    const saved = client.getQueryCache().getAll().filter(shouldSaveQuery).map((q) => q.queryKey[0]);
    expect(saved).toEqual(["news"]);
  });

  it("tells a new launch from a reload and leaves admin and license pages alone", () => {
    resetLaunchForTests();
    expect(isFreshLaunch()).toBe(true);
    resetLaunchForTests(); // a reload: same session storage, new page
    expect(isFreshLaunch()).toBe(false);
    expect(keepsLaunchPage("/charts")).toBe(false);
    expect(keepsLaunchPage("/")).toBe(true);
    expect(keepsLaunchPage("/admin")).toBe(true);
    expect(keepsLaunchPage("/licenses")).toBe(true);
  });
});
