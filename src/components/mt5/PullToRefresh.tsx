import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { applyUpdate } from "@/lib/app-update";

function atTop(el: EventTarget | null): boolean {
  let n = el instanceof Element ? el : null;
  while (n) {
    const st = getComputedStyle(n);
    if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight && n.scrollTop > 0) return false;
    n = n.parentElement;
  }
  return (document.scrollingElement?.scrollTop ?? 0) <= 0;
}

/** Pull down from the top of any screen to fetch the latest version (works inside the Android app too). */
export function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let startY: number | null = null;
    let dist = 0;
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      startY = t && e.touches.length === 1 && atTop(e.target) ? t.clientY : null;
      dist = 0;
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (startY === null || !t) return;
      dist = Math.max(0, t.clientY - startY);
      setPull(Math.min(dist, 120));
    };
    const end = () => {
      if (startY !== null && dist > 90) {
        setBusy(true);
        void applyUpdate();
      }
      startY = null;
      setPull(0);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, []);
  if (!busy && pull < 20) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-2 z-[100] flex justify-center" style={{ transform: `translateY(${busy ? 40 : pull / 2}px)` }}>
      <div className="grid h-10 w-10 place-items-center rounded-full bg-card text-primary shadow-lg">
        <RefreshCw className={`h-5 w-5 ${busy ? "animate-spin" : ""}`} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)`, opacity: pull > 90 ? 1 : 0.5 }} />
      </div>
    </div>
  );
}
