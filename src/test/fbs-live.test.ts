import { afterEach, describe, expect, it, vi } from "vitest";
import { brokerReadings, sseParser } from "@/lib/fbs/stream";
import { startBrokerLive } from "@/lib/fbs/live";
import { startPolling } from "@/lib/trading/poll";

afterEach(() => { vi.resetModules(); localStorage.clear(); });

const pos = (ticket: string, profit = 1) => ({ ticket, symbol: "XAUUSD", type: "buy", volume: 0.01, openPrice: 2000, openTime: 1, currentPrice: 2001, sl: 0, tp: 0, swap: 0, commission: 0, profit });
const reading = (revision: number, balance: number, positions: unknown[]) => ({ ok: true, revision, account: { balance, equity: balance, margin: 0, freeMargin: balance, profit: 0 }, positions });

async function linked() {
  const store = await import("@/lib/trading/store");
  const { initialState } = await import("@/lib/trading/ops");
  const base = initialState();
  const link = { broker: "fbs" as const, login: "24810487", server: "FBS-Live", name: "FBS", leverage: 100 };
  const reply = (balance: number, rev: number, positions: unknown[] = []) => ({
    accountId: "a", shared: { ...base, account: { ...base.account, balance, linkedBroker: link }, positions }, logs: [], full: false,
    serverTime: Date.now(), result: null, broker: { rev, mark: 5 },
  });
  localStorage.setItem("mt5sim:accountView", "fbs");
  return { store, reply };
}

describe("the live feed from FBSS", () => {
  it("reads events that arrive in pieces and ignores keep-alives", () => {
    const got: string[] = [];
    let quiet = 0;
    const feed = sseParser((d) => got.push(d), () => quiet++);
    feed("event: account\r\ndata: {\"a\"");
    feed(":1}\r");
    feed("\n\r\n: ping\n\ndata: two\n\n");
    expect(got).toEqual(['{"a":1}', "two"]);
    expect(quiet).toBe(1);
  });

  it("passes only checked account readings on to the phone", async () => {
    const enc = new TextEncoder();
    const source = new ReadableStream<Uint8Array>({ start(c) {
      c.enqueue(enc.encode(`data: ${JSON.stringify({ ...reading(3, 50, [pos("9")]), accountToken: "secret" })}\n\n`));
      c.enqueue(enc.encode("data: {\"nonsense\":true}\n\n: ping\n\n"));
      c.close();
    } });
    const text = await new Response(source.pipeThrough(brokerReadings())).text();
    expect(text).not.toContain("secret");
    expect(text).not.toContain("nonsense");
    const got: { revision: number }[] = [];
    sseParser((d) => got.push(JSON.parse(d) as { revision: number }))(text);
    expect(got.map((g) => g.revision)).toEqual([3]);
  });

  it("shows every pushed trade at once, removes closed ones and asks for the deals once per change", async () => {
    const { store, reply } = await linked();
    store.setTransport({ sync: (() => Promise.resolve(reply(100, 7))) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    let asked = 0;
    store.onBrokerChange(() => asked++);
    store.setBrokerLive(true);
    store.applyBrokerPush(reading(8, 100, [pos("11"), pos("12"), pos("13")]) as never);
    expect(store.getState().positions.map((p) => p.brokerTicket)).toEqual(["11", "12", "13"]);
    store.applyBrokerPush(reading(8, 100, [pos("11", 2), pos("12"), pos("13")]) as never);
    expect(asked).toBe(1);
    store.applyBrokerPush(reading(9, 104.5, [pos("12")]) as never);
    expect(store.getState().positions.map((p) => p.brokerTicket)).toEqual(["12"]);
    expect(store.getState().account.balance).toBe(104.5);
    expect(asked).toBe(2);
    expect(store.getLinkHealth().at).toBeGreaterThan(0);
  });

  it("does not bring back a trade the feed closed while an older reading was on its way", async () => {
    const { store, reply } = await linked();
    const { brokerPositions } = await import("@/lib/fbs/contract");
    const open = brokerPositions(reading(7, 100, [pos("11")]) as never).positions;
    let answer: (v: unknown) => void = () => undefined;
    store.setTransport({ sync: (() => new Promise((r) => { answer = r; })) as never, send: (() => new Promise(() => undefined)) as never });
    const first = store.syncNow();
    answer(reply(100, 7, open));
    await first;
    expect(store.getState().positions).toHaveLength(1);
    store.setBrokerLive(true);
    const slow = store.syncNow();
    await new Promise((r) => setTimeout(r, 5));
    store.applyBrokerPush(reading(8, 103, []) as never);
    answer(reply(100, 7, open));
    await slow;
    expect(store.getState().positions).toHaveLength(0);
    expect(store.getState().account.balance).toBe(103);
  });

  it("never lets a feed that is behind put a closed trade back, and returns to quick readings", async () => {
    const { store, reply } = await linked();
    const { brokerPositions } = await import("@/lib/fbs/contract");
    const at = (rev: number, tickets: string[]) => brokerPositions(reading(rev, 100, tickets.map((t) => pos(t))) as never).positions;
    let next: unknown = reply(100, 7, at(7, ["11", "12"]));
    store.setTransport({ sync: (() => Promise.resolve(next)) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    store.setBrokerLive(true);
    store.applyBrokerPush(reading(7, 100, [pos("11"), pos("12")]) as never);
    expect(store.brokerFeedKeepsUp()).toBe(true);
    // A reading finds trade 11 closed and trade 13 opened; the feed still repeats the old revision.
    next = reply(102, 9, at(9, ["12", "13"]));
    await store.syncNow();
    expect(store.brokerFeedKeepsUp()).toBe(false);
    store.applyBrokerPush(reading(7, 100, [pos("11"), pos("12")]) as never);
    expect(store.getState().positions.map((p) => p.brokerTicket)).toEqual(["12", "13"]);
    expect(store.getState().account.balance).toBe(102);
    // Once the feed catches up it is shown again.
    store.applyBrokerPush(reading(10, 105, [pos("13")]) as never);
    expect(store.getState().positions.map((p) => p.brokerTicket)).toEqual(["13"]);
    expect(store.getState().account.balance).toBe(105);
  });

  it("reads twice a second again while the feed is behind, and once a second while it keeps up", async () => {
    const { store, reply } = await linked();
    const { pollWaitMs, BROKER_POLL_MS, BROKER_LIVE_POLL_MS } = await import("@/components/mt5/Runner");
    let next: unknown = reply(100, 7);
    store.setTransport({ sync: (() => Promise.resolve(next)) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    expect(pollWaitMs()).toBe(BROKER_POLL_MS);
    store.setBrokerLive(true);
    store.applyBrokerPush(reading(7, 100, []) as never);
    expect(pollWaitMs()).toBe(BROKER_LIVE_POLL_MS);
    expect(BROKER_LIVE_POLL_MS).toBeLessThanOrEqual(1000);
    next = reply(100, 8);
    await store.syncNow();
    expect(pollWaitMs()).toBe(BROKER_POLL_MS);
    expect(BROKER_POLL_MS).toBeLessThanOrEqual(500);
  });

  it("leaves the simulated account alone", async () => {
    const { store, reply } = await linked();
    localStorage.setItem("mt5sim:accountView", "sim");
    store.setTransport({ sync: (() => Promise.resolve({ ...reply(100, 7), broker: undefined })) as never, send: (() => new Promise(() => undefined)) as never });
    await store.syncNow();
    store.applyBrokerPush(reading(8, 5, [pos("11")]) as never);
    expect(store.getState().account.balance).toBe(100);
    expect(store.getState().positions).toHaveLength(0);
  });

  it("holds one connection, reopens it when it ends and closes it when the account is left", async () => {
    const enc = new TextEncoder();
    let wanted = true;
    let opened = 0;
    const got: number[] = [];
    const states: boolean[] = [];
    let end: () => void = () => undefined;
    const fetcher = ((_url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => {
      opened++;
      expect(init.headers["x-app-license"]).toBe("proof");
      const body = new ReadableStream<Uint8Array>({ start(c) {
        c.enqueue(enc.encode(`data: ${JSON.stringify(reading(opened, 1, []))}\n\n`));
        end = () => { try { c.close(); } catch { /* already closed */ } };
        init.signal.addEventListener("abort", () => { try { c.error(new Error("aborted")); } catch { /* closed */ } });
      } });
      return Promise.resolve(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
    }) as unknown as typeof fetch;
    const feed = startBrokerLive({ wanted: () => wanted, headers: () => Promise.resolve({ "x-app-license": "proof" }), onReading: (r) => got.push(r.revision), onLive: (on) => states.push(on), fetcher });
    await vi.waitFor(() => expect(got).toEqual([1]));
    feed.check();
    expect(opened).toBe(1);
    end();
    await vi.waitFor(() => expect(got).toEqual([1, 2]));
    wanted = false;
    feed.check();
    await vi.waitFor(() => expect(states).toEqual([true, false, true, false]));
    await new Promise((r) => setTimeout(r, 120));
    expect(opened).toBe(2);
    feed.stop();
  });

  it("runs one more reading right after a kick that came during a reading", async () => {
    let runs = 0;
    let finish: () => void = () => undefined;
    const poller = startPolling({ run: () => { runs++; return new Promise<void>((r) => { finish = r; }); }, waitMs: () => 60_000, giveUpMs: () => 60_000, paused: () => false });
    await vi.waitFor(() => expect(runs).toBe(1));
    poller.kick();
    finish();
    await vi.waitFor(() => expect(runs).toBe(2));
    poller.stop();
    finish();
  });
});
