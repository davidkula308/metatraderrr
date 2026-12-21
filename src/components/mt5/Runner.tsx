import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { sendCommand, syncTerminal } from "@/lib/trading/terminal.functions";
import { getSyntheticSymbols } from "@/lib/market/market.functions";
import { registerSynthetic } from "@/lib/market/symbols";
import { captureBaseline } from "@/lib/app-update";
import { refreshHomeScreenLinks, brandingVersion } from "@/lib/app/home-screen";
import { hydrate, useTerminal, setTransport, syncNow, setState, nowMs, type Snapshot } from "@/lib/trading/store";
import { isFreshLaunch } from "@/lib/app/launch";
import { flickReady, markInterval, scalpMark, brokerEase, brokerPollMs } from "@/lib/trading/scalp";

/** Longest one refresh may keep the next from starting. */
export const SYNC_GIVE_UP_MS = 6_000;

/** Keeps this phone in step with the shared account: live prices, trades and admin settings. */
export function TerminalRunner() {
  const { admin, positions, engine, hydrated, account } = useTerminal();
  const linked = Boolean(account.linkedBroker);
  // Poll fast only while trades or a bot are live; an idle account needs far fewer requests.
  const live = positions.length > 0 || ['scheduled', 'running', 'stopping'].includes(engine.status);
  const appName = admin.appName ?? "";
  const appIcon = admin.appIcon ?? "";
  // Installed app (home screen or Android): always open on the home screen, so Back returns there.
  useEffect(() => {
    if (isFreshLaunch()) return; // a new open already starts on Home
    const app = window.matchMedia("(display-mode: standalone)").matches || new URLSearchParams(location.search).get("app") === "android";
    if (app && location.pathname !== "/" && window.history.length <= 2) {
      const target = location.pathname + location.search;
      window.history.replaceState(window.history.state, "", "/");
      if (!target.startsWith("/settings")) window.history.pushState(window.history.state, "", target);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }, []);

  useEffect(() => {
    refreshHomeScreenLinks(appName.trim() || "MetaTrader 5", brandingVersion(appIcon), appIcon);
  }, [appName, appIcon]);

  // Between server updates, keep open trades flicking quickly between their profit values.
  // The pace is the speed saved in Admin, whichever app sent the trades.
  const fast = flickReady({ hydrated, positions }) || positions.some((p) => p.brokerMark !== undefined);
  const markMs = markInterval(admin.markSpeed);
  useEffect(() => {
    if (!fast) return;
    const id = setInterval(() => { if (!document.hidden) setState((s) => brokerEase(scalpMark(s, nowMs()))); }, Math.max(16, Math.min(markMs, 70)));
    return () => clearInterval(id);
  }, [fast, markMs]);

  const syncFn = useServerFn(syncTerminal);
  const sendFn = useServerFn(sendCommand);
  const symbolsFn = useServerFn(getSyntheticSymbols);
  // Deriv's current index list; the bundled list is used until (or unless) it arrives.
  useEffect(() => {
    symbolsFn().then((r) => registerSynthetic(r.symbols), () => undefined);
  }, [symbolsFn]);

  useEffect(() => {
    hydrate();
    const onPrompt = (e: Event) => { e.preventDefault(); (window as unknown as { __installPrompt?: Event }).__installPrompt = e; };
    window.addEventListener("beforeinstallprompt", onPrompt);
    captureBaseline();
    setTransport({
      sync: (d) => syncFn({ data: d }) as Promise<Snapshot>,
      send: (d) => sendFn({ data: d }) as Promise<Snapshot>,
    });
    let busy = false;
    const loop = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        // An answer that never comes must not stop every later refresh: move on after a few seconds.
        await Promise.race([syncNow(), new Promise<void>((done) => setTimeout(done, SYNC_GIVE_UP_MS))]);
      } catch {
        /* keep last state, try again next round */
      } finally {
        busy = false;
      }
    };
    void loop();
    // A linked broker is read at the speed saved in Admin: its trades are not animated between readings.
    const id = setInterval(loop, linked ? brokerPollMs(admin.markSpeed) : live ? 150 : 1000);
    const onVis = () => void loop();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [syncFn, sendFn, live, linked, admin.markSpeed]);

  return null;
}
