import { flagUrl, getSpec } from "@/lib/market/symbols";

function Coin({ ccy, size, pos }: { ccy: string; size: number; pos: "a" | "b" }) {
  const url = flagUrl(ccy);
  const place = pos === "a" ? "left-0 top-0" : "bottom-0 right-0";
  const style = { width: size, height: size };
  if (url)
    return (
      <span className={`absolute block overflow-hidden rounded-full ring-2 ring-background ${place}`} style={style}>
        <img src={url} alt={ccy} className="h-full w-full object-cover" loading="lazy" />
      </span>
    );
  const tone = ccy === "XAU" ? "bg-chart-4" : ccy === "BTC" ? "bg-candle-down" : "bg-muted-foreground";
  return (
    <span
      className={`absolute grid place-items-center rounded-full ring-2 ring-background font-condensed text-[10px] font-bold text-background ${tone} ${place}`}
      style={style}
    >
      {ccy === "XAU" ? "Au" : ccy === "XAG" ? "Ag" : "₿"}
    </span>
  );
}

/** Short badge text for a Deriv index: V75, B1K, C500, J25, S100. */
export function syntheticBadge(name: string): string {
  const n = /(\d+)/.exec(name)?.[1];
  const num = n ? (Number(n) >= 1000 ? `${Number(n) / 1000}K` : n) : "";
  return `${name.trim().charAt(0).toUpperCase()}${num}`;
}

export function SymbolIcon({ symbol, size = 40 }: { symbol: string; size?: number }) {
  const spec = getSpec(symbol);
  if (spec.kind === "synthetic" || spec.kind === "broker") {
    const text = syntheticBadge(symbol);
    return (
      <span
        aria-label={symbol}
        className="font-num inline-grid shrink-0 place-items-center rounded-full bg-primary/15 font-semibold text-primary"
        style={{ width: size, height: size, fontSize: Math.round(size * (text.length > 3 ? 0.3 : 0.36)) }}
      >
        {text}
      </span>
    );
  }
  const s = Math.round(size * 0.62);
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }} aria-label={symbol}>
      <Coin ccy={spec.base} size={s} pos="a" />
      <Coin ccy={spec.quote} size={s} pos="b" />
    </span>
  );
}
