import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/app-icon")({
  server: { handlers: { GET: async ({ request }) => {
    const { loadBranding } = await import("@/lib/app/branding.server");
    const b = await loadBranding().catch(() => ({ name: "", icon: "" }));
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(b.icon);
    if (!m) return Response.redirect(new URL("/app-icon.png", request.url), 302);
    const bytes = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
    return new Response(bytes, { headers: { "Content-Type": m[1]!, "Cache-Control": "no-cache" } });
  } } },
});
