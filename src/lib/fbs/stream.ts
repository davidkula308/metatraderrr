import { fbsAccountReply } from "./contract";

/**
 * Reads a server-sent event feed piece by piece. `onData` gets the data of each complete event,
 * `onQuiet` is called for keep-alive lines that carry none.
 */
export function sseParser(onData: (data: string) => void, onQuiet?: () => void) {
  let held = "";
  return (text: string) => {
    held += text;
    // A line ending split across two pieces is finished by the next piece.
    const tail = held.endsWith("\r") ? "\r" : "";
    let work = (tail ? held.slice(0, -1) : held).replace(/\r\n?/g, "\n");
    let cut = work.indexOf("\n\n");
    while (cut >= 0) {
      const data = work.slice(0, cut).split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
      work = work.slice(cut + 2);
      if (data) onData(data); else onQuiet?.();
      cut = work.indexOf("\n\n");
    }
    held = work + tail;
    if (held.length > 4_000_000) held = "";
  };
}

/**
 * Between the broker's live feed and the phone: only account readings this app understands pass,
 * rewritten from their checked fields, so nothing else the broker sends can reach a browser.
 */
export function brokerReadings(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let out: TransformStreamDefaultController<Uint8Array> | undefined;
  const feed = sseParser(
    (data) => {
      let json: unknown;
      try { json = JSON.parse(data); } catch { return; }
      const reading = fbsAccountReply.safeParse(json);
      if (reading.success) out?.enqueue(encoder.encode(`data: ${JSON.stringify(reading.data)}\n\n`));
    },
    () => out?.enqueue(encoder.encode(": ping\n\n")),
  );
  return new TransformStream<Uint8Array, Uint8Array>({
    start(controller) { out = controller; },
    transform(chunk) { feed(decoder.decode(chunk, { stream: true })); },
  });
}
