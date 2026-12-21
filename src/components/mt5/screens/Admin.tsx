import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, Link } from "@tanstack/react-router";
import { Pause, Play, Square, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { getSpec, minLot } from "@/lib/market/symbols";
import { SymbolSelect } from "../SymbolPicker";
import { closePrice, fmtMoney, positionProfit } from "@/lib/trading/calc";
import { computeStartAt, batchTarget } from "@/lib/trading/engine";
import { dispatch, isAdminUnlocked, nowMs, patchAccount, patchAdmin, useTerminal } from "@/lib/trading/store";
import type { AdminConfig, Duration } from "@/lib/trading/types";
import { dateInZone, fmtCountdown, formatInZone, POPULAR_ZONES, type TimeUnit } from "@/lib/time";
import { cn } from "@/lib/utils";
import { refreshHomeScreenLinks } from "@/lib/app/home-screen";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ShieldCheck } from "lucide-react";
import { Page, Scroll, TopBar } from "../Shell";
import { PositionsList, TradeSummary } from "./Trade";
import { ClearBalanceSection, ClearHistorySection } from "./ClearHistory";
import { DepositControl } from "./DepositControl";
import { setInterface, useAppInterface, useChartGrid, setChartGrid, useSameTradePrice, setSameTradePrice } from "@/lib/interface";
import { CurrentDeviceLicense } from '../CurrentDeviceLicense';
import { SpeedControl } from './SpeedControl';
import { FbsAccountSettings } from '../FbsLink';
import { TradeBoldness } from './TradeBoldness';
import { DeleteAccounts } from './DeleteAccounts';

function useNow(ms = 1000) {
  const [n, setN] = useState(() => nowMs());
  useEffect(() => {
    const id = setInterval(() => setN(nowMs()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return n;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b-8 border-section">
      <div className="px-4 pb-1 pt-4 text-[13px] font-semibold uppercase tracking-wide text-primary">{title}</div>
      <div className="space-y-3 px-4 pb-4 pt-1">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-[14px] font-medium text-foreground">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[12px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

const inputCls =
  "font-num h-11 w-full rounded-lg border border-input bg-background px-3 text-[16px] text-foreground outline-none focus:border-primary";

/** Shrink an uploaded picture to a 512px square PNG so it stays small enough to save. */
function toIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      const k = Math.max(512 / img.width, 512 / img.height);
      const w = img.width * k, h = img.height * k;
      ctx.drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h);
      URL.revokeObjectURL(url);
      let out = c.toDataURL("image/png");
      if (out.length > 380_000) out = c.toDataURL("image/webp", 0.85);
      resolve(out);
    };
    img.onerror = () => reject(new Error("bad image"));
    img.src = url;
  });
}

function HomeScreenSection({ a }: { a: AdminConfig }) {
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      patchAdmin({ appName: (a.appName ?? "").trim(), appIcon: a.appIcon ?? "" });
      await new Promise((r) => setTimeout(r, 1500));
      refreshHomeScreenLinks((a.appName ?? "").trim() || "MetaTrader 5", Date.now(), a.appIcon ?? '');
      toast.success("Saved. Remove the old home-screen icon and add the app again to see the new one.", { duration: 7000 });
    } finally { setSaving(false); }
  };
  return (
    <Section title="Home screen app">
      <Field label="App name" hint="Shown under the icon when the app is added to the home screen.">
        <input value={a.appName ?? ""} maxLength={30} placeholder="MetaTrader 5" onChange={(e) => patchAdmin({ appName: e.target.value })} className={inputCls} />
      </Field>
      <div>
        <span className="text-[14px] font-medium text-foreground">App icon</span>
        <div className="mt-2 flex items-center gap-3">
          <img src={a.appIcon || "/app-icon.png"} alt="App icon" className="h-16 w-16 rounded-2xl border border-input object-cover" />
          <label className="cursor-pointer rounded-lg border border-input px-3 py-2 text-[14px] text-primary">
            Upload image
            <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const icon = await toIcon(f);
                if (icon.length > 400_000) return void toast.error("Image is too large");
                patchAdmin({ appIcon: icon });
                toast.success("App icon updated");
              } catch { toast.error("Could not read that image"); }
            }} />
          </label>
          {a.appIcon && <button type="button" className="text-[14px] text-muted-foreground" onClick={() => patchAdmin({ appIcon: "" })}>Use default</button>}
          <button type="button" disabled={saving} onClick={save} className="ml-auto rounded-lg bg-primary px-3 py-2 text-[14px] font-medium text-primary-foreground disabled:opacity-60">
            {saving ? "Saving…" : "Save icon & name"}
          </button>
        </div>
        <span className="mt-1 block text-[12px] text-muted-foreground">After saving, phones show the new icon and name once the app is removed from the home screen and added again (phones keep the old icon until then).</span>
      </div>
    </Section>
  );
}


function NumInput({ value, onChange, step = 1, min = 0 }: { value: number; onChange: (v: number) => void; step?: number; min?: number }) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => {
    if (Number(txt) !== value) setTxt(String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      value={txt}
      onChange={(e) => {
        setTxt(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(n) && n >= min) onChange(n);
      }}
      className={inputCls}
    />
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={cn(
            "h-9 flex-1 rounded-md text-[14px] font-medium transition-colors",
            value === o.v ? "bg-background text-primary shadow-sm" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function DurationInput({ value, onChange }: { value: Duration; onChange: (d: Duration) => void }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-2">
      <NumInput value={value.value} onChange={(v) => onChange({ ...value, value: v })} />
      <select
        value={value.unit}
        onChange={(e) => onChange({ ...value, unit: e.target.value as TimeUnit })}
        className="h-11 rounded-lg border border-input bg-background px-2 text-[15px]"
      >
        <option value="seconds">Seconds</option>
        <option value="minutes">Minutes</option>
        <option value="hours">Hours</option>
      </select>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = {
  idle: "Not running",
  scheduled: "Scheduled",
  running: "Running",
  stopping: "Finishing open trades",
  finished: "Finished",
};

export function AdminScreen() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => setOk(isAdminUnlocked()), []);
  if (ok === null) return null;
  if (!ok) return <Navigate to="/settings" />;
  return <AdminPanel />;
}

function AdminPanel() {
  const s = useTerminal();
  const interfaceMode = useAppInterface();
  const chartGrid = useChartGrid();
  const sameTradePrice = useSameTradePrice();
  const now = useNow();
  const a = s.admin;
  const e = s.engine;
  const linked = s.account.linkedBroker;
  const [balance, setBalance] = useState(String(s.account.balance));
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone");
    } catch {
      return POPULAR_ZONES.map((z) => z.tz);
    }
  }, []);
  const q = s.display[a.symbol];
  const spec = getSpec(a.symbol);
  const live = e.status === "scheduled" || e.status === "running" || e.status === "stopping";

  const batch = e.batch;
  const floating = batch
    ? s.positions
        .filter((p) => batch.tickets.includes(p.ticket))
        .reduce((acc, p) => {
          const pq = s.display[p.symbol];
          return pq ? acc + positionProfit(p, closePrice(p.type, pq), s.display) : acc;
        }, 0)
    : 0;

  let timerLabel = "";
  if (e.status === "scheduled" && e.startAt) timerLabel = `Starts in ${fmtCountdown(e.startAt - now)}`;
  else if (live && batch) timerLabel = batch.toOpen > 0 ? "Opening trades…" : "Managing open trades…";
  else if (live && e.nextBatchAt) timerLabel = `Next batch in ${fmtCountdown(e.nextBatchAt - now)}`;

  const startPreview = computeStartAt(a, now);
  const startDiff = startPreview - now;

  const start = () => {
    if (a.startMode === "clock" && (!a.startDate || !a.startTime)) {
      toast.error("Pick a start date and time");
      return;
    }
    void dispatch({ t: "start" });
    toast.success("Simulation started");
  };

  return (
    <Page nav={false}>
      <TopBar back title="Admin" />
      <Scroll>
        <div className="border-b-8 border-section px-4 py-4">
          <Button asChild variant="outline" className="h-11 w-full justify-start"><Link to="/licenses"><ShieldCheck />License management</Link></Button>
        </div>
        {/* Status */}
        <CurrentDeviceLicense />
        <Section title="Manage Accounts">
          <DeleteAccounts />
        </Section>
        {/* The simulated run belongs to the simulated account; the FBSS account only mirrors the broker. */}
        {!linked && <div className="m-4 rounded-2xl bg-section p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] uppercase tracking-wide text-muted-foreground">Status</span>
            <span
              className={cn(
                "rounded-full px-3 py-0.5 text-[13px] font-medium",
                e.status === "running" ? "bg-pill-profit text-up" : e.status === "scheduled" || e.status === "stopping" ? "bg-pill text-icon" : "bg-pill text-muted-foreground",
              )}
            >
              {STATUS_LABEL[e.status]}
            </span>
          </div>
          {timerLabel && <div className="font-num mt-2 text-[18px] text-foreground">{timerLabel}</div>}
          {e.endAt && live && <div className="font-num text-[13px] text-muted-foreground">Automation ends in {fmtCountdown(e.endAt - now)}</div>}
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="font-num text-[20px]">{a.mode === "auto" ? e.entriesOpened ?? 0 : e.batchesDone}</div>
              <div className="text-[12px] text-muted-foreground">{a.mode === "auto" ? "Trades" : "Batches"}</div>
            </div>
            <div>
              <div className={cn("font-num text-[20px]", floating < 0 ? "text-down" : "text-up")}>{fmtMoney(floating)}</div>
              <div className="text-[12px] text-muted-foreground">Floating</div>
            </div>
            <div>
              <div className={cn("font-num text-[20px]", e.totalProfit < 0 ? "text-down" : "text-up")}>{fmtMoney(e.totalProfit)}</div>
              <div className="text-[12px] text-muted-foreground">Closed P/L</div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {!live ? (
              <button onClick={start} className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-medium text-primary-foreground">
                <Play className="h-4 w-4" /> Start
              </button>
            ) : e.status === "stopping" ? (
              <button
                onClick={() => void dispatch({ t: "resume" })}
                className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-primary font-medium text-primary-foreground"
              >
                <Play className="h-4 w-4" /> Resume
              </button>
            ) : (
              <button
                onClick={() => void dispatch({ t: "pause" })}
                className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-secondary font-medium text-primary"
              >
                <Pause className="h-4 w-4" /> Pause
              </button>
            )}
            <button
              onClick={() => {
                void dispatch({ t: "stop" });
                toast("Simulation stopped");
              }}
              className="flex h-11 items-center justify-center gap-2 rounded-xl border border-down font-medium text-down"
            >
              <Square className="h-4 w-4" /> Stop
            </button>
          </div>
          <div className="mt-2 text-[12px] text-muted-foreground">
            Pause finishes open trades individually. Stop closes simulated trades immediately.
          </div>
        </div>}

        {/* Live view */}
        <Section title="Live view (Trade section)">
          {/* Same wrapper classes as the Trade tab so the saved boldness shows here in both looks. */}
          <div className="ios-trade-scroll android-trade-scroll -mx-4">
            <TradeSummary />
            <PositionsList emptyText="No trades" />
          </div>
        </Section>

        <Section title="Device interface">
          <div role="group" aria-label="Device interface" className="grid grid-cols-2 gap-2">
            <Button variant={interfaceMode === "android" ? "default" : "outline"} aria-pressed={interfaceMode === "android"} onClick={() => setInterface("android")}>Android</Button>
            <Button variant={interfaceMode === "ios" ? "default" : "outline"} aria-pressed={interfaceMode === "ios"} onClick={() => setInterface("ios")}>iPhone / iOS</Button>
          </div>
        </Section>
        <Section title="Chart grid lines">
          <div role="group" aria-label="Chart grid lines" className="grid grid-cols-2 gap-2">
            <Button variant={chartGrid ? "default" : "outline"} aria-pressed={chartGrid} onClick={() => setChartGrid(true)}>Show grid</Button>
            <Button variant={!chartGrid ? "default" : "outline"} aria-pressed={!chartGrid} onClick={() => setChartGrid(false)}>No grid</Button>
          </div>
        </Section>
        <Section title="Open trade current price">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[14px] font-medium">Same current price for buy and sell</div>
              <div className="text-[12px] text-muted-foreground">
                {sameTradePrice
                  ? "All open trades on a pair show the same right-hand price, whether buy or sell."
                  : "Default: open buys share one right-hand price and open sells share another."}
              </div>
            </div>
            <Switch aria-label="Same current price for buy and sell" checked={sameTradePrice} onCheckedChange={setSameTradePrice} />
          </div>
        </Section>
        <Section title="Trade text boldness and size">
          <TradeBoldness />
        </Section>
        <HomeScreenSection a={a} />

        {linked ? (<>
          <Section title="FBSS account">
            <FbsAccountSettings key={`${linked.login}|${linked.server}|${linked.name}|${linked.icon?.length ?? 0}`} link={linked} inputCls={inputCls} />
          </Section>
          {/* The speed is this account's own setting: it governs how fast its trade numbers move. */}
          <Section title="Execution speed">
            <SpeedControl admin={a} />
            <p className="text-[12px] text-muted-foreground">Applies to the trades shown on this FBS account.</p>
          </Section>
        </>) : (<>
        <Section title="Account">
          <DepositControl inputCls={inputCls} />
          <Field label="Account balance (USD)" hint="Set balance adds a deposit or withdrawal. Reset clears all trades and history.">
            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              <input type="number" inputMode="decimal" value={balance} onChange={(ev) => setBalance(ev.target.value)} className={inputCls} />
              <button
                onClick={() => {
                  const v = Number(balance);
                  if (!Number.isFinite(v) || v < 0) {
                    toast.error("Enter a valid amount");
                    return;
                  }
                  void dispatch({ t: "setBalance", value: v });
                  toast.success("Balance updated");
                }}
                className="h-11 rounded-lg bg-primary px-3 text-[14px] font-medium text-primary-foreground"
              >
                Set
              </button>
              <button
                aria-label="Reset account"
                onClick={() => {
                  const v = Number(balance);
                  if (!Number.isFinite(v) || v <= 0) {
                    toast.error("Enter a valid amount");
                    return;
                  }
                  void dispatch({ t: "reset", value: v });
                  toast.success("Account reset");
                }}
                className="grid h-11 w-11 place-items-center rounded-lg border border-input text-icon"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Leverage">
              <select
                value={s.account.leverage}
                onChange={(ev) => patchAccount({ leverage: Number(ev.target.value) })}
                className="h-11 w-full rounded-lg border border-input bg-background px-2"
              >
                {[50, 100, 200, 500, 1000, 2000, 3000].map((l) => (
                  <option key={l} value={l}>
                    1:{l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Login">
              <input value={s.account.login} onChange={(ev) => patchAccount({ login: ev.target.value })} className={inputCls} />
            </Field>
          </div>
          <Field label="Account name">
            <input value={s.account.name} onChange={(ev) => patchAccount({ name: ev.target.value })} className={inputCls} />
          </Field>
          <Field label="Server">
            <input value={s.account.server} onChange={(ev) => patchAccount({ server: ev.target.value })} className={inputCls} />
          </Field>
        </Section>

        <Section title="Trade history">
          <ClearHistorySection inputCls={inputCls} />
        </Section>

        <Section title="Deposit and withdrawal history">
          <ClearBalanceSection />
        </Section>

        <Section title="Trades">
          <div className="grid grid-cols-2 gap-3">
            {a.mode === "once" && <Field label="Trades in single run">
              <NumInput value={a.trades} min={1} onChange={(v) => patchAdmin({ trades: Math.max(1, Math.round(v)) })} />
            </Field>}
            <Field label="Lot size">
              <NumInput value={a.lot} step={0.01} min={minLot(a.symbol)} onChange={(v) => patchAdmin({ lot: Math.max(minLot(a.symbol), Math.round(v * 100) / 100) })} />
            </Field>
          </div>
          <Field label="Pair">
            <SymbolSelect value={a.symbol} onChange={(symbol) => patchAdmin({ symbol })} label="Pair" />
          </Field>
          {spec.kind === "synthetic" && (
            <p className="text-[13px] text-muted-foreground">
              Smallest lot for {a.symbol}: {minLot(a.symbol)}. A smaller lot is raised to it.
            </p>
          )}
          <div className="flex items-center justify-between rounded-lg bg-section px-3 py-2">
            <span className="font-condensed text-[16px] font-semibold">{a.symbol} live</span>
            <span className="font-num text-[16px]">
              <span className="text-down">{q ? q.bid.toFixed(spec.digits) : "…"}</span>
              {" / "}
              <span className="text-up">{q ? q.ask.toFixed(spec.digits) : "…"}</span>
            </span>
          </div>
          <Field label="Direction">
            <Segmented
              value={a.direction}
              onChange={(v) => patchAdmin({ direction: v })}
              options={[
                { v: "random", label: "Random" },
                { v: "buy", label: "Buy" },
                { v: "sell", label: "Sell" },
              ]}
            />
          </Field>
        </Section>

        <Section title="Close rules">
          <Field label="Trade hold time (seconds)">
            <NumInput value={a.holdSeconds ?? 4} min={0} onChange={(v) => patchAdmin({ holdSeconds: v })} />
          </Field>
          <Field label="Interval between pairs of trades (seconds)">
            <NumInput value={a.openingIntervalSeconds ?? 1.5} step={0.1} min={0.2} onChange={(v) => patchAdmin({ openingIntervalSeconds: v })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Minimum profit / 0.01 lot (USD)">
              <NumInput value={a.profitMin ?? 0.6} step={0.01} min={0.01} onChange={(v) => patchAdmin({ profitMin: v, profitMax: Math.max(v, a.profitMax ?? 1.6) })} />
            </Field>
            <Field label="Maximum profit / 0.01 lot (USD)">
              <NumInput value={a.profitMax ?? 1.6} step={0.01} min={a.profitMin ?? 0.6} onChange={(v) => patchAdmin({ profitMax: v })} />
            </Field>
          </div>
          <Field label="Close on">
            <Segmented
              value={a.closeOn}
              onChange={(v) => patchAdmin({ closeOn: v })}
              options={[
                { v: "profit", label: "On profit" },
                { v: "loss", label: "On loss" },
              ]}
            />
          </Field>
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
            <div>
              <div className="text-[14px] font-medium">Account profit / % equity limit</div>
            </div>
            <Switch checked={!!a.useTarget} onCheckedChange={(v) => patchAdmin({ useTarget: v })} />
          </div>
          {a.useTarget && (<>
          <Field label="Account target type">
            <Segmented
              value={a.targetType}
              onChange={(v) => patchAdmin({ targetType: v })}
              options={[
                { v: "amount", label: "Amount ($)" },
                { v: "percent", label: "% of equity" },
              ]}
            />
          </Field>
          <Field
            label={a.targetType === "amount" ? `${a.closeOn === "profit" ? "Profit" : "Loss"} target (USD)` : `${a.closeOn === "profit" ? "Profit" : "Loss"} target (% of equity)`}
            hint={`Account limit: ${batchTarget(a, s.engine.startEquity ?? s.account.balance).toFixed(2)} USD`}
          >
            <NumInput value={a.targetValue} step={0.1} onChange={(v) => patchAdmin({ targetValue: v })} />
          </Field>
          </>)}
          <div className="flex items-center justify-between rounded-lg border border-dashed border-border px-3 py-2">
            <div>
              <div className="text-[14px] font-medium">Use TP and SL</div>
              <div className="text-[12px] text-muted-foreground">Coming in a later update</div>
            </div>
            <Switch checked={a.useTpSl} disabled onCheckedChange={(v) => patchAdmin({ useTpSl: v })} />
          </div>
        </Section>

        <Section title="Execution speed">
          <Field label="Opening mode">
            <Segmented
              value={a.openStyle ?? "rolling"}
              onChange={(v) => patchAdmin({ openStyle: v })}
              options={[
                { v: "rolling", label: "Rolling (2–3 at a time)" },
                { v: "batch", label: "Batch (all at once)" },
              ]}
            />
          </Field>
          {(a.openStyle ?? "rolling") === "batch" && <Field label="Trades per batch">
            <NumInput value={a.batchSize ?? 6} min={1} onChange={(v) => patchAdmin({ batchSize: Math.max(1, Math.min(50, Math.round(v))) })} />
          </Field>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cooldown after trades (0 = off)">
              <NumInput value={a.cooldownAfter ?? 0} min={0} onChange={(v) => patchAdmin({ cooldownAfter: Math.max(0, Math.round(v)) })} />
            </Field>
            <Field label="Cooldown (seconds)">
              <NumInput value={a.cooldownSeconds ?? 7} min={0} onChange={(v) => patchAdmin({ cooldownSeconds: Math.max(0, v) })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Seconds in loss">
              <NumInput value={a.lossSeconds ?? 0} step={0.1} min={0} onChange={(v) => patchAdmin({ lossSeconds: Math.max(0, v), profitSeconds: a.profitSeconds ?? 2 })} />
            </Field>
            <Field label="Seconds in profit (0 = automatic)">
              <NumInput value={a.profitSeconds ?? 0} step={0.1} min={0} onChange={(v) => patchAdmin({ profitSeconds: Math.max(0, v), lossSeconds: a.lossSeconds ?? 0.5 })} />
            </Field>
          </div>
          <SpeedControl admin={a} />
          <p className="text-[12px] text-muted-foreground">Applies to Automation runs here and to the High Frequency Bot.</p>
        </Section>

        <Section title="Automation">
          <Field label="Run">
            <Segmented
              value={a.mode}
              onChange={(v) => patchAdmin({ mode: v })}
              options={[
                { v: "once", label: "One time" },
                { v: "auto", label: "Automation" },
              ]}
            />
          </Field>
          {a.mode === "auto" && (
            <>
              <Field label="Keep repeating">
                <Segmented
                  value={a.runFor}
                  onChange={(v) => patchAdmin({ runFor: v })}
                  options={[
                    { v: "duration", label: "For a set time" },
                    { v: "untilPaused", label: "Until paused" },
                  ]}
                />
              </Field>
              {a.runFor === "duration" && (
                <Field label="Run for">
                  <DurationInput value={a.runDuration} onChange={(d) => patchAdmin({ runDuration: d })} />
                </Field>
              )}
            </>
          )}
        </Section>

        <Section title="Start time">
          <Segmented
            value={a.startMode}
            onChange={(v) => {
              const patch: Partial<AdminConfig> = { startMode: v };
              if (v === "clock" && !a.startDate) {
                patch.startDate = dateInZone(nowMs(), a.startTz);
                patch.startTime = formatInZone(nowMs() + 10 * 60_000, a.startTz, false);
              }
              patchAdmin(patch);
            }}
            options={[
              { v: "now", label: "Now" },
              { v: "relative", label: "After" },
              { v: "clock", label: "At time" },
            ]}
          />
          {a.startMode === "relative" && (
            <Field label="Start after">
              <DurationInput value={a.startRelative} onChange={(d) => patchAdmin({ startRelative: d })} />
            </Field>
          )}
          {a.startMode === "clock" && (
            <>
              <Field label="Time zone">
                <select value={a.startTz} onChange={(ev) => patchAdmin({ startTz: ev.target.value })} className="h-11 w-full rounded-lg border border-input bg-background px-2">
                  <optgroup label="Popular">
                    {POPULAR_ZONES.map((z) => (
                      <option key={z.tz} value={z.tz}>
                        {z.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="All time zones">
                    {zones.map((z) => (
                      <option key={z} value={z}>
                        {z.replace(/_/g, " ")}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </Field>
              <div className="rounded-lg bg-section px-3 py-2 text-[14px]">
                Current time there: <span className="font-num font-semibold">{formatInZone(now, a.startTz)}</span>{" "}
                <span className="text-muted-foreground">({dateInZone(now, a.startTz)})</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date">
                  <input type="date" value={a.startDate} onChange={(ev) => patchAdmin({ startDate: ev.target.value })} className={inputCls} />
                </Field>
                <Field label="Time">
                  <input type="time" value={a.startTime} onChange={(ev) => patchAdmin({ startTime: ev.target.value })} className={inputCls} />
                </Field>
              </div>
            </>
          )}
          {a.startMode !== "now" && (
            <div className="text-[13px] text-muted-foreground">
              {startDiff > 0 ? (
                <>
                  Starts in <span className="font-num font-semibold text-foreground">{fmtCountdown(startDiff)}</span> · your time{" "}
                  {new Date(startPreview).toLocaleTimeString("en-GB")}
                </>
              ) : (
                "This time has passed – it will start right away."
              )}
            </div>
          )}
          <div className="mt-2 rounded-xl border border-border">
            <div className="border-b border-border px-3 py-2 text-[13px] font-medium text-muted-foreground">World clock (online time)</div>
            {POPULAR_ZONES.map((z) => (
              <div key={z.tz} className="flex justify-between px-3 py-1.5 text-[14px]">
                <span>{z.label}</span>
                <span className="font-num">{formatInZone(now, z.tz)}</span>
              </div>
            ))}
          </div>
        </Section>
        </>)}
        <div className="h-8" />
      </Scroll>
    </Page>
  );
}

