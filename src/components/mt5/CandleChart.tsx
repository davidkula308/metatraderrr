import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type {
  CandlestickData,
  IChartApi,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import { getCandles } from "@/lib/market/market.functions";
import { getSpec, TF_SECONDS, type Timeframe } from "@/lib/market/symbols";
import { getState, subscribe } from "@/lib/trading/store";
import { closePrice, fmtMoney, positionProfit } from "@/lib/trading/calc";
import type { TerminalState } from "@/lib/trading/types";
import { useAppInterface, useChartGrid } from "@/lib/interface";
import { useChartPrefs } from "@/lib/chart-prefs";
import {
  floorTo,
  pickTimeStep,
  priceGridRows,
  SIX_HOURS,
  spacedMarks,
  TIME_GRID_STEPS,
  timeBoundaries,
  usesSixHourGrid,
} from "@/lib/market/chart-grid";

/** Minimum spacing between time-axis labels: a full "12 Dec 19:00" plus a small gap. */
const TIME_LABEL_GAP = 84;
/** Minimum spacing between vertical grid lines: compact, several per time label. */
const GRID_LINE_GAP = 34;
/** Approximate rendered width of a full time label, used to keep the last one on screen. */
const TIME_LABEL_WIDTH = 74;

type Bar = CandlestickData<UTCTimestamp>;
/** Last candles shown per pair and timeframe, so returning to Charts draws at once. */
const candleCache = new Map<string, Bar[]>();
// Warm the chart library as soon as the app loads so the Charts tab never waits for it.
if (typeof window !== "undefined") void import("lightweight-charts");

type TradeLine = {
  key: string;
  y: number;
  price: string;
  kind: "entry" | "tp" | "sl";
  side: "buy" | "sell";
};

const dashes = (dash: number, gap: number) =>
  `repeating-linear-gradient(to right, currentColor 0 ${dash}px, transparent ${dash}px ${dash + gap}px)`;

/** Resolve a CSS color token (oklch etc.) into an rgb string the chart canvas understands. */
function cssColor(name: string, alpha = 1): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d");
  if (!ctx) return "rgb(0,0,0)";
  ctx.fillStyle = raw || "#000";
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgba(${r},${g},${b},${alpha})`;
}

const tzShift = () => -new Date().getTimezoneOffset() * 60;

// Chart timestamps already contain the device offset; format in UTC to avoid applying it twice.
function candleDate(time: Time): Date {
  if (typeof time === "number") return new Date(time * 1000);
  if (typeof time === "string") return new Date(`${time}T00:00:00Z`);
  return new Date(Date.UTC(time.year, time.month - 1, time.day));
}

function candleDateLabel(time: Time, includeTime: boolean, full = false): string {
  const date = candleDate(time);
  const day = date.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(full ? { year: "numeric" } : {}),
  });
  if (!includeTime) return day;
  return `${day} ${date.toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

export interface ChartHandle {
  crosshair: boolean;
  showMA: boolean;
}

export function CandleChart({
  symbol,
  tf,
  crosshair,
  showMA,
}: {
  symbol: string;
  tf: Timeframe;
  crosshair: boolean;
  showMA: boolean;
}) {
  const ios = useAppInterface() === "ios";
  const showGrid = useChartGrid();
  const showTrades = useChartPrefs().tradeOrders;
  const showGridRef = useRef(showGrid);
  showGridRef.current = showGrid;
  const iosRef = useRef(ios);
  iosRef.current = ios;
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const maRef = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<UTCTimestamp> | null>(null);
  const dataRef = useRef<CandlestickData<UTCTimestamp>[]>([]);
  const [ready, setReady] = useState(false);
  const [label, setLabel] = useState<{ y: number; price: string; w: number } | null>(null);
  const sixHourRef = useRef(false);
  const boundaryRef = useRef<Set<number>>(new Set());
  const stepRef = useRef(SIX_HOURS);
  const gridKeyRef = useRef("");
  const [grid, setGrid] = useState<{
    rows: { y: number; text: string }[];
    cols: { x: number; text: string }[];
    lines: number[];
    w: number;
    h: number;
  } | null>(null);
  const [tradeLabels, setTradeLabels] = useState<
    { ticket: number; y: number; head: string; profit: number; side: "buy" | "sell" }[]
  >([]);
  const [tradeLines, setTradeLines] = useState<TradeLine[]>([]);
  const fetchCandles = useServerFn(getCandles);

  // create chart once
  useEffect(() => {
    let disposed = false;
    void (async () => {
      const lc = await import("lightweight-charts");
      if (disposed || !el.current) return;
      const chart = lc.createChart(el.current, {
        autoSize: true,
        layout: {
          background: { color: "rgba(0,0,0,0)" },
          textColor: cssColor("--foreground"),
          fontFamily: "Roboto Condensed, Roboto, sans-serif",
          fontSize: 13,
          attributionLogo: false,
        },
        // The chart background has no grid lines; price/time labels are drawn by the overlay.
        grid: {
          vertLines: { visible: false },
          horzLines: { visible: false },
        },
        // Labels are drawn by the overlay; reserve room for MT5's letter-spaced prices.
        rightPriceScale: {
          borderColor: cssColor("--border"),
          textColor: "rgba(0,0,0,0)",
          minimumWidth: 84,
        },
        localization: {
          locale: "en-GB",
          timeFormatter: (time: Time) => candleDateLabel(time, true, true),
        },
        timeScale: {
          borderColor: cssColor("--border"),
          visible: true,
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 8,
          minimumHeight: 32,
          tickMarkMaxCharacterLength: 12,
          uniformDistribution: true,
          tickMarkFormatter: (time: Time) => candleDateLabel(time, true),
        },
        crosshair: { mode: lc.CrosshairMode.Hidden },
        handleScale: true,
        handleScroll: true,
      });
      const series = chart.addSeries(lc.CandlestickSeries, {
        upColor: cssColor("--candle-up"),
        downColor: cssColor("--candle-down"),
        borderVisible: false,
        wickUpColor: cssColor("--candle-up"),
        wickDownColor: cssColor("--candle-down"),
        priceLineColor: cssColor("--candle-up"),
        priceLineStyle: lc.LineStyle.Dotted,
        priceLineWidth: 1,
        lastValueVisible: false,
      });
      const ma = chart.addSeries(lc.LineSeries, {
        color: cssColor("--primary"),
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        visible: false,
      });
      markersRef.current = lc.createSeriesMarkers(
        series,
        [],
      ) as ISeriesMarkersPluginApi<UTCTimestamp>;
      chartRef.current = chart;
      seriesRef.current = series;
      maRef.current = ma;
      setReady(true);
    })();
    return () => {
      disposed = true;
      chartRef.current?.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // Canvas colours do not inherit CSS: refresh them when remote appearance changes.
  useEffect(() => {
    if (!ready) return;
    const update = () => {
      const border = cssColor("--border");
      chartRef.current?.applyOptions({
        layout: { background: { color: "rgba(0,0,0,0)" }, textColor: cssColor("--foreground") },
        rightPriceScale: { borderColor: border },
        timeScale: { borderColor: border },
      });
      seriesRef.current?.applyOptions({
        upColor: cssColor("--candle-up"),
        downColor: cssColor("--candle-down"),
        wickUpColor: cssColor("--candle-up"),
        wickDownColor: cssColor("--candle-down"),
      });
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [ready]);

  useEffect(() => {
    void (async () => {
      if (!chartRef.current) return;
      const lc = await import("lightweight-charts");
      chartRef.current.applyOptions({
        crosshair: { mode: crosshair ? lc.CrosshairMode.Normal : lc.CrosshairMode.Hidden },
      });
    })();
  }, [crosshair, ready]);

  useEffect(() => {
    maRef.current?.applyOptions({ visible: showMA });
  }, [showMA, ready]);

  useEffect(() => {
    if (!ready) return;
    const intraday = TF_SECONDS[tf] < TF_SECONDS.D1;
    const six = usesSixHourGrid(TF_SECONDS[tf]);
    sixHourRef.current = six;
    chartRef.current?.applyOptions({
      // Timeframes without the overlay time grid use the library's own dotted lines.
      grid: { vertLines: { visible: showGrid && !six, style: 1, color: cssColor("--foreground", 0.22) } },
      localization: { timeFormatter: (time: Time) => candleDateLabel(time, intraday, true) },
      timeScale: {
        visible: true,
        minimumHeight: 32,
        timeVisible: intraday,
        uniformDistribution: true,
        tickMarkMaxCharacterLength: intraday ? 12 : 6,
        tickMarkFormatter: six
          ? sixHourFormatter()
          : (time: Time) => candleDateLabel(time, intraday),
      },
    });
    updateGrid();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tf, ready, showGrid]);

  // load history
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const spec = getSpec(symbol);
    seriesRef.current?.applyOptions({
      priceFormat: { type: "price", precision: spec.digits, minMove: Math.pow(10, -spec.digits) },
    });
    const load = async (fit: boolean) => {
      try {
        const r = await fetchCandles({ data: { symbol, tf } });
        if (!alive || !seriesRef.current) return;
        const shift = tzShift();
        const data = r.candles.map((c) => ({
          time: (c.time + shift) as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        // keep the live candle we already built if it's newer
        const prevLast = dataRef.current.at(-1);
        const last = data.at(-1);
        if (prevLast && last && prevLast.time >= last.time && dataRef.current.length > 0 && !fit) {
          const idx = data.findIndex((d) => d.time === prevLast.time);
          const existing = data[idx];
          if (idx >= 0 && existing)
            data[idx] = {
              ...prevLast,
              high: Math.max(prevLast.high, existing.high),
              low: Math.min(prevLast.low, existing.low),
            };
          else if (prevLast.time > last.time) data.push(prevLast);
        }
        dataRef.current = data;
        candleCache.set(`${symbol}|${tf}`, data);
        seriesRef.current.setData(data);
        updateMA();
        if (fit)
          chartRef.current
            ?.timeScale()
            .setVisibleLogicalRange({ from: data.length - 70, to: data.length + 6 });
        sync(getState());
      } catch {
        /* retry next round */
      }
    };
    // Draw the candles last shown for this pair straight away, then refresh behind them.
    const cached = candleCache.get(`${symbol}|${tf}`);
    dataRef.current = cached ? [...cached] : [];
    seriesRef.current?.setData(dataRef.current);
    if (cached) {
      updateMA();
      chartRef.current
        ?.timeScale()
        .setVisibleLogicalRange({ from: cached.length - 70, to: cached.length + 6 });
      sync(getState());
    }
    void load(!cached);
    const id = setInterval(() => void load(false), 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, tf, ready]);

  function updateMA() {
    const d = dataRef.current;
    const n = 14;
    const out: { time: UTCTimestamp; value: number }[] = [];
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      const candle = d[i];
      if (!candle) continue;
      sum += candle.close;
      const earlier = d[i - n];
      if (earlier) sum -= earlier.close;
      if (i >= n - 1) out.push({ time: candle.time, value: sum / n });
    }
    maRef.current?.setData(out);
  }

  function sync(s: TerminalState) {
    const series = seriesRef.current;
    if (!series) return;
    const q = s.display[symbol];
    const spec = getSpec(symbol);
    const tfSec = TF_SECONDS[tf];
    const shift = tzShift();
    if (q && dataRef.current.length > 0) {
      const nowSec = Math.floor(Date.now() / 1000) + shift;
      const last = dataRef.current.at(-1);
      if (!last) return;
      const bucket =
        tf === "W1" || tf === "MN"
          ? last.time
          : ((Math.floor(nowSec / tfSec) * tfSec) as UTCTimestamp);
      let bar: CandlestickData<UTCTimestamp>;
      if (bucket > last.time) {
        bar = {
          time: bucket,
          open: last.close,
          high: Math.max(last.close, q.bid),
          low: Math.min(last.close, q.bid),
          close: q.bid,
        };
        dataRef.current.push(bar);
      } else {
        bar = {
          ...last,
          high: Math.max(last.high, q.bid),
          low: Math.min(last.low, q.bid),
          close: q.bid,
        };
        dataRef.current[dataRef.current.length - 1] = bar;
      }
      series.update(bar);
      const y = series.priceToCoordinate(q.bid);
      const w = chartRef.current?.priceScale("right").width() ?? 78;
      setLabel(y === null ? null : { y, price: q.bid.toFixed(spec.digits), w });
    }

    // Position entry/TP/SL lines are drawn by the overlay so dash length and thickness match MT5.
    // MT5 shows only the bid line, so no ask line or extra axis highlight is drawn.
    const mine = s.positions.filter((p) => p.symbol === symbol);
    const markers = mine
      .map((p) => {
        const t = (Math.floor((p.openTime / 1000 + shift) / tfSec) * tfSec) as UTCTimestamp;
        return {
          time: t,
          position: p.type === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
          shape: p.type === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
          color: p.type === "buy" ? cssColor("--up") : cssColor("--down"),
          text: "",
        };
      })
      .sort((a, b) => a.time - b.time);
    markersRef.current?.setMarkers(iosRef.current ? [] : markers);
    updateTradeLabels(s);
  }

  // Only round divisions (the adaptive step chosen in updateGrid) carry a label.
  function sixHourFormatter() {
    const marks = boundaryRef.current;
    const step = stepRef.current;
    return (time: Time) =>
      typeof time === "number" && marks.has(time)
        ? candleDateLabel(floorTo(time, step) as Time, true)
        : "";
  }

  function updateGrid() {
    const series = seriesRef.current;
    const chart = chartRef.current;
    const container = el.current;
    if (!series || !chart || !container) return;
    const w = chart.priceScale("right").width();
    const h = container.clientHeight - chart.timeScale().height();
    const rows = priceGridRows(h, (y) => series.coordinateToPrice(y), getSpec(symbol).digits);
    let cols: { x: number; text: string }[] = [];
    let lines: number[] = [];
    if (sixHourRef.current) {
      const times = dataRef.current.map((c) => c.time);
      const xOf = (t: number) => chart.timeScale().timeToCoordinate(t as UTCTimestamp);
      if (showGridRef.current) {
        const right = container.clientWidth - w;
        const lineStep = pickTimeStep(times, xOf, GRID_LINE_GAP, TIME_GRID_STEPS);
        lines = spacedMarks(
          timeBoundaries(times, lineStep).flatMap((t) => {
            const x = xOf(t);
            return x === null || x < 0 || x > right ? [] : [{ x: Math.round(x) }];
          }),
          GRID_LINE_GAP * 0.6,
        ).map((mark) => mark.x);
      }
      // Label as densely as full labels fit, so several dates show at once.
      const step = pickTimeStep(times, xOf, TIME_LABEL_GAP);
      const marks = timeBoundaries(times, step);
      if (
        step !== stepRef.current ||
        marks.length !== boundaryRef.current.size ||
        marks.some((t) => !boundaryRef.current.has(t))
      ) {
        stepRef.current = step;
        boundaryRef.current = new Set(marks);
        // The chart caches tick labels; a new formatter makes it relabel the new divisions.
        chart.applyOptions({ timeScale: { tickMarkFormatter: sixHourFormatter() } });
      }
      const right = container.clientWidth - w;
      cols = spacedMarks(
        marks.flatMap((t) => {
          const x = xOf(t);
          return x === null || x < 0 || x > right
            ? []
            : [{ x: Math.round(x), text: candleDateLabel(floorTo(t, step) as Time, true) }];
        }),
        TIME_LABEL_GAP,
      );
    } else boundaryRef.current = new Set();
    const key = JSON.stringify([rows, cols, lines, w, h]);
    if (key === gridKeyRef.current) return;
    gridKeyRef.current = key;
    setGrid({ rows, cols, lines, w, h });
  }

  function updateTradeLabels(s: TerminalState) {
    updateGrid();
    const series = seriesRef.current;
    const container = el.current;
    if (!series || !container) return;
    const q = s.display[symbol];
    const digits = getSpec(symbol).digits;
    const paneHeight = container.clientHeight - (chartRef.current?.timeScale().height() ?? 32);
    const lines: TradeLine[] = s.positions
      .filter((p) => p.symbol === symbol)
      .flatMap((p) => {
        const levels: [TradeLine["kind"], number][] = [
          ["entry", p.openPrice],
          ["tp", p.tp],
          ["sl", p.sl],
        ];
        return levels.flatMap(([kind, price]) => {
          if (!(price > 0)) return [];
          const y = series.priceToCoordinate(price);
          if (y === null || y < 0 || y > paneHeight) return [];
          return [
            {
              key: `${p.ticket}-${kind}`,
              y: Math.round(y),
              price: price.toFixed(digits),
              kind,
              side: p.type,
            },
          ];
        });
      });
    setTradeLines(lines);
    const height = container.clientHeight - 28;
    const labels = s.positions
      .filter((p) => p.symbol === symbol)
      .flatMap((p) => {
        const y = series.priceToCoordinate(p.openPrice);
        if (y === null || y < 58 || y > height) return [];
        const profit = q
          ? positionProfit(p, closePrice(p.type, q), s.display) + p.swap + p.commission
          : 0;
        return [
          {
            ticket: p.ticket,
            y: y - 17,
            side: p.type,
            // iPhone MT5 trims the volume ("BUY 2.7,"); Android keeps two decimals.
            head: `${p.type.toUpperCase()} ${iosRef.current ? String(Number(p.volume.toFixed(2))) : p.volume.toFixed(2)},`,
            profit,
          },
        ];
      })
      .sort((a, b) => b.y - a.y);
    // iPhone labels stay attached to the actual entry line; Android keeps stacked labels.
    if (!iosRef.current) {
      let nextBottom = height;
      for (const item of labels) {
        item.y = Math.min(item.y, nextBottom - 17);
        nextBottom = item.y;
      }
    }
    setTradeLabels(labels.filter((item) => item.y >= 42));
  }

  useEffect(() => {
    if (!ready || !el.current) return;
    const refresh = () => updateTradeLabels(getState());
    chartRef.current?.timeScale().subscribeVisibleLogicalRangeChange(refresh);
    const observer = new ResizeObserver(refresh);
    observer.observe(el.current);
    // Vertical price-scale gestures do not emit a time-scale change.
    const timer = setInterval(refresh, 100);
    return () => {
      chartRef.current?.timeScale().unsubscribeVisibleLogicalRangeChange(refresh);
      observer.disconnect();
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, symbol]);

  useEffect(() => {
    if (!ready) return;
    sync(getState());
    // The interface is device-only; changing it must immediately refresh chart decorations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ios, ready]);

  useEffect(() => {
    if (!ready) return;
    let last = 0;
    const unsub = subscribe(() => {
      const now = Date.now();
      if (now - last < 250) return;
      last = now;
      sync(getState());
    });
    return () => {
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, symbol, tf]);

  return (
    <div className="relative h-full w-full bg-background">
      {grid && (
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          aria-label="Chart grid"
        >
          {grid.rows.map((row) => (
            <div key={`r${row.y}`} className="absolute left-0 right-0" style={{ top: row.y }}>
              {showGrid && (
                <div
                  className="absolute left-0 h-px -translate-y-1/2 text-foreground/25"
                  style={{ right: grid.w, backgroundImage: dashes(2, 3) }}
                  data-testid="grid-row-line"
                />
              )}
              <span
                className="absolute right-0 flex -translate-y-1/2 items-center gap-1.5 font-sans text-[13px] leading-none tracking-[0.08em] text-foreground/75 tabular-nums"
                style={{ width: grid.w }}
                data-testid="grid-price"
              >
                <span className="h-px w-1 shrink-0 bg-foreground/50" aria-hidden="true" />
                {row.text}
              </span>
            </div>
          ))}
          {showGrid &&
            grid.lines.map((x) => (
              <div
                key={`c${x}`}
                className="absolute top-0 w-px text-foreground/25"
                style={{
                  left: x,
                  height: grid.h,
                  backgroundImage:
                    "repeating-linear-gradient(to bottom, currentColor 0 2px, transparent 2px 5px)",
                }}
                data-testid="grid-col-line"
              />
            ))}
        </div>
      )}
      <div ref={el} className="absolute inset-0" />
      {grid && sixHourRef.current && (
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 z-10 overflow-hidden border-t border-border bg-background"
          style={{ top: grid.h }}
          aria-label="Time axis"
        >
          {grid.cols.map((col) => {
            const left = Math.max(
              0,
              Math.min(col.x, (el.current?.clientWidth ?? 427) - TIME_LABEL_WIDTH),
            );
            return (
              <div key={col.x} className="absolute top-0" style={{ left: col.x }}>
                <span
                  className="absolute left-0 top-0 h-1.5 w-px bg-foreground/50"
                  aria-hidden="true"
                />
                <span
                  className="absolute top-2 whitespace-nowrap font-sans text-[12px] leading-none tracking-normal text-foreground/75 tabular-nums"
                  style={{ left: left - col.x + 4 }}
                  data-testid="grid-time"
                >
                  {col.text}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {grid && showTrades && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-10 overflow-hidden"
          style={{ height: grid.h }}
          aria-label="Open trade levels"
        >
          {tradeLines.map((line) => {
            const entry = line.kind === "entry";
            const tone = entry ? (line.side === "buy" ? "text-up" : "text-down") : "text-down";
            const thickness = entry ? 3 : 1;
            return (
              <div key={line.key} className={`absolute inset-x-0 ${tone}`} style={{ top: line.y }}>
                <div
                  className="absolute left-0 -translate-y-1/2"
                  style={{
                    right: grid.w,
                    height: thickness,
                    backgroundImage: entry ? dashes(7, 4) : dashes(5, 4),
                  }}
                />
                {!entry && (
                  <span className="absolute bottom-1 left-1.5 font-sans text-[13px] leading-none tracking-[0.06em]">
                    {line.kind.toUpperCase()}
                  </span>
                )}
                <span
                  className={`absolute right-0 -translate-y-1/2 bg-background pl-1.5 font-sans text-[13px] leading-[18px] tracking-[0.08em] tabular-nums ${entry ? "border border-current" : ""}`}
                  style={{ width: grid.w }}
                >
                  {line.price}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div
        className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
        aria-label="Open chart trades"
      >
        {(showTrades ? tradeLabels : []).map((trade) => (
          <div
            key={trade.ticket}
            className={`font-num absolute left-1 max-w-[calc(100%-96px)] ${ios ? "text-[15px] font-medium tracking-[0.02em]" : "text-[14px] font-bold"} h-[18px] leading-[18px]`}
            style={{ top: trade.y }}
          >
            <span className="block truncate pl-1">
              <span className={trade.side === "buy" ? "text-up" : "text-down"}>{trade.head}</span>{" "}
              {ios ? (
                // iPhone MT5 colours the whole label by direction: blue buys, red sells.
                <span className={trade.side === "buy" ? "text-up" : "text-down"}>
                  {trade.profit > 0 ? "+" : ""}
                  {fmtMoney(trade.profit)} USD
                </span>
              ) : (
                <span className={trade.profit < 0 ? "text-down" : "text-up"}>
                  {fmtMoney(trade.profit)} USD
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
      {label && (
        <div
          className="pointer-events-none absolute right-0 z-10 bg-candle-up pl-1.5 font-sans text-[13px] leading-[18px] tracking-[0.08em] text-primary-foreground tabular-nums"
          style={{ top: label.y - 9, width: label.w }}
        >
          {label.price}
        </div>
      )}
    </div>
  );
}
