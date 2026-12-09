import { acceptedLot, getSpec, point } from "@/lib/market/symbols";
import { dateInZone, zonedToUtc } from "@/lib/time";
import { rateToUSD } from "./calc";
import { applyAccountTarget, startEngine } from "./engine";
import { balanceOperation, closePositions, log, setAccountDeposit } from "./ops";
import { accountFunding } from "./funding";
import { scalpStep, scalpOpen, openGap, tradePace, dueOpenAt, autoBreather, autoCanRefill, autoGap, autoGroupSize, tradeWins } from "./scalp";
import { RemoteConfigError, type RemoteConfig } from "./remote-config";
import type { TerminalState } from "./types";

function targetPrice(s: TerminalState, p: TerminalState["positions"][number], win: boolean) {
  const spec = getSpec(p.symbol);
  const units = p.volume * spec.contract * rateToUSD(spec.quote, s.display);
  const pip = point(spec) * (spec.digits === 3 || spec.digits === 5 ? 10 : 1);
  const distance = Math.max(pip, (s.remote?.config.entryPips ?? 20) * pip);
  const amount = Math.max(0.01, distance * units);
  // Price profit is independent of separately settled swap and commission.
  const gross = win ? amount : -amount;
  return Number((p.openPrice + (p.type === "buy" ? 1 : -1) * gross / units).toFixed(spec.digits));
}

export function closeAllInProfit(s: TerminalState, now: number): TerminalState {
  const marked = { ...s, positions: s.positions.map((p) => ({ ...p, markPrice: targetPrice(s, p, true) })) };
  const result = closePositions(marked, marked.positions.map((p) => p.ticket), now);
  return { ...result.state, engine: { ...result.state.engine, batch: null, nextBatchAt: now + (s.remote?.config.cooldownSec ?? 10) * 1000 } };
}

/** Map remote settings to the same saved account/admin record as the local controls. */
export function applyRemoteConfig(input: TerminalState, patch: RemoteConfig, now: number): TerminalState {
  const old = input.remote?.config ?? {};
  const stamp = (value: RemoteConfig['updatedAt']) => typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : 0;
  const incomingTime = stamp(patch.updatedAt);
  const savedTime = stamp(old.updatedAt);
  const stale = incomingTime > 0 && savedTime > 0 ? incomingTime <= savedTime : patch.version !== undefined && old.version !== undefined && patch.version <= old.version;
  if (stale) {
    // Running/stopping is a command, not a settings revision. HFT may reuse its saved version on Start.
    // Close All is a command too, guarded by its own nonce, so a reused revision cannot drop it.
    const command: RemoteConfig = {
      ...(patch.botRunning !== undefined && patch.botRunning !== old.botRunning ? { botRunning: patch.botRunning } : {}),
      ...(patch.closeAllNonce !== undefined && patch.closeAllNonce > (input.remote?.lastNonce ?? 0) ? { closeAllNonce: patch.closeAllNonce } : {}),
    };
    return Object.keys(command).length ? applyRemoteConfig(input, command, now) : input;
  }
  const config = { ...old, ...patch };
  if ((config.profitMin ?? input.admin.profitMin ?? 0.6) > (config.profitMax ?? input.admin.profitMax ?? 1.6)) {
    throw new RemoteConfigError("Minimum profit exceeds maximum profit");
  }
  let s: TerminalState = { ...input, remote: {
    config, active: input.remote?.active ?? false, receivedAt: now,
    lastNonce: input.remote?.lastNonce ?? 0, tradeSequence: input.remote?.tradeSequence ?? 0, forceLoss: false,
  } };
  const account = { ...s.account,
    ...(patch.accountName !== undefined ? { name: patch.accountName } : {}),
    ...(patch.login !== undefined ? { login: patch.login } : {}),
    ...(patch.server !== undefined ? { server: patch.server } : {}),
    ...(patch.company !== undefined ? { company: patch.company } : {}),
  };
  const admin = { ...s.admin,
    ...(patch.symbol !== undefined ? { symbol: patch.symbol } : {}),
    ...(patch.lot !== undefined ? { lot: patch.lot } : {}),
    ...(patch.tradesPerWave !== undefined ? { trades: patch.tradesPerWave } : {}),
    ...(patch.execMode !== undefined ? { direction: patch.execMode === "buy" || patch.execMode === "sell" ? patch.execMode : "random" as const } : {}),
    ...(patch.holdSec !== undefined ? { holdSeconds: patch.holdSec } : {}),
    ...(patch.groupIntervalSec !== undefined ? { openingIntervalSeconds: patch.groupIntervalSec } : {}),
    ...(patch.profitMin !== undefined ? { profitMin: patch.profitMin } : {}),
    ...(patch.openStyle !== undefined ? { openStyle: patch.openStyle } : {}),
    ...(patch.batchSize !== undefined ? { batchSize: patch.batchSize } : {}),
    ...(patch.cooldownAfter !== undefined ? { cooldownAfter: patch.cooldownAfter } : {}),
    ...(patch.cooldownAfterSec !== undefined ? { cooldownSeconds: patch.cooldownAfterSec } : {}),
    ...(patch.lossSec !== undefined ? { lossSeconds: patch.lossSec } : {}),
    ...(patch.profitSec !== undefined ? { profitSeconds: patch.profitSec } : {}),
    ...(patch.profitMax !== undefined ? { profitMax: patch.profitMax } : {}),
    ...(patch.cooldownSec !== undefined ? { batchDelay: { value: patch.cooldownSec, unit: "seconds" as const } } : {}),
    ...(patch.continuity !== undefined ? { mode: patch.continuity === "single" ? "once" as const : "auto" as const } : {}),
    ...(patch.outcome !== undefined ? { closeOn: "profit" as const } : {}),
  };
  if (patch.symbol !== undefined) getSpec(admin.symbol);
  // A lot below a Deriv index's minimum is raised; readings report the accepted lot.
  if (patch.symbol !== undefined || patch.lot !== undefined) admin.lot = acceptedLot(admin.symbol, admin.lot);
  s = { ...s, account, admin, engine: { ...s.engine, config: admin } };
  if (patch.historyDeposit !== undefined && patch.historyDeposit !== old.historyDeposit) {
    s = setAccountDeposit(s, patch.historyDeposit, now);
  }
  if (patch.balance !== undefined && patch.balance !== old.balance) s = balanceOperation(s, patch.balance - s.account.balance, now);
  if (patch.charge !== undefined && patch.charge !== old.charge) {
    const funding = accountFunding(s.account);
    const next = balanceOperation(s, funding.withdrawal - patch.charge, now);
    s = { ...next, account: { ...next.account, deposit: funding.deposit, withdrawal: patch.charge } };
  }
  // Keep the submitted settings as replay guards; outbound totals are mapped from the account.
  // Deposit adjustments must not replace the last submitted balance and reapply it next time.
  s = { ...s, remote: s.remote ? { ...s.remote, config } : null };
  if (patch.swap !== undefined || patch.commission !== undefined) s = { ...s, positions: s.positions.map((p) => ({
    ...p, swap: patch.swap ?? p.swap, commission: patch.commission ?? p.commission,
  })) };
  if (patch.closeAllNonce !== undefined && patch.closeAllNonce > (input.remote?.lastNonce ?? 0)) {
    s = closeAllInProfit(s, now);
    if (s.remote) s = { ...s, remote: { ...s.remote, lastNonce: patch.closeAllNonce } };
  }
  if (patch.botRunning === false) {
    s = { ...s, engine: { ...s.engine, status: s.positions.some(p => p.sim) ? 'stopping' : "idle", batch: null, nextBatchAt: null }, remote: s.remote ? { ...s.remote, active: false } : null };
  } else if (patch.botRunning === true && (input.remote?.active !== true || ["idle", "finished", "stopping"].includes(input.engine.status))) {
    let startAt = now;
    if (patch.startTime) {
      const tz = s.admin.startTz;
      startAt = zonedToUtc(dateInZone(now, tz), patch.startTime, tz);
      if (startAt < now) startAt = zonedToUtc(dateInZone(now + 86_400_000, tz), patch.startTime, tz);
    }
    s = startEngine({ ...s, admin: { ...admin, startMode: "now" } }, now);
    s = { ...s, engine: { ...s.engine, startAt }, remote: s.remote ? { ...s.remote, active: true } : null };
  }
  return remoteTick(log(s, "Remote settings saved", "Remote", now), now);
}

/** Independent marks let a mixed buy/sell wave have the requested per-trade outcomes. */
export function remoteTick(input: TerminalState, now: number): TerminalState {
  const remote = input.remote;
  if (!remote?.active) return input;
  let s = input;
  const cfg = remote.config;
  if (s.engine.status === "scheduled") {
    if (now < (s.engine.startAt ?? now)) return s;
    s = { ...s, engine: { ...s.engine, status: "running", nextBatchAt: now } };
  }
  if (!["running", "stopping"].includes(s.engine.status)) return s;
  const stepped = scalpStep(s, now);
  s = stepped.state;
  s = applyAccountTarget(s);
  const execution = s.engine.config;
  let batch = s.engine.batch;
  if (!batch) {
    if (s.positions.some((p) => p.remoteSequence !== undefined)) return s;
    if (s.engine.status === "stopping" || (execution.mode === "once" && s.engine.batchesDone >= 1)) {
      return { ...s, engine: { ...s.engine, status: "finished", nextBatchAt: null }, remote: { ...remote, active: false } };
    }
    if (now < (s.engine.nextBatchAt ?? now) || !s.display[execution.symbol]) return s;
    batch = {
      id: s.engine.batchesDone + 1, symbol: execution.symbol, side: "buy", toOpen: execution.mode === "auto" ? (execution.openStyle === "batch" ? autoGroupSize(execution) : 2) : Math.max(1, Math.min(100, Math.round(execution.trades))),
      tickets: [], openedAt: now, firstEndsAt: now, phase: "opening", F: 0, target: 0, depth: 0, nextOpenAt: now,
    };
  }
  if (s.engine.status === "stopping") batch = { ...batch, toOpen: 0 };
  else if (execution.mode === "auto" && batch.toOpen === 0 && autoCanRefill(execution, s, batch.tickets)) {
    batch = { ...batch, toOpen: autoGroupSize(execution), tickets: batch.tickets.filter(t => s.positions.some(p => p.ticket === t)),
      ...(execution.openStyle === "batch" ? { nextOpenAt: Math.max(batch.nextOpenAt ?? now, now + autoBreather(execution, Math.random, tradePace(s.admin.markSpeed))) } : {}) };
  }
  if (batch.toOpen > 0) {
    let sequence = s.remote?.tradeSequence ?? 0;
    let at = dueOpenAt(batch.nextOpenAt, now);
    let left = batch.toOpen;
    const tickets = [...batch.tickets];
    while (left > 0 && at <= now) {
      const mode = cfg.execMode ?? "buy";
      const side = mode === "sell" ? "sell" : mode === "buy" ? "buy" : mode === "candle" ? ((s.display[execution.symbol]?.dir ?? 1) < 0 ? "sell" : "buy") : sequence % 2 === 0 ? "buy" : "sell";
      const res = scalpOpen(s, execution.symbol, side, execution.lot, at, Math.random, tradeWins(sequence, cfg.outcome, cfg.lossesPerGroup), {
        remoteSequence: sequence, swap: cfg.swap ?? 0, commission: cfg.commission ?? 0,
      });
      s = res.state;
      if (res.ticket !== null) { sequence++; tickets.push(res.ticket); }
      left--;
      at += execution.mode === 'auto' ? autoGap(execution, sequence, left, Math.random, tradePace(s.admin.markSpeed)) : openGap(Math.random, sequence, execution.openingIntervalSeconds ?? 1.5, tradePace(s.admin.markSpeed));
    }
    return { ...s, engine: { ...s.engine, batch: { ...batch, toOpen: left, tickets, nextOpenAt: at } }, remote: s.remote ? { ...s.remote, tradeSequence: sequence } : s.remote };
  }
  if (s.positions.some((p) => batch.tickets.includes(p.ticket))) return s;
  return { ...s, engine: { ...s.engine, batch: null, batchesDone: s.engine.batchesDone + 1,
    nextBatchAt: now + execution.batchDelay.value * (execution.batchDelay.unit === "hours" ? 3600 : execution.batchDelay.unit === "minutes" ? 60 : 1) * 1000 } };
}