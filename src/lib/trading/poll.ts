/**
 * One refresh after another, for as long as the app is open: the next one starts only when the
 * previous one has answered or been given up on, so two never overlap, and an error never ends it.
 */
export interface Poller {
  /** Refresh now (the app came back to the front, or the network returned). */
  kick(): void;
  stop(): void;
}

export function startPolling(o: {
  run: () => Promise<unknown>;
  /** Time from the start of one refresh to the start of the next; null waits for the next kick. */
  waitMs: () => number | null;
  /** Longest one refresh may keep the next from starting. */
  giveUpMs: () => number;
  /** True while the app is in the background: nothing is asked until it returns. */
  paused: () => boolean;
}): Poller {
  let stopped = false;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = async () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (stopped || running || o.paused()) return;
    running = true;
    again = false;
    const started = Date.now();
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([o.run(), new Promise<void>((done) => { giveUp = setTimeout(done, o.giveUpMs()); })]);
    } catch {
      /* keep what is on screen and ask again */
    } finally {
      clearTimeout(giveUp);
      running = false;
    }
    if (stopped) return;
    // Asked for again while this one ran: what it brought may already be old.
    const wait = again ? 0 : o.waitMs();
    if (wait !== null) timer = setTimeout(() => void tick(), Math.max(0, wait - (Date.now() - started)));
  };
  void tick();
  return {
    kick: () => { if (running) again = true; else void tick(); },
    stop: () => { stopped = true; if (timer) clearTimeout(timer); },
  };
}
