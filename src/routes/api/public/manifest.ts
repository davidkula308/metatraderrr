import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/manifest")({
  server: { handlers: { GET: async () => {
    const { loadBranding } = await import("@/lib/app/branding.server");
    const b = await loadBranding().catch(() => ({ name: "MetaTrader 5", icon: "" }));
    let h = 0; for (let i = 0; i < b.icon.length; i += 97) h = (h * 31 + b.icon.charCodeAt(i)) | 0;
    const v = `${b.icon.length}-${h >>> 0}`;
    return Response.json({
      id: "/", name: b.name, short_name: b.name, start_url: "/", display: "standalone",
      background_color: "#ffffff", theme_color: "#ffffff",
      icons: [{ src: `/api/public/app-icon?v=${v}`, sizes: "512x512", type: "image/png", purpose: "any" }],
    }, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" } });
  } } },
});
