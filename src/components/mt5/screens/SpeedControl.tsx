import { useEffect, useState } from "react";
import { Play, Square } from "lucide-react";
import { toast } from "sonner";
import { Slider } from "@/components/ui/slider";
import { fmtMoney } from "@/lib/trading/calc";
import { MARK_SPEED_MAX, MARK_SPEED_MIN, clampMarkSpeed, markInterval, markSwing } from "@/lib/trading/scalp";
import { dispatch, sendSpeedToBroker } from "@/lib/trading/store";
import type { AdminConfig } from "@/lib/trading/types";

/** Sample rows for the preview: three winners and one small loser, like a real group of four. */
const SAMPLE = [
  { id: 1, side: "buy", win: true, at: 0.95 },
  { id: 2, side: "sell", win: true, at: 1.4 },
  { id: 3, side: "buy", win: true, at: 0.7 },
  { id: 4, side: "sell", win: false, at: 0.35 },
] as const;

/** Speed slider, a live preview of how open trades will move, and one save for the whole section. */
export function SpeedControl({ admin }: { admin: AdminConfig }) {
  const saved = clampMarkSpeed(admin.markSpeed);
  const [speed, setSpeed] = useState(saved);
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => setSpeed(saved), [saved]);

  const ms = markInterval(speed);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setStep((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [playing, ms]);

  const scale = Math.max(0.01, admin.lot) / 0.01;
  const save = async () => {
    setSaving(true);
    try {
      const res = await dispatch({ t: "admin", patch: {
        markSpeed: speed,
        openStyle: admin.openStyle ?? "rolling",
        batchSize: admin.batchSize ?? 6,
        cooldownAfter: admin.cooldownAfter ?? 0,
        cooldownSeconds: admin.cooldownSeconds ?? 7,
        ...(admin.lossSeconds !== undefined ? { lossSeconds: admin.lossSeconds } : {}),
        ...(admin.profitSeconds !== undefined ? { profitSeconds: admin.profitSeconds } : {}),
      } });
      if (res === null) throw new Error("not saved");
      // In the FBSS account the saved speed goes straight on to FBSS, which passes it to its bot.
      const sent = await sendSpeedToBroker();
      if (!sent) toast.success(`Speed and execution settings saved (${speed}%)`);
      else if (sent.ok && sent.synced) toast.success(sent.forwarded ? `Speed ${speed}% saved here, at FBSS and sent to the bot` : `Speed ${speed}% saved here and at FBSS`);
      else if (sent.ok) toast(`Speed ${speed}% saved in this app. FBSS cannot take the speed yet.`, { duration: 7000 });
      else toast(`Speed ${speed}% saved in this app, but FBSS was not updated: ${sent.error}. Save again to retry.`, { duration: 7000 });
    } catch {
      toast.error("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl bg-section p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[14px] font-medium">Profit change speed</span>
        <span className="font-num text-[16px] font-bold text-primary" data-testid="speed-value">{speed}%</span>
      </div>
      <Slider
        aria-label="Profit change speed"
        min={MARK_SPEED_MIN}
        max={MARK_SPEED_MAX}
        step={5}
        value={[speed]}
        onValueChange={(v) => setSpeed(clampMarkSpeed(v[0]))}
      />
      <div className="flex items-center justify-between text-[12px] text-muted-foreground">
        <span>Slower</span>
        <button type="button" className="underline" onClick={() => setSpeed(100)}>Default 100%</button>
        <span>Faster</span>
      </div>
      <p className="text-[12px] text-muted-foreground">
        About {(1000 / ms).toFixed(ms > 150 ? 1 : 0)} changes a second{speed !== saved ? ` · saved: ${saved}%` : ""}{speed < 100 ? ` · trades open and close about ${(100 / speed).toFixed(1)}× slower` : ""}
      </p>

      <div className="rounded-lg border border-border bg-background">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-[13px] text-muted-foreground">Preview</span>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-secondary px-3 text-[13px] font-medium text-primary"
          >
            {playing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? "Stop preview" : "Preview"}
          </button>
        </div>
        <div data-testid="speed-preview">
          {SAMPLE.map((row) => {
            const swing = 0.3 + 0.7 * (playing || step > 0 ? markSwing(row.id, step) : 0.6);
            const profit = Math.round(row.at * scale * swing * 100) / 100 * (row.win ? 1 : -1);
            return (
              <div key={row.id} className="flex items-center justify-between px-3 py-1.5">
                <span className="text-[14px] font-bold">
                  {admin.symbol}, <span className={row.side === "buy" ? "text-up" : "text-down"}>{row.side} {admin.lot.toFixed(2)}</span>
                </span>
                <span className={`font-num text-[15px] font-bold ${profit < 0 ? "text-down" : "text-up"}`}>{fmtMoney(profit)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        className="flex h-11 w-full items-center justify-center rounded-xl bg-primary font-medium text-primary-foreground disabled:opacity-60"
      >
        {saving ? "Saving…" : "Save speed & execution settings"}
      </button>
    </div>
  );
}
