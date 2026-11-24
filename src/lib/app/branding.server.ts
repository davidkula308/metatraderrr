import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const DEFAULT_APP_NAME = "MetaTrader 5";

/** Home-screen name and icon chosen in the admin panel (shared by every phone). */
export async function loadBranding(): Promise<{ name: string; icon: string }> {
  const { data } = await supabaseAdmin.from("terminal").select("state").eq("id", 1).maybeSingle();
  const admin = (data?.state as { admin?: { appName?: string; appIcon?: string } } | null)?.admin;
  return { name: admin?.appName?.trim() || DEFAULT_APP_NAME, icon: admin?.appIcon || "" };
}
