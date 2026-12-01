import { useEffect, useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { currentDeviceLicense, deviceLicenseKey, removeDeviceLicense, type CurrentDeviceLicense as DeviceLicense } from '@/lib/licensing/client';

type KeyView = 'hidden' | 'partial' | 'full';
const VIEWS: { value: KeyView; label: string }[] = [{ value: 'hidden', label: 'Hidden' }, { value: 'partial', label: 'Partial' }, { value: 'full', label: 'Full' }];

export function CurrentDeviceLicense() {
  const [license, setLicense] = useState<DeviceLicense | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<KeyView>('partial');
  const [fullKey, setFullKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    let live = true;
    void currentDeviceLicense().then(value => { if (live) setLicense(value); })
      .catch(() => { if (live) setError('Unable to verify this device’s saved key.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);
  const choose = (next: KeyView) => {
    setView(next);
    setKeyError('');
    if (next !== 'full' || fullKey) return;
    void deviceLicenseKey().then(setFullKey).catch((reason: unknown) => {
      setKeyError(reason instanceof Error && reason.message ? reason.message : 'Could not show the full key. Try again.');
      setView('partial');
    });
  };
  const remove = () => {
    setConfirming(false);
    setBusy(true);
    void removeDeviceLicense().then(() => window.location.assign('/')).catch(() => { setError('Could not remove the saved key. Try again.'); setBusy(false); });
  };
  const shown = !license ? '' : view === 'hidden' ? '••••••••••••••••' : view === 'full' ? (fullKey || 'Loading key…') : `••••-${license.keyLabel}`;
  return <section className="space-y-3 border-b-8 border-section px-4 py-5" aria-label="Current device license">
    <h2 className="flex items-center gap-2 font-semibold"><KeyRound size={18} />Current device license</h2>
    {loading ? <p role="status" className="text-sm text-muted-foreground">Checking saved key…</p> : license ? <dl className="space-y-2 text-sm">
      <div>
        <dt className="text-muted-foreground">License key</dt>
        <dd data-testid="license-key" className="break-all font-mono">{shown}</dd>
        <div role="group" aria-label="Show license key" className="mt-2 flex gap-2">
          {VIEWS.map(option => <Button key={option.value} size="sm" variant={view === option.value ? 'default' : 'outline'} aria-pressed={view === option.value} onClick={() => choose(option.value)}>{option.label}</Button>)}
        </div>
        {keyError && <p role="alert" className="mt-2 text-destructive">{keyError}</p>}
      </div>
      <div><dt className="text-muted-foreground">Label</dt><dd className="break-words">{license.customer || 'No label'}</dd></div>
      {license.createdAt && <div><dt className="text-muted-foreground">Created</dt><dd>{new Date(license.createdAt).toLocaleString()}</dd></div>}
      <div><dt className="text-muted-foreground">Customer ID</dt><dd className="break-all font-num">{license.customerId}</dd></div>
      <div><dt className="text-muted-foreground">Expires</dt><dd>{license.expiresAt ? new Date(license.expiresAt).toLocaleString() : 'Lifetime'}</dd></div>
    </dl> : !error && <p className="text-sm text-muted-foreground">No active key saved on this device.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!loading && (license || error) && <Button variant="destructive" disabled={busy} onClick={() => setConfirming(true)}><Trash2 />{busy ? 'Removing…' : 'Remove key from this device'}</Button>}
    <AlertDialog open={confirming} onOpenChange={setConfirming}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this key?</AlertDialogTitle>
          <AlertDialogDescription>After revoking this key, you won’t be able to use it on this same device unless permitted by the License Manager. Please confirm.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={remove}>Yes, I’m aware</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
