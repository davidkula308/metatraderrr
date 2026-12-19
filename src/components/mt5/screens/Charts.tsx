import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Crosshair } from "lucide-react";
import { toast } from "sonner";
import { getSpec, isSynthetic, minLot, shownAsk, type Timeframe } from "@/lib/market/symbols";
import { useSymbolGroup, type SymbolGroup } from "@/lib/market/use-symbols";
import { SymbolGroupTabs } from "../SymbolPicker";
import { dispatch, getState, setState, useTerminal } from "@/lib/trading/store";
import { cn } from "@/lib/utils";
import { CandleChart } from "../CandleChart";
import { BigPrice } from "../PriceText";
import { BottomSheet, IconBtn, Page, TopBar } from "../Shell";
import { LinkedNotice } from "../FbsLink";
import {
  ChartSettingsPage,
  ChartWheel,
  IndicatorsPage,
  IosChartDialog,
  ObjectsPage,
  TimeframeStrip,
  WHEEL_SIZE,
  type ChartAction,
} from "../ChartMenus";
import { hydrateChartPrefs } from "@/lib/chart-prefs";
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
  const [setOpen, setSetOpen] = useState(false);
  const [tapMenu, setTapMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const openedAt = useRef(0);
  /** Ignores the click a phone may still deliver right after the tap that opened the menu. */
  const closeTapMenu = () => {
    if (Date.now() - openedAt.current > 350) setTapMenu(null);
  };
  const navigate = useNavigate();

  useEffect(() => {
    hydrateChartPrefs();
  }, []);

  const pickTf = (t: Timeframe) => {
    setState((st) => ({ ...st, chart: { ...st.chart, tf: t } }));
    setTfOpen(false);
    setTapMenu(null);
  };

  const runAction = (action: ChartAction) => {
    setTapMenu(null);
    if (action === "indicators") setIndOpen(true);
    else if (action === "objects") setObjOpen(true);
    else if (action === "settings") setSetOpen(true);
    else if (action === "symbols") setSymOpen(true);
    else setCrosshair((c) => !c);
  };

  /**
   * A short tap opens the chart menu; dragging the chart does not. Runs on pointer-up
   * because the chart library cancels the click that follows a touch.
   */
  const chartTap = (e: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    press.current = null;
    if (!start || Date.now() - start.at > 500) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return;
    if ((e.target as HTMLElement).closest("button")) return;
    if (crosshair) {
      setCrosshair(false);
      return;
    }
    const frame = e.currentTarget.offsetParent as HTMLElement | null;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const scale = rect.width / frame.offsetWidth || 1;
    const half = WHEEL_SIZE / 2 + 4;
    const clamp = (v: number, size: number) => Math.max(half, Math.min(size - half, v));
    openedAt.current = Date.now();
    setTapMenu({
      x: clamp((e.clientX - rect.left) / scale, frame.offsetWidth),
      y: clamp((e.clientY - rect.top) / scale, frame.offsetHeight),
    });
  };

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
      else toast.error(res?.error ?? "Order failed, check your connection");
    });
  };

  return (
    <Page>
      {tfOpen && <TimeframeStrip tf={tf} onPick={pickTf} className={android ? "h-14" : "h-16"} />}
      {!android && !tfOpen && (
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
              <IosCrosshairIcon size={25} />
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
      {android && !tfOpen && (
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
      <LinkedNotice />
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
      <div
        className="relative min-h-0 flex-1"
        onPointerDownCapture={(e) => {
          press.current = { x: e.clientX, y: e.clientY, at: Date.now() };
        }}
        onPointerUp={chartTap}
        onPointerCancel={() => {
          press.current = null;
        }}
      >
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
        <button aria-label="Close timeframes" className="absolute inset-0 z-40" onClick={() => setTfOpen(false)} />
      )}
      {tapMenu && android && (
        <ChartWheel
          x={tapMenu.x}
          y={tapMenu.y}
          tf={tf}
          crosshair={crosshair}
          onTf={pickTf}
          onAction={runAction}
          onClose={closeTapMenu}
        />
      )}
      {tapMenu && !android && (
        <IosChartDialog
          title={`${symbol}: ${spec.description}`}
          onClose={closeTapMenu}
          onPick={(choice) => {
            if (choice === "trade") {
              setTapMenu(null);
              void navigate({ to: "/order", search: { symbol } });
            } else runAction(choice);
          }}
        />
      )}
      {objOpen && <ObjectsPage onBack={() => setObjOpen(false)} />}
      {setOpen && <ChartSettingsPage onBack={() => setSetOpen(false)} />}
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
      {indOpen && <IndicatorsPage showMA={showMA} onShowMA={setShowMA} onBack={() => setIndOpen(false)} />}
    </Page>
  );
}
