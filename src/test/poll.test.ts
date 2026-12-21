import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPolling } from "@/lib/trading/poll";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the refresh loop", () => {
  it("reads every 2 seconds for 5 minutes without a gap, through errors", async () => {
    const starts: number[] = [];
    let n = 0;
    const poller = startPolling({
      run: async () => { starts.push(Date.now()); if (n++ % 3 === 0) throw new Error("network"); },
      waitMs: () => 2000, giveUpMs: () => 12_000, paused: () => false,
    });
    await vi.advanceTimersByTimeAsync(300_000);
    poller.stop();
    expect(starts.length).toBeGreaterThanOrEqual(150);
    const gaps = starts.slice(1).map((t, i) => t - (starts[i] ?? 0));
    expect(Math.max(...gaps)).toBe(2000);
  });

  it("never overlaps two reads and moves on after one that never answers", async () => {
    let open = 0;
    let most = 0;
    let calls = 0;
    const poller = startPolling({
      run: () => {
        // The first read never answers; it is given up on and not counted as open after that.
        if (++calls === 1) return new Promise(() => undefined);
        open++; most = Math.max(most, open);
        return new Promise<void>((done) => setTimeout(() => { open--; done(); }, 3000));
      },
      waitMs: () => 2000, giveUpMs: () => 12_000, paused: () => false,
    });
    await vi.advanceTimersByTimeAsync(11_999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(5);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(30_000);
    poller.stop();
    expect(calls).toBeGreaterThan(5);
    expect(most).toBe(1);
  });

  it("waits while the app is in the background and reads at once when it returns", async () => {
    let hidden = true;
    let calls = 0;
    const poller = startPolling({ run: async () => { calls++; }, waitMs: () => 2000, giveUpMs: () => 12_000, paused: () => hidden });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(0);
    hidden = false;
    poller.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toBe(2);
    poller.stop();
  });

  it("stops asking when told to and starts again on a kick", async () => {
    let calls = 0;
    const poller = startPolling({ run: async () => { calls++; }, waitMs: () => null, giveUpMs: () => 12_000, paused: () => false });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(1);
    poller.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(2);
    poller.stop();
  });
});
