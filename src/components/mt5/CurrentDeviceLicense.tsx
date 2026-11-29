import { useEffect, useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { currentDeviceLicense, removeDeviceLicense, type CurrentDeviceLicense as DeviceLicense } from '@/lib/licensing/client';

export function CurrentDeviceLicense() {
  const [license, setLicense] = useState<DeviceLicense | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void currentDeviceLicense().then(value => { if (live) setLicense(value); })
      .catch(() => { if (live) setError('Unable to verify this device’s saved key.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);
  return <section className="space-y-3 border-b-8 border-section px-4 py-5" aria-label="Current device license">
    <h2 className="flex items-center gap-2 font-semibold"><KeyRound size={18} />Current device license</h2>
    {loading ? <p role="status" className="text-sm text-muted-foreground">Checking saved key…</p> : license ? <dl className="space-y-2 text-sm">
      <div><dt className="text-muted-foreground">Active key</dt><dd className="break-all font-mono">••••-{license.keyLabel}</dd></div>
      <div><dt className="text-muted-foreground">Customer</dt><dd className="break-words">{license.customer || 'Unnamed customer'}</dd></div>
      <div><dt className="text-muted-foreground">Customer ID</dt><dd className="break-all font-num">{license.customerId}</dd></div>
      <div><dt className="text-muted-foreground">Expires</dt><dd>{license.expiresAt ? new Date(license.expiresAt).toLocaleString() : 'Lifetime'}</dd></div>
    </dl> : !error && <p className="text-sm text-muted-foreground">No active key saved on this device.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!loading && (license || error) && <Button variant="destructive" disabled={busy} onClick={() => {
      if (!window.confirm('Remove the saved license key from this device? You will need to enter another key. Customer balances, trades and history will not be deleted.')) return;
      setBusy(true);
      void removeDeviceLicense().then(() => window.location.assign('/')).catch(() => { setError('Could not remove the saved key. Try again.'); setBusy(false); });
    }}><Trash2 />{busy ? 'Removing…' : 'Remove key from this device'}</Button>}
  </section>;
}