import type { FbsAccountReply } from "./contract";
import { sseParser } from "./stream";

/** This app's own address for the held connection; the broker's key and token stay on the server. */
export const LIVE_URL = "/api/fbs-stream";
/** The broker sends a keep-alive every few seconds: this long without one means the line is dead. */
export const LIVE_SILENCE_MS = 30_000;
/** How long to wait before asking again when the broker has no live feed to offer. */
export const LIVE_ABSENT_RETRY_MS = 60_000;

export interface BrokerLive {
  /** Open or close the connection to match what the phone shows now. */
  check(): void;
  stop(): void;
}

/**
 * One held connection to the linked broker account for as long as the phone shows it: the broker
 * sends each change the moment it happens, and the connection is reopened whenever it ends.
 */
export function startBrokerLive(o: {
  wanted: () => boolean;
  headers: () => Promise<Record<string, string>>;
  onReading: (reading: FbsAccountReply) => void;
  onLive: (on: boolean) => void;
  fetcher?: typeof fetch;
}): BrokerLive {
  let stopped = false;
  let open: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let fails = 0;

  const later = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; check(); }, ms);
  };

  const run = async (ctl: AbortController) => {
    let got = false;
    let absent = false;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const heard = () => { clearTimeout(silence); silence = setTimeout(() => ctl.abort(), LIVE_SILENCE_MS); };
    try {
      heard();
      const res = await (o.fetcher ?? fetch)(LIVE_URL, { headers: { ...(await o.headers()), Accept: "text/event-stream" }, signal: ctl.signal, cache: "no-store" });
      if (!res.ok || !res.body) {
        absent = res.status === 404;
        await res.body?.cancel().catch(() => undefined);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const feed = sseParser((data) => {
        let reading: FbsAccountReply;
        try { reading = JSON.parse(data) as FbsAccountReply; } catch { return; }
        if (ctl.signal.aborted) return;
        if (!got) { got = true; fails = 0; o.onLive(true); }
        o.onReading(reading);
      });
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        heard();
        feed(decoder.decode(value, { stream: true }));
      }
    } catch {
      /* the line dropped: it is opened again below */
    } finally {
      clearTimeout(silence);
      if (open === ctl) open = null;
      if (got) o.onLive(false);
      if (!stopped) {
        if (!got) fails++;
        // A feed that was working is reopened at once; one that never answered is tried less and less often.
        later(absent ? LIVE_ABSENT_RETRY_MS : got ? 50 : Math.min(15_000, 1000 * 2 ** Math.min(fails - 1, 4)));
      }
    }
  };

  function check() {
    if (stopped) return;
    const want = o.wanted();
    if (!want) {
      if (timer) { clearTimeout(timer); timer = null; }
      fails = 0;
      open?.abort();
      return;
    }
    if (open || timer) return;
    open = new AbortController();
    void run(open);
  }

  check();
  return {
    check,
    stop: () => { stopped = true; if (timer) clearTimeout(timer); open?.abort(); },
  };
}
