import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

export function IosAccountCardIcon({ size = 28, ...p }: P) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round" {...p}><rect x="3" y="5.5" width="18" height="13" rx="1" /><path d="M3 10h18" /><path d="M7 14h.5m4.25 0h.5m4.25 0h.5" strokeWidth={2.3} strokeLinecap="round" /></svg>;
}

export function IosTradeWatermark({ size = 132, ...p }: P) {
  return <svg width={size} height={size} viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" {...p}><path d="m15 78 37-37 21 20 32-33M83 28h22v22M24 101l24-24M56 103l24-24" /></svg>;
}

export function AccountCardIcon({ size = 28, ...p }: P) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" {...p}><rect x="2" y="5" width="20" height="14" rx="0.5" /><path d="M2 9h20" /></svg>;
}

export function TradeSortIcon({ size = 28, ...p }: P) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="square" strokeLinejoin="miter" {...p}><path d="M7 3v17m-5-5 5 5 5-5M17 21V4m-5 5 5-5 5 5" /></svg>;
}

export function NewOrderIcon({ size = 28, ...p }: P) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" {...p}><path d="M5 2h10l5 5v15H5zM15 2v5h5M9 14h7M12.5 10.5v7" /></svg>;
}

export function IosTradeIcon({ size = 24, ...p }: P) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...p}><rect x="3" y="3" width="18" height="18" rx="1" /><path d="m6 16 5-6 3 3 4-6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function TradeIcon({ size = 24, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...p}>
      <path d="M4 18l5-6 4 3 6-8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="4" cy="18" r="2" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="2" fill="currentColor" stroke="none" />
      <circle cx="13" cy="15" r="2" fill="currentColor" stroke="none" />
      <circle cx="19" cy="7" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ChartsIcon({ size = 24, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...p}>
      <path d="M7 3v3M7 18v3M17 3v4M17 17v4" strokeLinecap="round" />
      <rect x="4.5" y="6" width="5" height="12" rx="1" />
      <rect x="14.5" y="7" width="5" height="10" rx="1" />
    </svg>
  );
}

export function QuotesIcon({ size = 24, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} {...p}>
      <path d="M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Spread mark: an open box facing up over an open box facing down. */
export function SpreadIcon({ size = 14, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.3} {...p}>
      <path d="M2.5 2.5v4h11v-4M2.5 13.5v-4h11v4" />
    </svg>
  );
}

/** iPhone tab: a filled candlestick beside a smaller hollow one. */
export function IosChartsIcon({ size = 24, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} {...p}>
      <path d="M8 2.5v19M16.5 4.5v15" strokeLinecap="round" />
      <rect x="5" y="6" width="6" height="12" rx="0.8" fill="currentColor" />
      <rect x="14.2" y="8.2" width="4.6" height="7.6" rx="0.6" className="fill-background" />
    </svg>
  );
}

/** iPhone tab: a small down arrow beside a taller, raised up arrow. */
export function IosQuotesIcon({ size = 24, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M7.5 9.5V21M3.8 17.3l3.7 3.7 3.7-3.7" />
      <path d="M16.5 17V3M12 7.5 16.5 3 21 7.5" />
    </svg>
  );
}

export function OneClickIcon({ size = 26, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 24" {...p}>
      <rect x="1" y="4" width="13" height="16" rx="3" className="fill-down" />
      <rect x="14" y="4" width="13" height="16" rx="3" className="fill-up" />
      <rect x="8" y="9" width="12" height="6" rx="3" className="fill-background" />
    </svg>
  );
}

export function SymbolsIcon({ size = 26, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...p}>
      <path d="M12 2a10 10 0 0 1 0 20z" className="fill-up" />
      <path d="M12 2a10 10 0 0 0 0 20z" className="fill-down" />
      <circle cx="12" cy="12" r="5" className="fill-background" />
    </svg>
  );
}

/** iPhone chart toolbar: crosshair with an open centre and a dot. */
export function IosCrosshairIcon({ size = 28, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" {...p}>
      <path d="M12 1.5v7M12 15.5v7M1.5 12h7M15.5 12h7" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** iPhone chart toolbar: the italic "f" used for indicators. */
export function IosIndicatorIcon({ size = 28, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" {...p}>
      <path d="M17.5 4.6c-2.6-.9-4.3.2-4.9 2.9L10.2 18c-.6 2.5-2.1 3.4-4.2 2.6" />
      <path d="M8.2 10.4h8.2" />
    </svg>
  );
}

/** iPhone chart toolbar: bracket, circle and triangle used for chart objects. */
export function IosObjectsIcon({ size = 28, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round" {...p}>
      <path d="M8.5 10H3.5v10.5H8" strokeLinecap="square" />
      <circle cx="14.5" cy="7.5" r="5" />
      <path d="M14.5 12.5l5.5 8.5H9z" className="fill-background" />
    </svg>
  );
}

/** iPhone chart toolbar: red and blue ring around a clock. */
export function IosChartClockIcon({ size = 30, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...p}>
      <path d="M12 3.5A8.5 8.5 0 0 1 16.25 19.36" className="stroke-up" strokeWidth={3.3} />
      <path d="M12 3.5A8.5 8.5 0 1 0 16.25 19.36" className="stroke-down" strokeWidth={3.3} />
      <path d="M12 8.2v4.2l2.4 2" stroke="currentColor" strokeOpacity={0.55} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IndicatorIcon({ size = 26, ...p }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...p}>
      <path d="M3 17c3-7 5-9 7-4s4 4 6-3 3-5 5-4" strokeLinecap="round" />
      <path d="M5 21l3-6M14 20l2-5" strokeLinecap="round" />
    </svg>
  );
}

export function Mt5Logo({ size = 48 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48">
      <path d="M6 8l9 30h6l-9-30z" className="fill-chart-4" />
      <path d="M14 8l9 30h6l-9-30z" className="fill-chart-4" opacity="0.75" />
      <path d="M36 6l-8 22 4 2 8-22z" className="fill-chart-4" opacity="0.6" />
      <circle cx="33" cy="33" r="11" className="fill-demo" />
      <circle cx="33" cy="33" r="11" className="fill-icon" opacity="0.55" />
      <text x="33" y="38.5" textAnchor="middle" fontSize="15" fontWeight="700" className="fill-background font-condensed">
        5
      </text>
    </svg>
  );
}

/** Open price → current/close price separator, drawn so its length does not depend on the font. */
export function PriceArrow() {
  return (
    <svg role="img" aria-label="to" viewBox="0 0 21 10" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className="price-arrow mx-[0.28em] inline-block h-[0.55em] w-[1.05em] align-[0.06em]">
      <path d="M1 5h19M16 1.4 20 5l-4 3.6" />
    </svg>
  );
}
