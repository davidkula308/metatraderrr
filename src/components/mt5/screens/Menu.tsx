import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bell, ChevronRight, CircleAlert, ContactRound, EllipsisVertical, QrCode, Download, ExternalLink, Loader2, MessageCircle, Plus, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { getCalendar, getNews } from "@/lib/market/market.functions";
import { fmtMoney } from "@/lib/trading/calc";
import { downloadApk, applyUpdate, fetchLatestUpdate, isAndroidApp } from "@/lib/app-update";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { setState, switchAccount, unlockAdmin, useLinkHealth, useTerminal } from "@/lib/trading/store";
import type { UiSettings } from "@/lib/trading/types";
import { fmtDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { MAILS, markRead, useMailRead } from "../mail";
import { Mt5Logo } from "../icons";
import { BottomSheet, EmptyState, IconBtn, Page, PopupMenu, Scroll, TopBar } from "../Shell";
import { setDeviceTheme, useAppInterface, useDarkTheme } from "@/lib/interface";
import { CurrentDeviceLicense } from "../CurrentDeviceLicense";
import { IosSettings } from "./IosSettings";
import { FbsLinkSheet, RELINK_TEXT, useUnlinkFbs } from "../FbsLink";

export function MessagesScreen() {
  return (
    <Page>
      <TopBar
        title="Messages"
        actions={
          <>
            <span className="rounded bg-icon px-1 font-condensed text-[12px] font-bold text-background">MQID</span>
            <IconBtn label="Search" onClick={() => toast("No messages to search")}>
              <Search className="h-6 w-6" strokeWidth={1.8} />
            </IconBtn>
          </>
        }
      />
      <Scroll>
        <EmptyState icon={<MessageCircle className="h-32 w-32 fill-muted text-muted" />} text="No messages" />
      </Scroll>
      <div className="flex shrink-0 gap-4 px-3 pb-3">
        <Link
          to="/mql5"
          search={{ mode: "register" }}
          className="grid h-14 flex-1 place-items-center rounded-full bg-primary text-[17px] font-semibold text-primary-foreground"
        >
          REGISTER
        </Link>
        <Link
          to="/mql5"
          search={{ mode: "signin" }}
          className="grid h-14 w-36 place-items-center rounded-full bg-secondary text-[17px] font-semibold text-primary shadow"
        >
          SIGN IN
        </Link>
      </div>
    </Page>
  );
}

export function Mql5Screen({ mode }: { mode: "register" | "signin" }) {
  const [login, setLogin] = useState("");
  const [pwd, setPwd] = useState("");
  return (
    <Page nav={false}>
      <TopBar back title={mode === "register" ? "Register" : "Sign in"} />
      <Scroll className="px-5 py-4">
        <div className="mb-6 text-[15px] text-muted-foreground">
          {mode === "register"
            ? "Create an MQL5.community account to chat with traders and receive messages."
            : "Sign in with your MQL5.community account."}
        </div>
        <label className="mb-4 block text-[14px] text-muted-foreground">
          {mode === "register" ? "Email" : "Login"}
          <input value={login} onChange={(e) => setLogin(e.target.value)} className="mt-1 block h-12 w-full border-b border-input bg-transparent text-[17px] text-foreground outline-none focus:border-primary" />
        </label>
        <label className="mb-8 block text-[14px] text-muted-foreground">
          Password
          <input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} className="mt-1 block h-12 w-full border-b border-input bg-transparent text-[17px] text-foreground outline-none focus:border-primary" />
        </label>
        <button
          onClick={() => toast.error("MQL5.community messaging isn't available in this app")}
          className="h-12 w-full rounded-full bg-primary font-semibold text-primary-foreground"
        >
          {mode === "register" ? "REGISTER" : "SIGN IN"}
        </button>
      </Scroll>
    </Page>
  );
}

function ago(ms: number) {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return fmtDateTime(ms).slice(0, 10);
}

export function NewsScreen() {
  const fetchNews = useServerFn(getNews);
  const q = useQuery({ queryKey: ["news"], queryFn: () => fetchNews(), refetchInterval: 300_000 });
  return (
    <Page nav={false}>
      <TopBar back title="News" />
      <Scroll>
        {q.isLoading && <div className="p-8 text-center text-muted-foreground">Loading news…</div>}
        {q.data?.news.length === 0 && <div className="p-8 text-center text-muted-foreground">No news right now</div>}
        {q.data?.news.map((n) => (
          <a key={n.id} href={n.link} target="_blank" rel="noreferrer" className="block border-b border-border px-4 py-3 press">
            <div className="text-[16px] font-medium leading-snug text-foreground">{n.title}</div>
            <div className="mt-1 flex justify-between text-[13px] text-muted-foreground">
              <span>{n.publisher}</span>
              <span>{ago(n.time)}</span>
            </div>
          </a>
        ))}
      </Scroll>
    </Page>
  );
}

export function MailboxScreen() {
  const read = useMailRead();
  const [open, setOpen] = useState<number | null>(null);
  const mail = MAILS.find((m) => m.id === open);
  return (
    <Page nav={false}>
      <TopBar back title="Mailbox" />
      <Scroll>
        {MAILS.map((m) => {
          const unread = !read.includes(m.id);
          return (
            <button
              key={m.id}
              onClick={() => {
                setOpen(m.id);
                markRead(m.id);
              }}
              className="flex w-full gap-3 border-b border-border px-4 py-3 text-left press"
            >
              <span className={cn("mt-2 h-2.5 w-2.5 shrink-0 rounded-full", unread ? "bg-primary" : "bg-transparent")} />
              <div className="min-w-0 flex-1">
                <div className="flex justify-between text-[14px] text-muted-foreground">
                  <span>{m.from}</span>
                  <span>{m.date}</span>
                </div>
                <div className={cn("truncate text-[16px] text-foreground", unread && "font-semibold")}>{m.subject}</div>
              </div>
            </button>
          );
        })}
      </Scroll>
      {mail && (
        <BottomSheet title={mail.subject} onClose={() => setOpen(null)}>
          <div className="px-5 pb-2 text-[13px] text-muted-foreground">{mail.from}</div>
          <div className="px-5 text-[15px] leading-relaxed text-foreground">{mail.body}</div>
        </BottomSheet>
      )}
    </Page>
  );
}

export function JournalScreen() {
  const s = useTerminal();
  return (
    <Page nav={false}>
      <TopBar back title="Journal" />
      <Scroll>
        {s.journal.length === 0 && <div className="p-8 text-center text-muted-foreground">Journal is empty</div>}
        {s.journal.map((j, i) => (
          <div key={i} className="border-b border-border px-4 py-2">
            <div className="font-num flex gap-3 text-[13px] text-muted-foreground">
              <span>{fmtDateTime(j.time).slice(11)}</span>
              <span>{j.source}</span>
            </div>
            <div className="font-num text-[15px] text-foreground">{j.message}</div>
          </div>
        ))}
      </Scroll>
    </Page>
  );
}

function SettingRow({ title, sub, right, onClick }: { title: string; sub?: string; right?: ReactNode; onClick?: () => void }) {
  const content = <>
      <div className="min-w-0 flex-1">
        <div className="text-[16px] text-foreground">{title}</div>
        {sub && <div className="text-[13px] text-muted-foreground">{sub}</div>}
      </div>
      {right}
    </>;
  const rowClass = "flex min-h-[62px] items-center gap-3 border-b border-border px-4 py-2";
  return onClick ? <Button variant="ghost" onClick={onClick} className={cn(rowClass, "h-auto w-full justify-start rounded-none text-left whitespace-normal")}>{content}</Button> : <div className={rowClass}>{content}</div>;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="bg-section px-4 pb-1 pt-4 text-[13px] font-medium uppercase tracking-wide text-primary">{children}</div>;
}

export function SettingsScreen() {
  const s = useTerminal();
  const ios = useAppInterface() === "ios";
  const navigate = useNavigate();
  const [pin, setPin] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [checking, setChecking] = useState(false);
  const hydrated = useHydrated();
  const inApp = hydrated && isAndroidApp();
  const installWebApp = async () => {
    const p = (window as unknown as { __installPrompt?: { prompt: () => Promise<void> } }).__installPrompt;
    if (p) { await p.prompt(); return; }
    toast("Open your browser menu and tap “Add to Home screen” / “Install app”");
  };
  const checkUpdates = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const result = await fetchLatestUpdate();
      if (result.kind === "offline") toast.error("Unable to fetch updates. Check your connection and try again.");
      else if (result.kind === "newApk") {
        downloadApk();
        toast("Downloading the updated APK — open the file to install it");
        await applyUpdate();
      } else toast("Fetching the latest app — reloading…");
    } catch { toast.error("Unable to fetch updates. Please try again."); }
    finally { setChecking(false); }
  };
  const toggle = (k: keyof UiSettings) => (v: boolean) => setState((st) => ({ ...st, settings: { ...st.settings, [k]: v } }));
  const sw = (k: keyof UiSettings) => <Switch checked={s.settings[k]} onCheckedChange={toggle(k)} />;
  const dark = useDarkTheme();
  const themeRow = <SettingRow title="Dark mode" sub={dark ? "On · tap to use light mode" : "Off · tap to use dark mode"} right={<Switch aria-label="Dark mode" checked={dark} onCheckedChange={(on) => setDeviceTheme(on ? "dark" : "light")} />} />;
  return (
    <Page nav={ios}>
      <TopBar back={!ios} title="Settings" />
      {ios ? <Scroll className="ios-settings-scroll"><IosSettings onAdmin={() => { setErr(false); setPin(""); }} onUpdates={() => void checkUpdates()} checking={checking} install={() => void installWebApp()} inApp={inApp}>
        <SettingRow title="Advanced mode" right={sw("advancedMode")} />
        <SettingRow title="One click trading" right={sw("oneClick")} />
        <SettingRow title="Order sounds" right={sw("orderSounds")} />
        <SettingRow title="Vibration" right={sw("vibration")} />
        <SettingRow title="Push notifications" right={sw("notifications")} />
        {themeRow}
        <CurrentDeviceLicense />
      </IosSettings></Scroll> : <Scroll>
        <SectionTitle>Account</SectionTitle>
        <SettingRow title={s.account.name} sub={`${s.account.login} - ${s.account.server}`} right={<ChevronRight className="h-5 w-5 text-muted-foreground" />} onClick={() => navigate({ to: "/accounts" })} />
        <SettingRow title="OTP" sub="One-time password generator" right={<ShieldCheck className="h-5 w-5 text-muted-foreground" />} onClick={() => toast("OTP is not set up for this demo account")} />
        <SectionTitle>Trade</SectionTitle>
        <SettingRow title="Advanced mode" sub="Show high/low prices and spread in Quotes" right={sw("advancedMode")} />
        <SettingRow title="One click trading" sub="Trade from the chart without confirmation" right={sw("oneClick")} />
        <SectionTitle>Notifications</SectionTitle>
        <SettingRow title="Order sounds" right={sw("orderSounds")} />
        <SettingRow title="Vibration" right={sw("vibration")} />
        <SettingRow title="Push notifications" right={sw("notifications")} />
        <SectionTitle>Interface</SectionTitle>
        {themeRow}
        <SettingRow title="Language" sub="English" />
        <SettingRow title="Chart" sub="Candles, grid, bid and ask lines" />
        <SectionTitle>License</SectionTitle>
        <CurrentDeviceLicense />
        <SectionTitle>Service</SectionTitle>
        <SettingRow
          title="Admin"
          sub="Trade simulation panel"
          right={<ChevronRight className="h-5 w-5 text-muted-foreground" />}
          onClick={() => {
            setErr(false);
            setPin("");
          }}
        />
        <SettingRow title="Fetch updates" sub={checking ? "Fetching updates…" : "Get the latest app"} right={checking ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <RefreshCw className="h-5 w-5 text-primary" />} onClick={() => void checkUpdates()} />
        <SettingRow title="Install APK" sub={inApp ? "Download the latest Android installation" : "Download and install the Android app"} right={<Download className="h-5 w-5 text-primary" />} onClick={downloadApk} />
        {!inApp && (
          <>
            <SettingRow
              title="Install App"
              sub="Add to your home screen"
              right={<Download className="h-5 w-5 text-primary" />}
              onClick={() => void installWebApp()}
            />
            <div className="px-4 pb-3 text-[12px] leading-snug text-muted-foreground">
              The APK download works only after the app is published. Your phone will ask permission to install apps from unknown sources.
            </div>
          </>
        )}
        <SettingRow title="About" sub="MetaTrader 5" onClick={() => navigate({ to: "/about" })} right={<ChevronRight className="h-5 w-5 text-muted-foreground" />} />
      </Scroll>}
      {pin !== null && (
        <div className="absolute inset-0 z-50 grid place-items-center px-8">
          <button aria-label="Close" className="absolute inset-0 bg-overlay animate-fade" onClick={() => setPin(null)} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (unlockAdmin(pin)) {
                setPin(null);
                navigate({ to: "/admin" });
              } else setErr(true);
            }}
            className="relative w-full max-w-[320px] rounded-2xl bg-popover p-5 shadow-2xl animate-pop"
          >
            <div className="font-condensed text-[19px]">Admin access</div>
            <div className="mt-1 text-[14px] text-muted-foreground">Enter the access code</div>
            <input
              autoFocus
              inputMode="numeric"
              type="password"
              value={pin}
              onChange={(e) => {
                setErr(false);
                setPin(e.target.value.replace(/\D/g, "").slice(0, 8));
              }}
              className={cn(
                "font-num mt-4 h-12 w-full border-b-2 bg-transparent text-center text-[24px] tracking-[0.5em] outline-none",
                err ? "border-down" : "border-primary",
              )}
            />
            {err && <div className="mt-2 text-[13px] text-down">Wrong code</div>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setPin(null)} className="h-10 px-4 font-medium text-primary">
                CANCEL
              </button>
              <button type="submit" className="h-10 rounded-full bg-primary px-5 font-medium text-primary-foreground">
                OK
              </button>
            </div>
          </form>
        </div>
      )}
    </Page>
  );
}

const IMPACT: Record<string, string> = { High: "bg-down", Medium: "bg-chart-4", Low: "bg-chart-5", Holiday: "bg-muted-foreground" };

export function CalendarScreen() {
  const fetchCal = useServerFn(getCalendar);
  const q = useQuery({ queryKey: ["calendar"], queryFn: () => fetchCal() });
  const events = q.data?.events ?? [];
  let lastDay = "";
  return (
    <Page nav={false}>
      <TopBar back title="Economic calendar" />
      <Scroll>
        {q.isLoading && <div className="p-8 text-center text-muted-foreground">Loading events…</div>}
        {events.map((e, i) => {
          const d = new Date(e.date);
          const day = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
          const header = day !== lastDay;
          lastDay = day;
          return (
            <div key={i}>
              {header && <div className="bg-section px-4 py-1.5 text-[13px] font-medium text-muted-foreground">{day}</div>}
              <div className="flex items-center gap-3 border-b border-border px-4 py-2">
                <span className="font-num w-12 shrink-0 text-[14px] text-muted-foreground">
                  {d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                </span>
                <span className={cn("h-3 w-3 shrink-0 rounded-sm", IMPACT[e.impact] ?? "bg-muted")} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] text-foreground">
                    <span className="font-semibold">{e.country}</span> {e.title}
                  </div>
                  <div className="font-num text-[12px] text-muted-foreground">
                    Forecast: {e.forecast || "-"} · Previous: {e.previous || "-"}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </Scroll>
    </Page>
  );
}

function InfoPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Page nav={false}>
      <TopBar back title={title} />
      <Scroll className="px-5 py-4 text-[15px] leading-relaxed text-foreground">{children}</Scroll>
    </Page>
  );
}

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-between rounded-xl border border-border px-4 py-3 text-primary press">
      {children}
      <ExternalLink className="h-4 w-4" />
    </a>
  );
}

export function CommunityScreen() {
  return (
    <InfoPage title="Traders Community">
      <p>Join the largest community of algorithmic traders: forums, articles, trading signals and freelance jobs.</p>
      <ExtLink href="https://www.mql5.com/en/forum">Forum</ExtLink>
      <ExtLink href="https://www.mql5.com/en/signals">Trading signals</ExtLink>
      <ExtLink href="https://www.mql5.com/en/articles">Articles</ExtLink>
    </InfoPage>
  );
}

export function AlgoScreen() {
  return (
    <InfoPage title="MQL5 Algo Trading">
      <p>Find trading robots and technical indicators for MetaTrader 5 in the MQL5 Market.</p>
      <ExtLink href="https://www.mql5.com/en/market/mt5">MQL5 Market</ExtLink>
      <ExtLink href="https://www.mql5.com/en/code/mt5">Code Base</ExtLink>
    </InfoPage>
  );
}

export function GuideScreen() {
  const topics = [
    ["Quotes", "Tap a symbol to open a new order, its chart, properties or market statistics. Use + to add symbols and the pencil to remove them."],
    ["Charts", "Pinch to zoom, drag to scroll. Change the timeframe from the top bar and trade with the SELL and BUY buttons."],
    ["Trade", "See balance, equity, margin and open positions. Tap a position for details, press and hold to close it."],
    ["History", "Review closed positions, orders and deals. Use the calendar to change the period."],
  ];
  return (
    <InfoPage title="User guide">
      {topics.map(([t, d]) => (
        <div key={t} className="mb-4">
          <div className="font-condensed text-[18px] font-semibold">{t}</div>
          <p className="text-muted-foreground">{d}</p>
        </div>
      ))}
    </InfoPage>
  );
}

export function AboutScreen() {
  return (
    <InfoPage title="About">
      <div className="flex flex-col items-center pt-8 text-center">
        <Mt5Logo size={88} />
        <div className="mt-4 font-condensed text-[24px]">MetaTrader 5</div>
        <div className="text-muted-foreground">Version 5.00 build 5370</div>
        <div className="mt-6 text-[13px] text-muted-foreground">Mobile trading terminal</div>
      </div>
    </InfoPage>
  );
}

/** Stable 8-digit reference shown under the login, derived from it so it never changes by itself. */
export function accountRef(login: string | number): string {
  let h = 2166136261;
  for (const c of String(login)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return String(10000000 + (h % 90000000));
}

/** The customer's own branding belongs to their simulated account; the FBSS card keeps the default mark. */
function AccountLogo({ broker, size, icon }: { broker: boolean; size: number; icon?: string | undefined }) {
  const config = useTerminal().remote?.config;
  if (broker && icon) return <img src={icon} alt="Account logo" className="h-full w-full object-cover" referrerPolicy="no-referrer" />;
  if (!broker && config?.logoImage) return <img src={config.logoImage} alt="Broker logo" className="h-full w-full object-cover" referrerPolicy="no-referrer" />;
  if (!broker && config?.logoText !== undefined) return <div className="remote-logo grid h-full w-full place-items-center px-1 text-xs font-semibold break-all">{config.logoText}</div>;
  return <Mt5Logo size={size} />;
}

/** The balance last seen on this phone for an account, so its card can show it while the other account is open. */
const balanceKey = (kind: string, login: string) => `mt5sim:cardBalance:${kind}:${login}`;
function rememberedBalance(kind: string, login: string): number | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const saved = window.localStorage.getItem(balanceKey(kind, login));
    const value = saved === null ? NaN : Number(saved);
    return Number.isFinite(value) ? value : undefined;
  } catch { return undefined; }
}

export function AccountsScreen() {
  const s = useTerminal();
  const navigate = useNavigate();
  const [details, setDetails] = useState(false);
  const [options, setOptions] = useState(false);
  const [linking, setLinking] = useState(false);
  const unlink = useUnlinkFbs();
  const linked = s.account.linkedBroker;
  const other = s.account.other;
  // The FBSS account stays linked whichever of the two accounts this phone is showing.
  const viewKind = linked ? "fbs" : "sim";
  useEffect(() => {
    try { window.localStorage.setItem(balanceKey(viewKind, s.account.login), String(s.account.balance)); } catch { /* storage unavailable */ }
  }, [viewKind, s.account.login, s.account.balance]);
  const otherBalance = other ? other.balance ?? rememberedBalance(other.kind, other.login) : undefined;
  const hasFbs = Boolean(linked) || other?.kind === "fbs";
  // FBSS refused this link (401 or 403): the card says so and the plus opens the link form again.
  const relink = useLinkHealth().fault === "relink";
  const [switching, setSwitching] = useState(false);
  const open = (view: "sim" | "fbs") => {
    if (switching) return;
    setSwitching(true);
    void switchAccount(view).finally(() => setSwitching(false));
  };
  return (
    <div className="accounts-screen flex min-h-0 flex-1 flex-col bg-background text-foreground">
    <Page>
      <TopBar
        title="Accounts"
        actions={
          <>
            <IconBtn label="Account details" onClick={() => setDetails(true)}>
              <ContactRound className="size-6" strokeWidth={1.8} />
            </IconBtn>
            <IconBtn label="Add account" onClick={() => (hasFbs && !relink ? toast("Your FBSS account is already linked. Tap its card to open it") : setLinking(true))}>
              <Plus className="size-6" strokeWidth={1.8} />
            </IconBtn>
            <IconBtn label="Account options" onClick={() => setOptions(true)}>
              <EllipsisVertical className="size-6" />
            </IconBtn>
          </>
        }
      />
      <Scroll className="border-t border-border bg-section px-3 py-3">
        {!s.account.manageHidden && <div className="account-summary rounded-xl bg-card px-3 pb-6 pt-5 text-center text-card-foreground">
          <div className="mx-auto grid h-[60px] w-[60px] place-items-center overflow-hidden rounded-full">
            <AccountLogo broker={Boolean(linked)} icon={linked?.icon} size={60} />
          </div>
          <div className="mt-5 break-words font-condensed text-[28px] font-bold">{s.account.name}</div>
          {s.account.company && <div className="mt-2 break-words font-condensed text-[22px] font-semibold text-primary">{s.account.company}</div>}
          <div className="mt-5 flex items-center justify-center gap-1.5 font-condensed text-[18px] font-semibold text-muted-foreground">
            <span className="min-w-0 break-words">{s.account.login} — {s.account.server}</span>
            <CircleAlert className="size-4 shrink-0" strokeWidth={1.6} aria-hidden />
          </div>
          <div className="mt-1 font-condensed text-[18px] font-medium text-muted-foreground">{accountRef(s.account.login)}, Hedge</div>
          {relink && <button type="button" role="alert" onClick={() => setLinking(true)} className="mt-3 font-condensed text-[18px] font-semibold text-destructive underline underline-offset-4">{RELINK_TEXT}</button>}
          <div className="mt-8 flex items-center justify-between gap-1">
            <Button variant="ghost" size="icon" aria-label="Account QR code" title="Account QR code" onClick={() => toast(`${s.account.login} — ${s.account.server}`)} className="shrink-0 text-muted-foreground">
              <QrCode className="size-5" strokeWidth={1.5} />
            </Button>
            <div className="min-w-0 break-words font-num text-[38px] font-bold leading-tight">
              {fmtMoney(s.account.balance)} <span className="text-[18px] font-semibold text-muted-foreground">USD</span>
            </div>
            <Button variant="ghost" size="icon" aria-label="Notifications" title="Notifications" onClick={() => toast("No new notifications")} className="shrink-0 text-muted-foreground">
              <Bell className="size-5" strokeWidth={1.5} />
            </Button>
          </div>
        </div>}
        {other && !other.manageHidden && (
          <button
            type="button"
            disabled={switching}
            onClick={() => open(other.kind)}
            className="account-summary mt-3 grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-xl bg-card px-4 py-3 text-left text-card-foreground press disabled:opacity-60"
          >
            <span className="account-square-logo grid h-12 w-12 shrink-0 place-items-center overflow-hidden"><AccountLogo broker={other.kind === "fbs"} icon={other.icon} size={48} /></span>
            <span className="min-w-0">
              <span className="block truncate font-condensed text-[19px] font-bold">{other.name}</span>
              <span className="block truncate font-condensed text-[15px] font-medium text-muted-foreground">{other.login} — {other.server}</span>
              <span className="block truncate font-condensed text-[15px] font-medium text-muted-foreground">{switching ? "Opening…" : otherBalance === undefined ? "Hedging" : `${fmtMoney(otherBalance)} USD, Hedging`}</span>
            </span>
            <QrCode className="size-5 shrink-0 self-end text-muted-foreground" strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </Scroll>
      {details && <BottomSheet title="Account details" onClose={() => setDetails(false)}>
        <dl className="space-y-3 px-5 py-4 text-[16px]">
          <div><dt className="text-muted-foreground">Name</dt><dd className="break-words font-semibold">{s.account.name}</dd></div>
          {s.account.company && <div><dt className="text-muted-foreground">Company</dt><dd className="break-words">{s.account.company}</dd></div>}
          <div><dt className="text-muted-foreground">Login</dt><dd>{s.account.login}</dd></div>
          <div><dt className="text-muted-foreground">Server</dt><dd className="break-words">{s.account.server}</dd></div>
          <div><dt className="text-muted-foreground">Leverage</dt><dd>1:{s.account.leverage}</dd></div>
        </dl>
      </BottomSheet>}
      {options && <PopupMenu title="Account options" onClose={() => setOptions(false)} items={[
        { label: "Account details", onClick: () => setDetails(true) },
        { label: "Settings", onClick: () => void navigate({ to: "/settings" }) },
        { label: "Journal", onClick: () => void navigate({ to: "/journal" }) },
        ...(hasFbs ? [{ label: "Unlink FBSS account", danger: true, onClick: () => { if (!unlink.isPending) unlink.mutate(); } }] : []),
      ]} />}
      {linking && <FbsLinkSheet onClose={() => setLinking(false)} />}
    </Page>
    </div>
  );
}
