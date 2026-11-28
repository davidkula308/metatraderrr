import { Link } from "@tanstack/react-router";
import { BookOpen, CalendarDays, CandlestickChart, ChevronRight, Download, Globe, KeyRound, Languages, Loader2, Mail, MessageCircle, Newspaper, RefreshCw, Send, ShieldCheck, UserRoundPlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useTerminal } from "@/lib/trading/store";
import { APK_URL } from "@/lib/app-update";
import { toast } from "sonner";

function Item({ icon: Icon, title, sub, tone = "community", children, onClick }: {
  icon: LucideIcon; title: string; sub?: string; tone?: string; children?: ReactNode; onClick?: () => void;
}) {
  const content = <><span data-tone={tone} className="ios-service-icon"><Icon className="h-6 w-6" /></span><span className="min-w-0 flex-1 text-left"><span className="block truncate text-[18px] font-semibold">{title}</span>{sub && <span className="block truncate text-[15px] text-muted-foreground">{sub}</span>}</span><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" /></>;
  return children ? <Button variant="ghost" asChild className="ios-setting-row">{children}</Button> : <Button variant="ghost" className="ios-setting-row" onClick={onClick}>{content}</Button>;
}

function LinkedItem({ to, icon: Icon, title, sub, tone = "community" }: {
  to: "/accounts" | "/mailbox" | "/news" | "/calendar" | "/messages" | "/community" | "/algo" | "/charts" | "/journal" | "/about";
  icon: LucideIcon; title: string; sub?: string; tone?: string;
}) {
  return <Button variant="ghost" asChild className="ios-setting-row"><Link to={to}><span data-tone={tone} className="ios-service-icon"><Icon className="h-6 w-6" /></span><span className="min-w-0 flex-1 text-left"><span className="block truncate text-[18px] font-semibold">{title}</span>{sub && <span className="block truncate text-[15px] text-muted-foreground">{sub}</span>}</span><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" /></Link></Button>;
}

export function IosSettings({ onAdmin, onUpdates, checking, install, inApp, children }: {
  onAdmin: () => void; onUpdates: () => void; checking: boolean; install: () => void; inApp: boolean; children: ReactNode;
}) {
  const s = useTerminal();
  return <div className="ios-settings-content">
    <section className="ios-settings-group">
      <Button variant="ghost" asChild className="ios-account-heading"><Link to="/accounts"><span className="min-w-0 flex-1 text-center"><span className="block break-words text-[22px] font-semibold">{s.account.name}</span>{s.account.company && <span className="block break-words text-[18px] font-semibold">{s.account.company}</span>}<span className="mt-2 block break-words text-[16px] font-semibold">{s.account.login} - {s.account.server}</span></span><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" /></Link></Button>
      <Item icon={UserRoundPlus} tone="account" title="New Account" onClick={() => toast("Only one account is available")} />
      <LinkedItem to="/mailbox" icon={Mail} tone="mail" title="Mailbox" sub="Welcome to the trading platform" />
      <LinkedItem to="/news" icon={Newspaper} tone="news" title="News" />
      <LinkedItem to="/calendar" icon={CalendarDays} tone="calendar" title="Tradays" sub="Economic calendar" />
    </section>
    <section className="ios-settings-group">
      <LinkedItem to="/messages" icon={MessageCircle} title="Chat and Messages" sub="Sign in to MQL5.community!" />
      <LinkedItem to="/community" icon={Globe} title="Traders Community" />
      <LinkedItem to="/algo" icon={Send} tone="mail" title="MQL5 Algo Trading" />
    </section>
    <section className="ios-settings-group">
      <Item icon={KeyRound} tone="account" title="OTP" sub="One-time password generator" onClick={() => toast("OTP is not set up for this demo account")} />
      <Item icon={Languages} tone="mail" title="Interface" sub="English · iPhone" onClick={onAdmin} />
      <LinkedItem to="/charts" icon={CandlestickChart} tone="mail" title="Charts" />
      <LinkedItem to="/journal" icon={BookOpen} tone="journal" title="Journal" />
    </section>
    <section className="ios-settings-group">{children}</section>
    <section className="ios-settings-group">
      <Item icon={ShieldCheck} title="Admin" onClick={onAdmin} />
      <Item icon={checking ? Loader2 : RefreshCw} title="Fetch latest updates" onClick={onUpdates} />
      {!inApp && <><Button variant="ghost" asChild className="ios-setting-row"><a href={APK_URL} download="TradeSim5.apk"><span data-tone="mail" className="ios-service-icon"><Download className="h-6 w-6" /></span><span className="min-w-0 flex-1 text-left text-[18px] font-semibold">Download APK File</span><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" /></a></Button><Item icon={Download} tone="mail" title="Install App" onClick={install} /><p className="px-4 py-3 text-[12px] text-muted-foreground">Publish the app before downloading. Android will ask permission to install from unknown sources.</p></>}
      <LinkedItem to="/about" icon={Globe} title="About" sub="MetaTrader 5" />
    </section>
  </div>;
}