import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { checkAccess, deviceProof, licensingRequest, LICENSE_STORAGE } from '@/lib/licensing/client';
import { clearClientAccount } from '@/lib/trading/store';

export function LicenseGate({ children }: { children: ReactNode }) {
  const [allowed, setAllowedState] = useState(false);
  const setAllowed = (v: boolean) => { if (!v) clearClientAccount(); setAllowedState(v); try { localStorage.setItem('mt5-license-ok', v ? '1' : '0'); } catch { /* ignore */ } };
  const [checking, setChecking] = useState(true);
  const [key, setKey] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true, running = false;
    // A device that was licensed last time opens straight into the app; the check runs quietly.
    try { if (localStorage.getItem('mt5-license-ok') === '1') { setAllowedState(true); } } catch { /* ignore */ }
    const check = async () => {
      if (running) return;
      running = true;
      try {
        const result = await checkAccess();
        if (live) { setAllowed(result.allowed); setError(result.allowed ? '' : result.error || ''); }
      } catch { if (live && localStorage.getItem('mt5-license-ok') !== '1') { setAllowedState(false); setError('Unable to verify your license. Check your internet connection and try again.'); } }
      finally { running = false; if (live) setChecking(false); }
    };
    void check();
    const timer = setInterval(check, 15000);
    const visible = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', visible);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, []);
  if (allowed) return children;
  if (checking) return <main className="flex min-h-dvh items-center justify-center bg-background"><p role="status" className="text-muted-foreground">Loading…</p></main>;
  return <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-8">
    <div className="w-full max-w-sm">
      <img src="/app-icon.png" alt="MetaTrader 5" className="mb-6 h-16 w-16 rounded-lg" />
      <div className="mb-2 flex items-center gap-2 text-primary"><LockKeyhole size={20} /><span className="text-sm font-medium">Device license</span></div>
      <h1 className="text-3xl font-semibold">MetaTrader 5</h1>
      {checking ? <p role="status" className="mt-5 text-muted-foreground">Checking license…</p> : <>
        <form className="mt-7 space-y-4" onSubmit={async e => {
          e.preventDefault(); setBusy(true); setError('');
          try {
            const result = await licensingRequest<{ id: string; customerId: string }>({ action: 'activate', key: key.trim(), customerId: customerId.trim(), proof: await deviceProof() });
            localStorage.setItem(LICENSE_STORAGE, result.id);
            localStorage.setItem('mt5:customer-id', result.customerId);
            const access = await checkAccess();
            setAllowed(access.allowed); if (!access.allowed) setError(access.error || 'Activation could not be verified');
            setKey('');
          } catch (err) { setError(err instanceof Error ? err.message : 'Activation failed'); }
          finally { setBusy(false); }
        }}>
          <label className="block text-sm font-medium" htmlFor="customer-id">Customer ID</label>
          <input id="customer-id" value={customerId} onChange={e => setCustomerId(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} required className="h-12 w-full rounded-md border border-input bg-background px-3 text-foreground outline-none focus:border-primary" />
          <label className="block text-sm font-medium" htmlFor="license-key">License key</label>
          <input id="license-key" value={key} onChange={e => setKey(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} required className="h-12 w-full rounded-md border border-input bg-background px-3 text-foreground outline-none focus:border-primary" />
          {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
          <Button className="h-12 w-full" disabled={busy || !key.trim() || !customerId.trim()}><KeyRound />{busy ? 'Activating…' : 'Activate license'}</Button>
        </form>
        <Button variant="ghost" className="mt-2 w-full" disabled={busy} onClick={async () => {
          setBusy(true); try { const access = await checkAccess(); setAllowed(access.allowed); setError(access.error || (access.allowed ? '' : 'Enter a license key to continue')); }
          catch { setError('Unable to verify your license. Check your connection.'); } finally { setBusy(false); }
        }}>Retry verification</Button>
      </>}
      <div className="mt-8 border-t border-border pt-5"><Button variant="link" asChild className="px-0"><Link to="/licenses"><ShieldCheck />License management</Link></Button></div>
    </div>
  </main>;
}
