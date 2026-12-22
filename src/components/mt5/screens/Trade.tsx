import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { getSpec, isListed } from "@/lib/market/symbols";
import { closePrice, fmtMoney, fmtPrice, positionProfit, shownTradePrice, summarize } from "@/lib/trading/calc";
import { dispatch, getState, setState, useTerminal } from "@/lib/trading/store";
import type { Position } from "@/lib/trading/types";
import { fmtDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { BottomSheet, IconBtn, Page, PopupMenu, Row, Scroll, TopBar } from "../Shell";
import { LinkedNotice, ModifySheet } from "../FbsLink";
import { useAppInterface, useSameTradePrice } from "@/lib/interface";
import {
  AccountCardIcon,
  IosAccountCardIcon,
  IosTradeWatermark,
  NewOrderIcon,
  PriceArrow,
  TradeSortIcon,
} from "../icons";
import { IosBalanceDialog } from "../IosBalanceDialog";
import { AndroidBalanceSheet } from "../AndroidBalanceSheet";

type SortKey = "open" | "symbol" | "profit";

export function TradeSummary() {
  const s = useTerminal();
  const sum = summarize(s.account.balance, s.positions, s.display, s.account.leverage);
  const running = s.positions.length > 0;
  return (
    <div className="trade-summary border-b border-border px-4 py-3">
      <Row label="Balance:" value={fmtMoney(sum.balance)} />
      <Row label="Equity:" value={fmtMoney(sum.equity)} />
      {running && <Row label="Margin:" value={fmtMoney(sum.margin)} />}
      <Row
        label={
          <>
            <span className="ios-free-margin-label">Free Margin:</span>
            <span className="android-free-margin-label">Free margin:</span>
          </>
        }
        value={fmtMoney(sum.freeMargin)}
      />
      {running && (
        <Row
          label="Margin Level (%):"
          value={sum.marginLevel === null ? "—" : fmtMoney(sum.marginLevel)}
        />
      )}
    </div>
  );
}

function PositionRow({ p, onLong }: { p: Position; onLong: (p: Position) => void }) {
  const s = useTerminal();
  const sameTradePrice = useSameTradePrice();
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longFired = useRef(false);
  const q = s.display[p.symbol];
  const spec = getSpec(p.symbol);
  const cur = p.markPrice ?? (q ? closePrice(p.type, q) : p.openPrice);
  // One price per pair and direction that moves with the trades' profit; P/L stays per trade.
  const shown = shownTradePrice(p, s.positions, q, sameTradePrice) ?? cur;
  const profit = q || p.brokerProfit !== undefined ? positionProfit(p, cur, s.display) + p.swap + p.commission : 0;
  const start = () => {
    longFired.current = false;
    timer.current = setTimeout(() => {
      longFired.current = true;
      onLong(p);
    }, 500);
  };
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  return (
    <div
      className="position-row select-none border-b border-border px-4 py-2 press"
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => {
        e.preventDefault();
        onLong(p);
      }}
      onClick={() => {
        if (!longFired.current) setOpen((o) => !o);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="position-title font-condensed text-[18px] leading-tight">
            <span className="font-semibold text-foreground">
              {p.symbol}
              <span className="position-comma">,</span>
            </span>{" "}
            <span className={p.type === "buy" ? "text-up" : "text-down"}>
              {p.type} {p.volume.toFixed(2)}
            </span>
          </div>
          <div className="position-prices font-num text-[18px] leading-tight text-muted-foreground">
            {fmtPrice(p.openPrice, spec.digits)}<PriceArrow />{fmtPrice(shown, spec.digits)}
          </div>
        </div>
        <div
          className={cn(
            "position-profit font-num shrink-0 text-[21px] font-semibold",
            profit < 0 ? "text-down" : "text-up",
          )}
        >
          {fmtMoney(profit)}
        </div>
      </div>
      {open && (
        <div className="font-num mt-1 grid grid-cols-2 gap-x-6 text-[14px] text-muted-foreground">
          <div className="col-span-2 text-right">{fmtDateTime(p.openTime)}</div>
          <div className="flex justify-between">
            <span>S / L:</span>
            <span>{p.sl ? p.sl.toFixed(spec.digits) : "-"}</span>
          </div>
          <div className="flex justify-between">
            <span>Swap:</span>
            <span>{p.swap.toFixed(2)}</span>
          </div>
          <div className="flex justify-between">
            <span>T / P:</span>
            <span>{p.tp ? p.tp.toFixed(spec.digits) : "-"}</span>
          </div>
          <div className="flex justify-between">
            <span>ID:</span>
            <span>{p.ticket}</span>
          </div>
          {p.origin && <div className="col-span-2 flex justify-between">
            <span>Opened by:</span>
            <span>{p.origin}</span>
          </div>}
        </div>
      )}
    </div>
  );
}

export function PositionsList({
  emptyText = "",
  sort = "open" as SortKey,
}: {
  emptyText?: string;
  sort?: SortKey;
}) {
  const s = useTerminal();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const [target, setTarget] = useState<Position | null>(null);
  const [closing, setClosing] = useState<Position | null>(null);
  const [modifying, setModifying] = useState<Position | null>(null);

  const list = [...s.positions].sort((a, b) => {
    if (sort === "symbol") return a.symbol.localeCompare(b.symbol);
    if (sort === "profit") {
      const aq = s.display[a.symbol];
      const bq = s.display[b.symbol];
      const pa = aq
        ? positionProfit(a, closePrice(a.type, aq), s.display) + a.swap + a.commission
        : 0;
      const pb = bq
        ? positionProfit(b, closePrice(b.type, bq), s.display) + b.swap + b.commission
        : 0;
      return pb - pa;
    }
    return a.openTime - b.openTime;
  });

  const closeWhere = (fn: (p: Position, profit: number) => boolean) => {
    const st = getState();
    const tickets = st.positions
      .filter((p) => {
        const q = st.display[p.symbol];
        return q || p.brokerProfit !== undefined
          ? fn(p, positionProfit(p, q ? closePrice(p.type, q) : p.openPrice, st.display) + p.swap + p.commission)
          : false;
      })
      .map((p) => p.ticket);
    if (!tickets.length) return;
    void dispatch({ t: "close", tickets }).then((res) => {
      if (res && !res.error)
        toast.success(
          `${res.count ?? tickets.length} position(s) closed, ${(res.profit ?? 0).toFixed(2)} USD`,
        );
      else toast.error(res?.error ?? "Could not close, check your connection");
    });
  };

  return (
    <>
      <div
        className={cn(
          "positions-heading flex h-11 items-center justify-between border-y border-border bg-section px-4",
          !list.length && "positions-empty-heading",
        )}
      >
        <span className="font-condensed text-[18px] text-muted-foreground">Positions</span>
        {s.positions.length > 0 && (
          <button
            aria-label="Positions menu"
            onClick={() => setMenu(true)}
            className="grid h-9 w-9 place-items-center rounded-full press"
          >
            <MoreHorizontal className="h-6 w-6 text-icon" />
          </button>
        )}
      </div>
      {list.length === 0 && emptyText && (
        <div className="py-10 text-center text-[16px] text-muted-foreground">{emptyText}</div>
      )}
      {list.map((p) => (
        <PositionRow key={p.ticket} p={p} onLong={setTarget} />
      ))}
      {menu && (
        <PopupMenu
          onClose={() => setMenu(false)}
          items={[
            { label: "Close all positions", onClick: () => closeWhere(() => true) },
            { label: "Close profitable positions", onClick: () => closeWhere((_, pr) => pr > 0) },
            { label: "Close losing positions", onClick: () => closeWhere((_, pr) => pr < 0) },
          ]}
        />
      )}
      {target && (
        <PopupMenu
          title={`#${target.ticket} ${target.type} ${target.volume.toFixed(2)} ${target.symbol}`}
          onClose={() => setTarget(null)}
          items={[
            { label: "Close position", onClick: () => setClosing(target) },
            ...(target.brokerTicket ? [{ label: "Modify position", onClick: () => setModifying(target) }] : []),
            // A broker-only instrument has no chart or order ticket in this app.
            ...(isListed(target.symbol) ? [
              {
                label: "New order",
                onClick: () => navigate({ to: "/order", search: { symbol: target.symbol } }),
              },
              {
                label: "Chart",
                onClick: () => {
                  setState((st) => ({ ...st, chart: { ...st.chart, symbol: target.symbol } }));
                  navigate({ to: "/charts" });
                },
              },
            ] : []),
          ]}
        />
      )}
      {closing && <CloseSheet p={closing} onClose={() => setClosing(null)} />}
      {modifying && <ModifySheet p={modifying} onClose={() => setModifying(null)} />}
    </>
  );
}

function CloseSheet({ p, onClose }: { p: Position; onClose: () => void }) {
  const s = useTerminal();
  const sameTradePrice = useSameTradePrice();
  const live = s.positions.find((x) => x.ticket === p.ticket);
  const q = s.display[p.symbol];
  const spec = getSpec(p.symbol);
  if (!live || (!q && live.brokerProfit === undefined)) {
    return (
      <BottomSheet title="Position closed" onClose={onClose}>
        <div className="px-5 py-4 text-muted-foreground">This position is no longer open.</div>
      </BottomSheet>
    );
  }
  const cur = live.markPrice ?? (q ? closePrice(live.type, q) : live.openPrice);
  const profit = positionProfit(live, cur, s.display) + live.swap + live.commission;
  return (
    <BottomSheet
      title={`#${p.ticket} ${p.type} ${p.volume.toFixed(2)} ${p.symbol}`}
      onClose={onClose}
    >
      <div className="px-5 py-2">
        <Row label="Open price" value={fmtPrice(p.openPrice, spec.digits)} />
        <Row label="Current price" value={fmtPrice(shownTradePrice(live, s.positions, q, sameTradePrice) ?? cur, spec.digits)} />
        <Row
          label="Profit"
          value={fmtMoney(profit)}
          valueClass={profit < 0 ? "text-down" : "text-up"}
        />
        <button
          onClick={() => {
            void dispatch({ t: "close", tickets: [p.ticket] }).then((res) => {
              if (res && !res.error) toast.success(`Position closed, ${(res.profit ?? 0).toFixed(2)} USD`);
              else toast.error(res?.error ?? "Could not close, check your connection");
            });
            onClose();
          }}
          className={cn(
            "mt-4 h-12 w-full rounded-xl text-[16px] font-medium text-primary-foreground",
            profit < 0 ? "bg-down" : "bg-primary",
          )}
        >
          Close with {profit < 0 ? "loss" : "profit"} {fmtMoney(profit)}
        </button>
      </div>
    </BottomSheet>
  );
}

export function TradeScreen() {
  const s = useTerminal();
  const ios = useAppInterface() === "ios";
  const navigate = useNavigate();
  const [sort, setSort] = useState<SortKey>("open");
  const [sortMenu, setSortMenu] = useState(false);
  const [balanceMenu, setBalanceMenu] = useState(false);
  const sum = summarize(s.account.balance, s.positions, s.display, s.account.leverage);
  const has = s.positions.length > 0;
  return (
    <Page>
      {ios ? (
        <header className="ios-trade-toolbar grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-4 py-3">
          <IconBtn label="Account funds" onClick={() => setBalanceMenu(true)}>
            <IosAccountCardIcon className="h-7 w-7" />
          </IconBtn>
          <div
            className={cn(
              "min-w-0 text-center font-condensed text-[24px] font-bold",
              has && (sum.profit < 0 ? "text-down" : "text-up"),
            )}
          >
            {has ? `${fmtMoney(sum.profit)} USD` : "USD"}
          </div>
          <IconBtn
            label="New order"
            onClick={() => navigate({ to: "/order", search: { symbol: s.chart.symbol } })}
          >
            <Plus className="h-7 w-7" strokeWidth={1.6} />
          </IconBtn>
        </header>
      ) : (
        <TopBar
          className="android-trade-toolbar"
          title={
            has ? (
              <span className={cn("font-num", sum.profit < 0 ? "text-down" : "text-up")}>
                {fmtMoney(sum.profit)} USD
              </span>
            ) : (
              "Trade"
            )
          }
          actions={
            <>
              <IconBtn label="Account funds" onClick={() => setBalanceMenu(true)}>
                <AccountCardIcon className="h-7 w-7" />
              </IconBtn>
              <IconBtn label="Sort" onClick={() => setSortMenu(true)}>
                <TradeSortIcon className="h-7 w-7" />
              </IconBtn>
              <IconBtn
                label="New order"
                onClick={() => navigate({ to: "/order", search: { symbol: s.chart.symbol } })}
              >
                <NewOrderIcon className="h-7 w-7" />
              </IconBtn>
            </>
          }
        />
      )}
      <LinkedNotice showAccount />
      <Scroll className={ios ? "ios-trade-scroll relative" : "android-trade-scroll"}>
        <TradeSummary />
        <PositionsList sort={sort} />
        {ios && !has && (
          <div
            aria-hidden="true"
            className="ios-trade-watermark pointer-events-none absolute inset-x-0 top-[45%] flex justify-center"
          >
            <IosTradeWatermark />
          </div>
        )}
      </Scroll>
      {ios && <IosBalanceDialog open={balanceMenu} onOpenChange={setBalanceMenu} />}
      {!ios && balanceMenu && <AndroidBalanceSheet onClose={() => setBalanceMenu(false)} />}
      {sortMenu && (
        <PopupMenu
          title="Sort by"
          onClose={() => setSortMenu(false)}
          items={[
            { label: `${sort === "open" ? "✓ " : ""}Open time`, onClick: () => setSort("open") },
            { label: `${sort === "symbol" ? "✓ " : ""}Symbol`, onClick: () => setSort("symbol") },
            { label: `${sort === "profit" ? "✓ " : ""}Profit`, onClick: () => setSort("profit") },
          ]}
        />
      )}
    </Page>
  );
}
