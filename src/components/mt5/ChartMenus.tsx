import type { ReactNode } from "react";
import {
  ChartCandlestick,
  ChartColumnBig,
  ChartLine,
  ChartNoAxesColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Copy,
  EyeOff,
  Lock,
  Shapes,
  SlidersVertical,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { TIMEFRAMES, type Timeframe } from "@/lib/market/symbols";
import { setChartPrefs, useChartPrefs, type ChartSwitch, type ChartType } from "@/lib/chart-prefs";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { IndicatorIcon, IosCrosshairIcon } from "./icons";

export type ChartAction = "indicators" | "crosshair" | "settings" | "objects" | "symbols";

/** Timeframes shown in one line across the top bar. */
export function TimeframeStrip({
  tf,
  onPick,
  className,
}: {
  tf: Timeframe;
  onPick: (tf: Timeframe) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Timeframes"
      className={cn(
        "relative z-50 grid shrink-0 grid-cols-9 items-center bg-background px-1 animate-fade",
        className,
      )}
    >
      {TIMEFRAMES.map((t) => (
        <button
          key={t}
          aria-pressed={t === tf}
          onClick={() => onPick(t)}
          className={cn(
            "h-11 min-w-0 font-condensed text-[17px] press",
            t === tf ? "font-bold text-primary" : "font-medium text-icon",
          )}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

export const WHEEL_SIZE = 236;
const WHEEL_BAND = 48;

/** Android: the blue ring that appears where the chart was tapped. */
export function ChartWheel({
  x,
  y,
  tf,
  crosshair,
  onTf,
  onAction,
  onClose,
}: {
  x: number;
  y: number;
  tf: Timeframe;
  crosshair: boolean;
  onTf: (tf: Timeframe) => void;
  onAction: (action: ChartAction) => void;
  onClose: () => void;
}) {
  const tools: { action: ChartAction; label: string; icon: ReactNode }[] = [
    { action: "indicators", label: "Indicators", icon: <IndicatorIcon size={24} /> },
    { action: "crosshair", label: "Crosshair", icon: <IosCrosshairIcon size={24} /> },
    { action: "settings", label: "Chart settings", icon: <SlidersVertical className="size-[22px]" strokeWidth={1.8} /> },
    { action: "objects", label: "Objects", icon: <Shapes className="size-[22px]" strokeWidth={1.8} /> },
    { action: "symbols", label: "Symbols", icon: <Copy className="size-[22px]" strokeWidth={1.8} /> },
  ];
  // Clockwise from the top, as in MT5 for Android: M15 … MN, the tools, then M1 and M5.
  const frames: Timeframe[] = ["M15", "M30", "H1", "H4", "D1", "W1", "MN"];
  const items: { key: string; label: string; content: ReactNode; active: boolean; run: () => void }[] = [
    ...frames.map((t) => ({ key: t, label: t, content: t as ReactNode, active: t === tf, run: () => onTf(t) })),
    ...tools.map((tool) => ({
      key: tool.action,
      label: tool.label,
      content: tool.icon,
      active: tool.action === "crosshair" && crosshair,
      run: () => onAction(tool.action),
    })),
    ...(["M1", "M5"] as Timeframe[]).map((t) => ({
      key: t,
      label: t,
      content: t as ReactNode,
      active: t === tf,
      run: () => onTf(t),
    })),
  ];
  const radius = (WHEEL_SIZE - WHEEL_BAND) / 2;
  return (
    <div className="absolute inset-0 z-50">
      <button aria-label="Close chart menu" className="absolute inset-0" onClick={onClose} />
      <div
        role="menu"
        aria-label="Chart menu"
        className="absolute rounded-full bg-primary text-primary-foreground shadow-2xl animate-pop"
        style={{ left: x - WHEEL_SIZE / 2, top: y - WHEEL_SIZE / 2, width: WHEEL_SIZE, height: WHEEL_SIZE }}
      >
        <button
          aria-label="Close chart menu"
          onClick={onClose}
          className="absolute rounded-full bg-background"
          style={{ inset: WHEEL_BAND }}
        />
        {items.map((item, index) => {
          const angle = -90 + (index * 360) / items.length;
          const rad = (angle * Math.PI) / 180;
          return (
            <button
              key={item.key}
              role="menuitem"
              aria-label={item.label}
              onClick={item.run}
              className={cn(
                "absolute grid size-11 place-items-center font-condensed text-[17px] font-semibold press",
                item.active && "opacity-55",
              )}
              style={{
                left: WHEEL_SIZE / 2 + radius * Math.cos(rad) - 22,
                top: WHEEL_SIZE / 2 + radius * Math.sin(rad) - 22,
                transform: `rotate(${angle + 90}deg)`,
              }}
            >
              {item.content}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** iPhone: the centred card that appears when the chart is tapped. */
export function IosChartDialog({
  title,
  onPick,
  onClose,
}: {
  title: string;
  onPick: (choice: "trade" | "indicators" | "objects" | "settings") => void;
  onClose: () => void;
}) {
  const pill =
    "h-[50px] w-full rounded-full bg-foreground/10 font-sans text-[18px] font-semibold text-foreground press";
  return (
    <div className="absolute inset-0 z-50 grid place-items-center px-10">
      <button aria-label="Close chart menu" className="absolute inset-0 bg-overlay animate-fade" onClick={onClose} />
      <div
        role="dialog"
        aria-label="Chart menu"
        className="relative w-full max-w-[330px] rounded-[30px] bg-popover p-4 shadow-2xl animate-pop"
      >
        <div className="px-3 pb-4 pt-2 font-sans text-[18px] font-medium leading-snug text-foreground">{title}</div>
        <div className="grid gap-1.5">
          <button className={cn(pill, "text-down")} onClick={() => onPick("trade")}>
            Trade
          </button>
          <button className={pill} onClick={() => onPick("indicators")}>
            Indicators
          </button>
          <button className={pill} onClick={() => onPick("objects")}>
            Objects
          </button>
          <button className={pill} onClick={() => onPick("settings")}>
            Settings
          </button>
          <button className={pill} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

const card = "overflow-hidden rounded-[26px] bg-[var(--ios-control-surface,var(--secondary))]";
const rowLine = "border-b border-border/70 last:border-b-0";

function ChartPage({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-label={title}
      className="chart-page absolute inset-0 z-50 flex flex-col bg-[var(--ios-surface,var(--background))] font-sans text-foreground"
    >
      <header className="relative grid h-[72px] shrink-0 place-items-center px-4">
        <button
          aria-label="Back"
          onClick={onBack}
          className="absolute left-4 grid size-11 place-items-center rounded-full bg-[var(--ios-control-surface,var(--secondary))] shadow-md press"
        >
          <ChevronLeft className="size-7 -translate-x-px" strokeWidth={2.6} />
        </button>
        <h1 className="text-[19px] font-bold">{title}</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-3 no-scrollbar">{children}</div>
    </div>
  );
}

export function IndicatorsPage({
  showMA,
  onShowMA,
  onBack,
}: {
  showMA: boolean;
  onShowMA: (value: boolean) => void;
  onBack: () => void;
}) {
  return (
    <ChartPage title="Indicators" onBack={onBack}>
      <div className={card}>
        <button
          aria-label="Main window"
          onClick={() => {
            if (showMA) toast.info("Moving Average is already on the chart");
            else onShowMA(true);
          }}
          className={cn("flex h-[54px] w-full items-center justify-between px-5 text-left press", rowLine)}
        >
          <span className="text-[19px] font-bold text-primary">Main window</span>
          <CirclePlus className="size-6 text-primary" strokeWidth={1.8} />
        </button>
        {showMA && (
          <div className={cn("flex h-[54px] items-center justify-between px-5", rowLine)}>
            <span className="text-[18px] font-medium">Moving Average (14)</span>
            <button
              aria-label="Remove Moving Average"
              onClick={() => onShowMA(false)}
              className="grid size-11 place-items-center text-down press"
            >
              <Trash2 className="size-5" />
            </button>
          </div>
        )}
      </div>
      <p className="px-5 pt-3 text-[15px] text-muted-foreground">To add an indicator tap window title</p>
    </ChartPage>
  );
}

const OBJECT_SHAPES: { label: string; path: string }[] = [
  { label: "Vertical line", path: "M12 4v16" },
  { label: "Horizontal line", path: "M4 12h16" },
  { label: "Trendline", path: "M5 19L19 5" },
  { label: "Trend by angle", path: "M4 18h13M4 18L16 8M19.5 12.5a1 1 0 1 0 .01 0" },
  { label: "Cycle lines", path: "M5 4v16M19 4v16M12 6a.8.8 0 1 0 .01 0M12 11.5a.8.8 0 1 0 .01 0M12 17a.8.8 0 1 0 .01 0" },
  { label: "Arrowed line", path: "M6 18L18 6M10 6h8v8" },
];

export function ObjectsPage({ onBack }: { onBack: () => void }) {
  const none = () => toast.info("No objects on this chart");
  const soon = () => toast.info("Drawing objects on the chart is not available yet");
  const top = "flex h-11 items-center justify-center gap-2.5 rounded-xl bg-[var(--ios-control-surface,var(--secondary))] text-[17px] font-semibold press";
  return (
    <ChartPage title="Objects" onBack={onBack}>
      <div className="grid grid-cols-2 gap-2.5">
        <button className={top} onClick={none}>
          <Lock className="size-5" strokeWidth={2} /> Lock all
        </button>
        <button className={top} onClick={none}>
          <EyeOff className="size-6" strokeWidth={2} /> Hide all
        </button>
      </div>
      <div className={cn(card, "mt-4")}>
        {["Add Object", "Add Text"].map((label) => (
          <button
            key={label}
            onClick={soon}
            className={cn("flex h-[52px] w-full items-center justify-between px-5 text-left press", rowLine)}
          >
            <span className="text-[19px] font-semibold">{label}</span>
            <ChevronRight className="size-5 text-muted-foreground" strokeWidth={2.4} />
          </button>
        ))}
      </div>
      <div className="grid grid-cols-6 px-3 pt-2 text-primary">
        {OBJECT_SHAPES.map((shape) => (
          <button
            key={shape.label}
            aria-label={shape.label}
            title={shape.label}
            onClick={soon}
            className="grid h-12 place-items-center press"
          >
            <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
              <path d={shape.path} />
            </svg>
          </button>
        ))}
      </div>
      <p className="px-5 pt-8 text-[15px] leading-snug text-muted-foreground">
        Long tap the object on the chart to edit or delete it
      </p>
    </ChartPage>
  );
}

const TYPES: { type: ChartType; label: string; icon: ReactNode }[] = [
  { type: "bar", label: "Bar Chart", icon: <ChartNoAxesColumn className="size-5" /> },
  { type: "candles", label: "Candlesticks", icon: <ChartCandlestick className="size-5" /> },
  { type: "line", label: "Line Chart", icon: <ChartLine className="size-5" /> },
  { type: "heikin", label: "Heikin Ashi", icon: <ChartColumnBig className="size-5" /> },
];
const SWITCHES: { key: ChartSwitch; label: string }[] = [
  { key: "volumes", label: "Volumes" },
  { key: "tickVolumes", label: "Tick Volumes" },
  { key: "periodSeparators", label: "Period Separators" },
  { key: "askLine", label: "Ask Price Line" },
  { key: "countdown", label: "Countdown to Bar Close" },
  { key: "freeMovement", label: "Free chart movement" },
  { key: "ohlc", label: "OHLC" },
  { key: "dataWindow", label: "Data Window" },
];

export function ChartSettingsPage({ onBack }: { onBack: () => void }) {
  const prefs = useChartPrefs();
  return (
    <ChartPage title="Charts" onBack={onBack}>
      <div className={card} role="radiogroup" aria-label="Chart type">
        {TYPES.map((item) => (
          <button
            key={item.type}
            role="radio"
            aria-checked={prefs.type === item.type}
            onClick={() => setChartPrefs({ type: item.type })}
            className="flex h-[56px] w-full items-center gap-4 pl-5 text-left press"
          >
            <span className="text-primary">{item.icon}</span>
            <span className={cn("flex h-full flex-1 items-center justify-between pr-5", rowLine)}>
              <span className="text-[19px] font-semibold">{item.label}</span>
              {prefs.type === item.type && <Check className="size-6 text-primary" strokeWidth={3} />}
            </span>
          </button>
        ))}
      </div>
      <div className={cn(card, "mt-9")}>
        {SWITCHES.map((item) => (
          <label key={item.key} className={cn("mx-5 flex h-[56px] items-center justify-between", rowLine)}>
            <span className="text-[19px] font-semibold">{item.label}</span>
            <Switch checked={prefs[item.key]} onCheckedChange={(value) => setChartPrefs({ [item.key]: value })} />
          </label>
        ))}
      </div>
      <div className={cn(card, "mt-9")}>
        <label className="mx-5 flex h-[56px] items-center justify-between">
          <span className="text-[19px] font-semibold">Trade Orders</span>
          <Switch checked={prefs.tradeOrders} onCheckedChange={(value) => setChartPrefs({ tradeOrders: value })} />
        </label>
      </div>
    </ChartPage>
  );
}
