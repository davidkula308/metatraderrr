import type { Query, QueryClient } from "@tanstack/react-query";
import { persistQueryClient } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { LICENSE_REMOVED, LICENSE_STORAGE } from "@/lib/licensing/client";
import { getState, onServerSnapshot, restoreSavedView, type SavedView } from "@/lib/trading/store";

/**
 * Keeps the last loaded data on this device so the app reopens with it instantly.
 * Saved data is display only: the server still verifies the license and every request.
 */

export const SAVED_DATA_KEY = "mt5:saved-data:v1";
export const LAST_CUSTOMER_KEY = "mt5:last-customer";
export const VIEW_QUERY_KEY = ["terminal", "last-view"] as const;
export const SAVED_MAX_AGE = 1000 * 60 * 60 * 24 * 30;
/** Timers cannot run longer than about 24.8 days, so a longer cache time would expire at once. */
export const SAVED_GC_TIME = Math.min(SAVED_MAX_AGE, 2 ** 31 - 1);

const PRIVATE_KEYS = new Set(["admin", "license", "licenses", "license-manager", "manager", "secret", "secrets"]);
const LIST_ROWS = 300;
const SAVE_EVERY_MS = 2000;

interface SavedEntry extends SavedView { customer: string; savedAt: number }

export function shouldSaveQuery(query: Query) {
  return query.state.status === "success" && query.meta?.["persist"] !== false && !PRIVATE_KEYS.has(String(query.queryKey[0]));
}

/** The customer whose saved setup may be shown before the server answers, if any. */
export function savedAccessCustomer(): string | null {
  try {
    if (localStorage.getItem(LICENSE_REMOVED) === "1" || !localStorage.getItem(LICENSE_STORAGE)) return null;
    if (localStorage.getItem("mt5-license-ok") !== "1") return null;
    return localStorage.getItem("mt5:customer-id");
  } catch {
    return null;
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function dropSavedData(queryClient: QueryClient) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  queryClient.removeQueries();
  try { localStorage.removeItem(SAVED_DATA_KEY); } catch { /* storage disabled */ }
}

/** Remember who signed in; saved data is cleared only when a different customer takes over this device. */
export function rememberCustomer(queryClient: QueryClient) {
  try {
    const customer = localStorage.getItem("mt5:customer-id");
    if (!customer) return;
    const last = localStorage.getItem(LAST_CUSTOMER_KEY);
    if (last && last !== customer) dropSavedData(queryClient);
    localStorage.setItem(LAST_CUSTOMER_KEY, customer);
  } catch { /* storage disabled */ }
}

/** Customer-facing parts only: no admin settings, controller settings or license material. */
export function saveView(queryClient: QueryClient) {
  const customer = savedAccessCustomer();
  if (!customer) return;
  const s = getState();
  const entry: SavedEntry = {
    customer,
    savedAt: Date.now(),
    account: s.account,
    positions: s.positions,
    real: s.real,
    display: s.display,
    offsets: s.offsets,
    lastTick: s.lastTick,
    deals: s.deals.slice(0, LIST_ROWS),
    orders: s.orders.slice(0, LIST_ROWS),
    history: s.history.slice(0, LIST_ROWS),
    journal: s.journal.slice(0, LIST_ROWS),
  };
  queryClient.setQueryData(VIEW_QUERY_KEY, entry);
}

function showSavedView(queryClient: QueryClient) {
  const entry = queryClient.getQueryData<SavedEntry>(VIEW_QUERY_KEY);
  const customer = savedAccessCustomer();
  if (!entry || !customer || entry.customer !== customer) return;
  restoreSavedView(entry);
}

/** Browser only. Restores saved data, shows it, and keeps saving what loads successfully. */
export function startSavedData(queryClient: QueryClient): () => void {
  if (typeof window === "undefined") return () => {};
  let storage: Storage;
  try { storage = window.localStorage; } catch { return () => {}; }
  rememberCustomer(queryClient);
  const persister = createSyncStoragePersister({ storage, key: SAVED_DATA_KEY, throttleTime: 1000 });
  const [stopPersisting, restored] = persistQueryClient({
    queryClient,
    persister,
    maxAge: SAVED_MAX_AGE,
    buster: "v1",
    dehydrateOptions: { shouldDehydrateQuery: shouldSaveQuery },
  });
  let live = true;
  void restored.then(() => { if (live) showSavedView(queryClient); }, () => {});
  const stopListening = onServerSnapshot(() => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; if (live) saveView(queryClient); }, SAVE_EVERY_MS);
  });
  return () => {
    live = false;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    stopListening();
    stopPersisting();
  };
}
