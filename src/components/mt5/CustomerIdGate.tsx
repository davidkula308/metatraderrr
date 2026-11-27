import { useEffect, useState, type ReactNode } from 'react';
import { UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clearAccountSession } from '@/lib/trading/store';
import { CUSTOMER_STORAGE, normalizeCustomerId } from '@/lib/trading/customer';

/** One-time Customer ID entry; the saved ID selects this device's trading account for every request. */
export function CustomerIdGate({ children }: { children: ReactNode }) {
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    try { setCustomerId(normalizeCustomerId(localStorage.getItem(CUSTOMER_STORAGE))); } catch { /* storage unavailable */ }
    setReady(true);
  }, []);

  if (!ready) return <main className="flex min-h-dvh items-center justify-center bg-background"><p role="status" className="text-muted-foreground">Loading…</p></main>;
  if (customerId) return children;

  return <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-8">
    <div className="w-full max-w-sm">
      <img src="/app-icon.png" alt="MetaTrader 5" className="mb-6 h-16 w-16 rounded-lg" />
      <div className="mb-2 flex items-center gap-2 text-primary"><UserRound size={20} /><span className="text-sm font-medium">Trading account</span></div>
      <h1 className="text-3xl font-semibold text-balance">Enter your Customer ID</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">This is asked once and saved on this device. Your balance, trades and history belong to this ID.</p>
      <form className="mt-7 space-y-4" onSubmit={e => {
        e.preventDefault();
        const id = normalizeCustomerId(value);
        if (!id) { setError('Use 3–40 letters, numbers, dashes or underscores, for example CUS-7K3P9Q.'); return; }
        try { localStorage.setItem(CUSTOMER_STORAGE, id); } catch { setError('Could not save on this device.'); return; }
        clearAccountSession();
        setCustomerId(id);
      }}>
        <label className="block text-sm font-medium" htmlFor="customer-id">Customer ID</label>
        <input id="customer-id" value={value} onChange={e => { setValue(e.target.value.toUpperCase()); setError(''); }} placeholder="CUS-7K3P9Q" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} required aria-invalid={!!error} aria-describedby={error ? 'customer-id-error' : undefined} className="h-12 w-full rounded-md border border-input bg-background px-3 font-mono tracking-wide text-foreground outline-none focus:border-primary" />
        {error && <p id="customer-id-error" role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="h-12 w-full" disabled={!value.trim()}>Continue</Button>
      </form>
    </div>
  </main>;
}
