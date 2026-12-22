import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { sendCommand, sendFbsSpeed, syncTerminal } from "@/lib/trading/terminal.functions";
import { getSyntheticSymbols } from "@/lib/market/market.functions";
import { registerSynthetic } from "@/lib/market/symbols";
import { captureBaseline } from "@/lib/app-update";
import { refreshHomeScreenLinks, brandingVersion } from "@/lib/app/home-screen";
import { hydrate, useTerminal, setTransport, syncNow, setState, nowMs, getState, getLinkHealth, applyBrokerPush, brokerFeedKeepsUp, onBrokerChange, onServerSnapshot, setBrokerLive, showsBroker, type Snapshot } from "@/lib/trading/store";
import { startBrokerLive } from "@/lib/fbs/live";
import { licenseHeaders } from "@/lib/licensing/client";
import { startPolling } from "@/lib/trading/poll";
import { isFreshLaunch } from "@/lib/app/launch";
import { flickReady, markInterval, scalpMark, brokerEase } from "@/lib/trading/scalp";

/** Longest one refresh may keep the next from starting; the broker is given ten seconds to answer. */
export const SYNC_GIVE_UP_MS = 6_000;
export const BROKER_GIVE_UP_MS = 12_000;
/** A linked broker account is read at least twice a second, on every screen: the next read starts this
 *  long after the previous one started, or at once when that one took longer. */
export const BROKER_POLL_MS = 400;
/** While the broker's live feed is keeping up, a reading every second checks on it (and one is still
 *  taken at once whenever the feed reports a change, to fetch the new deals). The moment a reading is
 *  ahead of the feed, the app returns to BROKER_POLL_MS for a while: a late feed must never slow a phone. */
export const BROKER_LIVE_POLL_MS = 1_000;
/** After a read the broker did not answer, unless it named its own wait: the last reading stays on screen. */
export const BROKER_RETRY_MS = 1_000;
/** While the broker refuses the link (401 or 403): slow checks, so linking again on another phone is noticed. */
export const BROKER_RELINK_MS = 5_000;

/** Time between refreshes for what this phone shows right now; null stops until the app is reopened. */
export function pollWaitMs(): number | null {
  const { account, positions, engine } = getState();
  const { fault, retryMs } = getLinkHealth();
  if (fault === "relink") return BROKER_RELINK_MS;
  if (fault) return retryMs || BROKER_RETRY_MS;
  if (account.linkedBroker) return brokerFeedKeepsUp() ? BROKER_LIVE_POLL_MS : BROKER_POLL_MS;
  // Poll fast only while trades or a bot are live; an idle account needs far fewer requests.
  return positions.length > 0 || ["scheduled", "running", "stopping"].includes(engine.status) ? 150 : 1000;
}

/** Keeps this phone in step with the shared account: live prices, trades and admin settings. */
export function TerminalRunner() {
  const { admin, positions, hydrated } = useTerminal();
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
    // The linked broker's numbers move one step per step of the saved speed, like the simulated ones:
    // the timer itself never runs slower than 70 ms, so a slow speed must skip the turns in between.
    let eased = -1;
    const id = setInterval(() => {
      if (document.hidden) return;
      const now = nowMs();
      const step = Math.floor(now / markMs);
      const ease = step !== eased;
      eased = step;
      setState((s) => { const marked = scalpMark(s, now); return ease ? brokerEase(marked) : marked; });
    }, Math.max(16, Math.min(markMs, 70)));
    return () => clearInterval(id);
  }, [fast, markMs]);

  const syncFn = useServerFn(syncTerminal);
  const sendFn = useServerFn(sendCommand);
  const speedFn = useServerFn(sendFbsSpeed);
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
      speed: (d) => speedFn({ data: d }),
    });
    // One loop for the whole time the app is open: it is not restarted by screens, trades or settings,
    // so a refresh in flight is never abandoned for a new one.
    const poller = startPolling({
      run: syncNow,
      waitMs: pollWaitMs,
      giveUpMs: () => (getState().account.linkedBroker || getLinkHealth().fault ? BROKER_GIVE_UP_MS : SYNC_GIVE_UP_MS),
      paused: () => document.hidden,
    });
    // Back in front, or back online: read at once instead of waiting for the next turn.
    // The linked broker account is followed over one held connection, on every screen, while it is shown.
    const feed = startBrokerLive({
      wanted: () => !document.hidden && showsBroker(),
      headers: licenseHeaders,
      onReading: applyBrokerPush,
      onLive: setBrokerLive,
    });
    const offChange = onBrokerChange(() => poller.kick());
    const offSnapshot = onServerSnapshot(() => feed.check());
    const wake = () => { poller.kick(); feed.check(); };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    return () => {
      poller.stop();
      feed.stop();
      offChange();
      offSnapshot();
      setBrokerLive(false);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
    };
  }, [syncFn, sendFn, speedFn]);

  return null;
}
