import { useEffect, useState, type CSSProperties } from "react";
import { Minus, Plus, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import {
  TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_MAX, TRADE_TEXT_SIZE_DEFAULT, TRADE_TEXT_SIZE_MAX, TRADE_TEXT_SIZE_MIN,
  setTradeBoldness, setTradeTextSize, tradeTextScale, tradeWeights, useTradeBoldness, useTradeTextSize,
} from "@/lib/interface";
import { PriceArrow } from "../icons";

const ROWS = [
  ["Balance:", "5 000.00"],
  ["Equity:", "5 001.04"],
  ["Margin:", "44.25"],
  ["Free Margin:", "4 956.79"],
  ["Margin Level (%):", "11 301.79"],
] as const;
const TRADES = [
  { symbol: "XAUUSD", side: "buy", lot: "0.01", open: "3633.40", profit: "0.44", positive: true },
  { symbol: "XAUUSD", side: "buy", lot: "0.01", open: "3633.18", profit: "0.66", positive: true },
  { symbol: "XAUUSD", side: "sell", lot: "0.01", open: "3633.78", profit: "−0.06", positive: false },
] as const;

type Draft = { input: string; valid: boolean; value: number; change: (value: string) => void };
function useDraft(saved: number, min: number, max: number, onChange: () => void): Draft {
  const [input, setInput] = useState(String(saved));
  useEffect(() => { setInput(String(saved)); }, [saved]);
  const parsed = Number(input);
  const valid = input.trim() !== "" && Number.isInteger(parsed) && parsed >= min && parsed <= max;
  return { input, valid, value: valid ? parsed : saved, change: (value) => { setInput(value); onChange(); } };
}

function PercentControl({ draft, id, title, min, max, fallback, names }: {
  draft: Draft; id: string; title: string; min: number; max: number; fallback: number;
  names: { less: string; more: string; slider: string; input: string; reset: string };
}) {
  const { input, valid, value, change } = draft;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <Button variant="outline" size="icon" aria-label={names.less} disabled={!valid || value <= min} onClick={() => change(String(value - 1))}><Minus /></Button>
        <Slider aria-label={names.slider} min={min} max={max} step={1} value={[value]} onValueChange={(next) => change(String(next[0] ?? value))} />
        <Button variant="outline" size="icon" aria-label={names.more} disabled={!valid || value >= max} onClick={() => change(String(value + 1))}><Plus /></Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="text-sm text-muted-foreground">{title}</label>
          <Input id={id} aria-label={names.input} type="number" inputMode="numeric" min={min} max={max} step={1} value={input} onChange={(event) => change(event.target.value)} aria-invalid={!valid} aria-describedby={!valid ? `${id}-error` : undefined} className="h-9 w-20" />
          <span className="text-sm text-muted-foreground">%</span>
        </div>
        <Button variant="ghost" size="sm" disabled={valid && value === fallback} onClick={() => change(String(fallback))}><RotateCcw /> {names.reset}</Button>
      </div>
      {!valid && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">Enter a whole percentage from {min} to {max}.</p>}
    </div>
  );
}

/** Unsaved changes affect only the sample, drawn with the Trade tab's own classes for the phone's current look; Save applies the same weights and size to this phone's Trade tab. */
export function TradeBoldness() {
  const savedBold = useTradeBoldness();
  const savedSize = useTradeTextSize();
  const [confirmed, setConfirmed] = useState(false);
  const touched = () => setConfirmed(false);
  const bold = useDraft(savedBold, 0, TRADE_BOLDNESS_MAX, touched);
  const size = useDraft(savedSize, TRADE_TEXT_SIZE_MIN, TRADE_TEXT_SIZE_MAX, touched);
  const valid = bold.valid && size.valid;
  const changed = bold.value !== savedBold || size.value !== savedSize;
  const { heavy, summary, light } = tradeWeights(bold.value);
  const previewStyle = {
    "--trade-weight-heavy": String(heavy), "--trade-weight-summary": String(summary), "--trade-weight-light": String(light),
    "--trade-text-scale": tradeTextScale(size.value),
  } as CSSProperties;
  const save = () => {
    if (!valid) return;
    setTradeBoldness(bold.value);
    setTradeTextSize(size.value);
    setConfirmed(true);
  };
  return (
    <div className="space-y-4">
      <PercentControl draft={bold} id="trade-boldness-percentage" title="Boldness" min={0} max={TRADE_BOLDNESS_MAX} fallback={TRADE_BOLDNESS_DEFAULT}
        names={{ less: "Less bold", more: "More bold", slider: "Trade text boldness", input: "Trade boldness percentage", reset: "Reset to default" }} />
      <PercentControl draft={size} id="trade-text-size-percentage" title="Font size" min={TRADE_TEXT_SIZE_MIN} max={TRADE_TEXT_SIZE_MAX} fallback={TRADE_TEXT_SIZE_DEFAULT}
        names={{ less: "Smaller text", more: "Larger text", slider: "Trade text size", input: "Trade text size percentage", reset: "Reset size" }} />
      <div data-testid="trade-boldness-preview" className="trade-weight-preview overflow-hidden rounded-md border border-border bg-background text-foreground" style={previewStyle}>
        <div className="trade-total-preview px-4 py-2 text-center text-[17px] leading-tight"><span className="text-up">1.04 USD</span></div>
        <div className="trade-summary px-4 pb-2">
          {ROWS.map(([label, value]) => <div key={label} className="flex justify-between gap-2 text-[17px] leading-6"><span>{label}</span><span>{value}</span></div>)}
        </div>
        <div className="positions-heading bg-section px-4 py-2 leading-tight"><span className="font-condensed text-[18px] text-muted-foreground">Positions</span></div>
        {TRADES.map((trade, index) => (
          <div key={index} className="position-row flex items-center justify-between gap-2 px-4 py-2">
            <div className="min-w-0">
              <div className="position-title font-condensed text-[18px] leading-tight"><span className="text-foreground">{trade.symbol}</span> <span className={trade.side === "buy" ? "text-up" : "text-down"}>{trade.side} {trade.lot}</span></div>
              <div className="position-prices font-num text-[18px] leading-tight text-muted-foreground">{trade.open}<PriceArrow />3633.84</div>
            </div>
            <div className={`position-profit font-num shrink-0 text-[21px] ${trade.positive ? "text-up" : "text-down"}`}>{trade.profit}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="text-sm text-muted-foreground">{!confirmed && valid && changed ? "Unsaved changes" : `Saved ${savedBold}% bold, ${savedSize}% size`}</span>
        <Button disabled={!valid || !changed} onClick={save}><Save /> Save text settings</Button>
      </div>
    </div>
  );
}
