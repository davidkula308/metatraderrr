export const DEFAULT_APP_NAME = "MetaTrader 5";

/** Public installation metadata never reads a customer's private account settings. */
export async function loadBranding(): Promise<{ name: string; icon: string }> {
  return { name: DEFAULT_APP_NAME, icon: "" };
}
