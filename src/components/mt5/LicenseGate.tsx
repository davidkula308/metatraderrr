import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { rememberCustomer, savedAccessCustomer } from '@/lib/app/saved-data';
import { Link } from '@tanstack/react-router';
import { KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { activateDevice, checkOpeningAccess, LICENSE_STORAGE } from '@/lib/licensing/client';
import { clearClientAccount } from '@/lib/trading/store';
import { normalizeCustomerId, normalizeLicenseKey } from '@/lib/licensing/crypto';

export function LicenseGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [allowed, setAllowedState] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const setAllowed = (v: boolean) => { if (!v) clearClientAccount(); else rememberCustomer(queryClient); setAllowedState(v); try { localStorage.setItem('mt5-license-ok', v && localStorage.getItem(LICENSE_STORAGE) ? '1' : '0'); } catch { /* ignore */ } };
  const [checking, setChecking] = useState(true);
  const [key, setKey] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A saved setup opens straight away for display; the check below still closes it if the server says so.
  useLayoutEffect(() => {
    if (savedAccessCustomer()) { setAllowedState(true); setChecking(false); } else setWaiting(true);
  }, []);
  useEffect(() => {
    let live = true, running = false;
    // Verify at opening, not while the customer is using the app.
    const check = async () => {
      if (running) return;
      running = true;
      try {
        const result = await checkOpeningAccess();
        if (live) { setAllowed(result.allowed); setError(result.allowed ? '' : result.error || ''); }
      } catch { if (live) { setAllowed(false); setError('Unable to verify your license. Check your internet connection and try again.'); } }
      finally { running = false; if (live) setChecking(false); }
    };
    void check();
    const reopened = (event: PageTransitionEvent) => {
      if (event.persisted) { if (!savedAccessCustomer()) { setChecking(true); setAllowedState(false); } void check(); }
    };
    window.addEventListener('pageshow', reopened);
    return () => { live = false; window.removeEventListener('pageshow', reopened); };
  }, []);
  if (allowed) return children;
  if (checking) return <main className="flex min-h-dvh items-center justify-center bg-background">{waiting && <p role="status" className="text-muted-foreground">Loading…</p>}</main>;
  return <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-8">
    <div className="w-full max-w-sm">
      <img src="/app-icon.png" alt="MetaTrader 5" className="mb-6 h-16 w-16 rounded-lg" />
      <div className="mb-2 flex items-center gap-2 text-primary"><LockKeyhole size={20} /><span className="text-sm font-medium">Device license</span></div>
      <h1 className="text-3xl font-semibold">MetaTrader 5</h1>
      {checking ? <p role="status" className="mt-5 text-muted-foreground">Checking license…</p> : <>
        <form className="mt-7 space-y-4" onSubmit={async e => {
          e.preventDefault(); setBusy(true); setError('');
          try {
            await activateDevice({ key, customerId });
            setAllowed(true);
            setKey('');
          } catch (err) { setError(err instanceof Error ? err.message : 'Activation failed'); }
          finally { setBusy(false); }
        }}>
          <label className="block text-sm font-medium" htmlFor="customer-id">Customer ID</label>
          <input id="customer-id" value={customerId} onChange={e => setCustomerId(e.target.value)} onPaste={e => { e.preventDefault(); setCustomerId(normalizeCustomerId(e.clipboardData.getData('text'))); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} required className="h-12 w-full rounded-md border border-input bg-background px-3 text-foreground outline-none focus:border-primary" />
          <label className="block text-sm font-medium" htmlFor="license-key">License key</label>
          <input id="license-key" value={key} onChange={e => setKey(e.target.value)} onPaste={e => { e.preventDefault(); setKey(normalizeLicenseKey(e.clipboardData.getData('text'))); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} required className="h-12 w-full rounded-md border border-input bg-background px-3 text-foreground outline-none focus:border-primary" />
          {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
          <Button className="h-12 w-full" disabled={busy || !key.trim() || !customerId.trim()}><KeyRound />{busy ? 'Activating…' : 'Activate license'}</Button>
        </form>
        <Button variant="ghost" className="mt-2 w-full" disabled={busy} onClick={async () => {
          setBusy(true); try { const access = await checkOpeningAccess(); setAllowed(access.allowed); setError(access.error || (access.allowed ? '' : 'Enter a license key to continue')); }
          catch { setError('Unable to verify your license. Check your connection.'); } finally { setBusy(false); }
        }}>Retry verification</Button>
      </>}
      <div className="mt-8 border-t border-border pt-5"><Button variant="link" asChild className="px-0"><Link to="/licenses"><ShieldCheck />License management</Link></Button></div>
    </div>
  </main>;
}
