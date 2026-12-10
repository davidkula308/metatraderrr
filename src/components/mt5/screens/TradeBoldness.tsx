import { useEffect, useState, type CSSProperties } from "react";
import { Minus, Plus, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_MAX, setTradeBoldness, tradeWeights, useAppInterface, useTradeBoldness } from "@/lib/interface";

const HEAVY = { fontFamily: "var(--font-condensed)", fontWeight: "var(--font-weight-bold)" } as const;
const LIGHT = { fontFamily: "var(--font-sans)", fontWeight: "var(--font-weight-normal)" } as const;
const ROWS = [
  ["Balance:", "5 000.00"],
  ["Equity:", "5 001.04"],
  ["Margin:", "44.25"],
  ["Free Margin:", "4 956.79"],
  ["Margin Level (%):", "11 301.79"],
] as const;
const TRADES = [
  { symbol: "XAUUSD", side: "buy", lot: "0.01", prices: "3633.40 → 3633.84", profit: "0.44", positive: true },
  { symbol: "XAUUSD", side: "buy", lot: "0.01", prices: "3633.18 → 3633.84", profit: "0.66", positive: true },
  { symbol: "XAUUSD", side: "sell", lot: "0.01", prices: "3633.78 → 3633.84", profit: "−0.06", positive: false },
] as const;

/** Unsaved changes affect only the sample; Save applies the same weights to this phone's Trade tab. */
export function TradeBoldness() {
  const saved = useTradeBoldness();
  const androidLook = useAppInterface() === "android";
  const [input, setInput] = useState(String(saved));
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => { setInput(String(saved)); }, [saved]);
  const parsed = Number(input);
  const valid = input.trim() !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= TRADE_BOLDNESS_MAX;
  const percent = valid ? parsed : saved;
  const { heavy, light } = tradeWeights(percent);
  const previewStyle = { "--trade-weight-heavy": String(heavy), "--trade-weight-light": String(light) } as CSSProperties;
  const change = (value: string) => { setInput(value); setConfirmed(false); };
  const save = () => {
    if (!valid) return;
    setTradeBoldness(percent);
    setConfirmed(true);
  };
  return (
    <div className="space-y-3">
      {androidLook && <p role="note" className="rounded-md border border-border bg-section px-3 py-2 text-sm text-foreground">This phone is using the Android look, so the Trade tab will not change. Choose iPhone / iOS under Interface above to see the saved boldness.</p>}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <Button variant="outline" size="icon" aria-label="Less bold" disabled={!valid || percent <= 0} onClick={() => change(String(percent - 1))}>
          <Minus />
        </Button>
        <Slider aria-label="Trade text boldness" min={0} max={TRADE_BOLDNESS_MAX} step={1} value={[percent]} onValueChange={(value) => change(String(value[0] ?? percent))} />
        <Button variant="outline" size="icon" aria-label="More bold" disabled={!valid || percent >= TRADE_BOLDNESS_MAX} onClick={() => change(String(percent + 1))}>
          <Plus />
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label htmlFor="trade-boldness-percentage" className="text-sm text-muted-foreground">Boldness</label>
          <Input id="trade-boldness-percentage" aria-label="Trade boldness percentage" type="number" inputMode="numeric" min={0} max={100} step={1} value={input} onChange={(event) => change(event.target.value)} aria-invalid={!valid} aria-describedby={!valid ? "trade-boldness-error" : undefined} className="h-9 w-20" />
          <span className="text-sm text-muted-foreground">%</span>
        </div>
        <Button variant="ghost" size="sm" disabled={valid && percent === TRADE_BOLDNESS_DEFAULT} onClick={() => change(String(TRADE_BOLDNESS_DEFAULT))}>
          <RotateCcw /> Reset to default
        </Button>
      </div>
      {!valid && <p id="trade-boldness-error" role="alert" className="text-sm text-destructive">Enter a whole percentage from 0 to 100.</p>}
      <div data-testid="trade-boldness-preview" className="trade-weight-preview overflow-hidden rounded-md border border-border bg-background text-foreground" style={previewStyle}>
        <div className="px-4 py-2 text-center text-[17px] leading-tight" style={HEAVY}><span className="text-up">1.04 USD</span></div>
        <div className="px-4 pb-2" style={LIGHT}>
          {ROWS.map(([label, value]) => <div key={label} className="flex justify-between gap-2 text-[17px] leading-6"><span>{label}</span><span>{value}</span></div>)}
        </div>
        <div className="bg-section px-4 py-2 text-[18px] leading-tight" style={HEAVY}>Positions</div>
        {TRADES.map((trade, index) => (
          <div key={index} className="flex items-center justify-between gap-2 px-4 py-2">
            <div className="min-w-0">
              <div className="text-[18px] leading-tight" style={HEAVY}>{trade.symbol} <span className={trade.side === "buy" ? "text-up" : "text-down"}>{trade.side} {trade.lot}</span></div>
              <div className="text-[18px] leading-tight text-muted-foreground" style={LIGHT}>{trade.prices}</div>
            </div>
            <div className={`shrink-0 text-[22px] ${trade.positive ? "text-up" : "text-down"}`} style={HEAVY}>{trade.profit}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="text-sm text-muted-foreground">{confirmed ? `Saved ${saved}%` : valid && percent !== saved ? "Unsaved changes" : `Saved ${saved}%`}</span>
        <Button disabled={!valid || percent === saved} onClick={save}><Save /> Save boldness</Button>
      </div>
    </div>
  );
}
