import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { TRADE_BOLDNESS_DEFAULT, TRADE_BOLDNESS_MAX, setTradeBoldness, useTradeBoldness } from "@/lib/interface";

const HEAVY = { fontFamily: "var(--font-condensed)", fontWeight: "var(--font-weight-bold)" } as const;
const LIGHT = { fontFamily: "var(--font-sans)", fontWeight: "var(--font-weight-normal)" } as const;
const ROWS = [
  ["Balance:", "5 000.00"],
  ["Equity:", "5 012.40"],
  ["Free Margin:", "4 968.15"],
] as const;

/** Device-only boldness of the iPhone Trade tab text; the sample below uses the same fonts and weights as the tab. */
export function TradeBoldness() {
  const level = useTradeBoldness();
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <Button variant="outline" size="icon" aria-label="Less bold" disabled={level <= 0} onClick={() => setTradeBoldness(level - 1)}>
          <Minus />
        </Button>
        <Slider
          aria-label="Trade text boldness"
          min={0}
          max={TRADE_BOLDNESS_MAX}
          step={1}
          value={[level]}
          onValueChange={(value) => setTradeBoldness(value[0] ?? level)}
        />
        <Button variant="outline" size="icon" aria-label="More bold" disabled={level >= TRADE_BOLDNESS_MAX} onClick={() => setTradeBoldness(level + 1)}>
          <Plus />
        </Button>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span data-testid="trade-boldness-value">Boldness {level * 10}%</span>
        <button type="button" className="underline disabled:no-underline disabled:opacity-50" disabled={level === TRADE_BOLDNESS_DEFAULT} onClick={() => setTradeBoldness(TRADE_BOLDNESS_DEFAULT)}>
          Reset to default
        </button>
      </div>
      <div data-testid="trade-boldness-preview" className="trade-weight-preview overflow-hidden rounded-md border border-border bg-background text-foreground">
        <div className="px-4 py-2 text-center text-[17px] leading-tight" style={HEAVY}>
          <span className="text-primary">12.40 USD</span>
        </div>
        <div className="px-4 pb-2" style={LIGHT}>
          {ROWS.map(([label, value]) => (
            <div key={label} className="flex justify-between text-[17px] leading-6">
              <span>{label}</span>
              <span>{value}</span>
            </div>
          ))}
        </div>
        <div className="border-y border-border bg-section px-4 py-2 text-[18px] leading-tight" style={HEAVY}>
          Positions
        </div>
        <div className="flex items-center justify-between px-4 py-2">
          <div>
            <div className="text-[18px] leading-tight" style={HEAVY}>
              XAUUSD <span className="text-primary">buy 0.01</span>
            </div>
            <div className="text-[18px] leading-tight text-muted-foreground" style={LIGHT}>
              3633.40 → 3633.84
            </div>
          </div>
          <div className="text-[22px] text-primary" style={HEAVY}>0.44</div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Applies at once on this phone to the Trade tab in the iPhone look. Other phones keep their own setting.</p>
    </div>
  );
}
