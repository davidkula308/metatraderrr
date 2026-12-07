import { useState } from "react";
import { ChevronDown, ChevronUp, Crosshair } from "lucide-react";
import { toast } from "sonner";
import { getSpec, isSynthetic, minLot, shownAsk, TIMEFRAMES } from "@/lib/market/symbols";
import { useSymbolGroup, type SymbolGroup } from "@/lib/market/use-symbols";
import { SymbolGroupTabs } from "../SymbolPicker";
import { dispatch, getState, setState, useTerminal } from "@/lib/trading/store";
import { cn } from "@/lib/utils";
import { CandleChart } from "../CandleChart";
import { BigPrice } from "../PriceText";
import { BottomSheet, IconBtn, Page, TopBar } from "../Shell";
import {
  IndicatorIcon,
  IosChartClockIcon,
  IosCrosshairIcon,
  IosIndicatorIcon,
  IosObjectsIcon,
  OneClickIcon,
  SymbolsIcon,
} from "../icons";
import { SymbolIcon } from "../SymbolIcon";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { useAppInterface } from "@/lib/interface";

/** iPhone chart toolbar buttons: compact, evenly spaced like MT5 for iPhone. */
const iosBtn = "grid h-11 w-[42px] place-items-center press";

export function ChartsScreen() {
  const android = useAppInterface() === "android";
  const s = useTerminal();
  const { symbol, tf, lot } = s.chart;
  const spec = getSpec(symbol);
  const q = s.display[symbol];
  const [crosshair, setCrosshair] = useState(false);
  const [showMA, setShowMA] = useState(false);
  const [panel, setPanel] = useState(true);
  const [tfOpen, setTfOpen] = useState(false);
  const [symOpen, setSymOpen] = useState(false);
  const [symGroup, setSymGroup] = useState<SymbolGroup>(isSynthetic(symbol) ? "deriv" : "pairs");
  const symList = useSymbolGroup(symGroup);
  const [indOpen, setIndOpen] = useState(false);
  const [objOpen, setObjOpen] = useState(false);

  const setLot = (v: number) =>
    setState((st) => ({
      ...st,
      chart: { ...st.chart, lot: Math.max(minLot(st.chart.symbol), Math.min(100, Math.round(v * 100) / 100)) },
    }));

  const trade = (side: "buy" | "sell") => {
    if (!getState().display[symbol]) {
      toast.error("No price yet, try again in a moment");
      return;
    }
    void dispatch({ t: "open", symbol, side, volume: lot }).then((res) => {
      if (res?.ticket) toast.success(`${side} ${lot.toFixed(2)} ${symbol} opened`);
      else toast.error("Order failed, check your connection");
    });
  };

  return (
    <Page>
      {!android && (
        <header
          className="grid h-16 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center bg-background px-3 text-icon"
          aria-label="Chart toolbar"
        >
          <button
            aria-label="Timeframe"
            onClick={() => setTfOpen(true)}
            className="h-11 justify-self-start px-2 font-condensed text-[20px] font-bold press"
          >
            {tf}
          </button>
          <div className="flex items-center">
            <button
              aria-label="Crosshair"
              title="Crosshair"
              onClick={() => setCrosshair((c) => !c)}
              className={cn(iosBtn, crosshair && "text-primary")}
            >
              <IosCrosshairIcon size={23} />
            </button>
            <button
              aria-label="Indicators"
              title="Indicators"
              onClick={() => setIndOpen(true)}
              className={cn(iosBtn, showMA && "text-primary")}
            >
              <IosIndicatorIcon size={23} />
            </button>
            <button
              aria-label="Objects"
              title="Objects"
              onClick={() => setObjOpen(true)}
              className={iosBtn}
            >
              <IosObjectsIcon size={23} />
            </button>
          </div>
          <div className="flex items-center justify-self-end">
            <button
              aria-label="Symbols"
              title="Symbols"
              onClick={() => setSymOpen(true)}
              className={iosBtn}
            >
              <IosChartClockIcon size={23} />
            </button>
            <button
              aria-label="One-click trading"
              title="One-click trading"
              onClick={() => setPanel((p) => !p)}
              className={iosBtn}
            >
              <OneClickIcon size={23} />
            </button>
          </div>
        </header>
      )}
      {android && (
        <TopBar
          title=""
          actions={
            <>
              <IconBtn label="Crosshair" onClick={() => setCrosshair((c) => !c)} active={crosshair}>
                <Crosshair className={android ? "h-6 w-6" : "size-7"} strokeWidth={1.6} />
              </IconBtn>
              <IconBtn label="Indicators" onClick={() => setIndOpen(true)} active={showMA}>
                <IndicatorIcon size={android ? 26 : 28} />
              </IconBtn>
              <button
                onClick={() => setTfOpen(true)}
                className={cn(
                  "grid h-11 min-w-11 place-items-center rounded-full px-1 font-condensed press",
                  android ? "text-[19px] font-medium" : "text-[22px] font-bold text-icon",
                )}
              >
                {tf}
              </button>
              <IconBtn label="Symbols" onClick={() => setSymOpen(true)}>
                <SymbolsIcon size={android ? 26 : 30} />
              </IconBtn>
              <IconBtn label="One-click trading" onClick={() => setPanel((p) => !p)}>
                <OneClickIcon size={android ? 26 : 32} />
              </IconBtn>
            </>
          }
        />
      )}
      {panel && (
        <div
          className={cn(
            "grid shrink-0 grid-rows-[minmax(0,1fr)] grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] border-y border-border",
            android ? "h-[44px]" : "h-[54px]",
          )}
        >
          <Button
            onClick={() => trade("sell")}
            className="h-full min-h-0 min-w-0 flex-col items-start justify-between gap-0 overflow-hidden rounded-none bg-down px-2 py-1 text-destructive-foreground hover:bg-down active:opacity-80"
          >
            <span className="text-[13px] font-medium leading-none">SELL</span>
            {q && (
              <BigPrice
                price={q.bid}
                digits={spec.digits}
                level
                className={cn(
                  "ml-auto",
                  android ? "text-[18px] font-medium" : "text-[24px] font-bold",
                )}
              />
            )}
          </Button>
          <div className="flex items-center justify-between bg-background px-1">
            <button
              aria-label="Decrease volume"
              onClick={() => setLot(lot - 0.01)}
              className="grid h-11 w-9 place-items-center press"
            >
              <ChevronDown
                className={cn("text-icon", android ? "h-4 w-4" : "h-5 w-5")}
                strokeWidth={android ? 2 : 2.6}
              />
            </button>
            <span
              className={cn(
                "text-[19px]",
                android ? "font-num" : "font-sans text-[20px] tabular-nums",
              )}
            >
              {android ? lot.toFixed(2) : String(Number(lot.toFixed(2)))}
            </span>
            <button
              aria-label="Increase volume"
              onClick={() => setLot(lot + 0.01)}
              className="grid h-11 w-9 place-items-center press"
            >
              <ChevronUp
                className={cn("text-icon", android ? "h-4 w-4" : "h-5 w-5")}
                strokeWidth={android ? 2 : 2.6}
              />
            </button>
          </div>
          <Button
            onClick={() => trade("buy")}
            className="h-full min-h-0 min-w-0 flex-col items-start justify-between gap-0 overflow-hidden rounded-none bg-primary px-2 py-1 text-primary-foreground hover:bg-primary active:opacity-80"
          >
            <span className="text-[13px] font-medium leading-none">BUY</span>
            {q && (
              <BigPrice
                price={shownAsk(q)}
                digits={spec.digits}
                level
                className={cn(
                  "ml-auto",
                  android ? "text-[18px] font-medium" : "text-[24px] font-bold",
                )}
              />
            )}
          </Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <button
          onClick={() => setSymOpen(true)}
          className="absolute left-2 top-1 z-10 text-left leading-tight"
        >
          <div className="text-[17px]">
            <span className="text-primary">{symbol}</span>
            <span className="text-primary"> ▾</span> <span>{tf}</span>
          </div>
          <div className="text-[16px] text-foreground">{spec.description}</div>
        </button>
        <CandleChart symbol={symbol} tf={tf} crosshair={crosshair} showMA={showMA} />
      </div>

      {tfOpen && (
        <div className="absolute inset-0 z-50">
          <button
            aria-label="Close"
            className="absolute inset-0"
            onClick={() => setTfOpen(false)}
          />
          <div className={cn("absolute grid", android ? "right-16 top-12" : "left-3 top-14")}>
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-popover p-2 shadow-2xl animate-pop">
              {TIMEFRAMES.map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setState((st) => ({ ...st, chart: { ...st.chart, tf: t } }));
                    setTfOpen(false);
                  }}
                  className={cn(
                    "h-11 w-16 rounded-lg font-condensed text-[17px] press",
                    t === tf ? "bg-secondary text-primary" : "text-foreground",
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {objOpen && (
        <BottomSheet title="Objects" onClose={() => setObjOpen(false)}>
          <div className="px-5 py-6 text-center text-[16px] text-muted-foreground">
            No objects on this chart
          </div>
        </BottomSheet>
      )}
      {symOpen && (
        <BottomSheet title="Symbols" onClose={() => setSymOpen(false)}>
          <SymbolGroupTabs value={symGroup} onChange={setSymGroup} className="mx-5 mb-1" />
          <div className="py-1">
            {symList.map((sp) => (
              <button
                key={sp.name}
                onClick={() => {
                  setState((st) => ({ ...st, chart: { ...st.chart, symbol: sp.name } }));
                  setSymOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-3 px-5 py-2.5 text-left press",
                  sp.name === symbol && "bg-secondary",
                )}
              >
                <SymbolIcon symbol={sp.name} size={30} />
                <div className="min-w-0">
                  <div className="font-condensed text-[17px] font-semibold">{sp.name}</div>
                  <div className="truncate text-[13px] text-muted-foreground">{sp.description}</div>
                </div>
              </button>
            ))}
          </div>
        </BottomSheet>
      )}
      {indOpen && (
        <BottomSheet title="Indicators" onClose={() => setIndOpen(false)}>
          <div className="px-5 py-2">
            <label className="flex items-center justify-between py-3 text-[16px]">
              Moving Average (14)
              <Switch checked={showMA} onCheckedChange={setShowMA} />
            </label>
          </div>
        </BottomSheet>
      )}
    </Page>
  );
}
