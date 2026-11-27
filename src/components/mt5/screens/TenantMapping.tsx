import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { licensingRequest } from '@/lib/licensing/client';

const field = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground';
export function TenantMapping() {
  const [accountId, setAccountId] = useState(''), [licenseId, setLicenseId] = useState('');
  const [subjectId, setSubjectId] = useState(''), [installationId, setInstallationId] = useState('');
  const [reviewed, setReviewed] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  return <section className="space-y-4 border-t-8 border-section px-4 py-5">
    <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18} />Review legacy customer ownership</h2>
    <form className="space-y-3" onSubmit={event => {
      event.preventDefault(); setBusy(true); setMessage('');
      void licensingRequest<{ tenantId: string }>({ action: 'mapTenant', accountId, licenseId, subjectId, installationId, reviewed })
        .then(() => setMessage('Customer ownership verified. Existing funds and records preserved.'))
        .catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Ownership verification failed'))
        .finally(() => setBusy(false));
    }}>
      <label className="block space-y-1 text-sm"><span>Existing MT5 account ID</span><input className={field} value={accountId} onChange={e => setAccountId(e.target.value)} required /></label>
      <label className="block space-y-1 text-sm"><span>Binance central license UUID</span><input className={field} value={licenseId} onChange={e => setLicenseId(e.target.value)} required /></label>
      <label className="block space-y-1 text-sm"><span>Binance customer ID</span><input className={field} value={subjectId} onChange={e => setSubjectId(e.target.value)} required maxLength={200} /></label>
      <label className="block space-y-1 text-sm"><span>Registered installation ID</span><input className={field} value={installationId} onChange={e => setInstallationId(e.target.value)} required maxLength={200} /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-primary" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /><span>I reviewed these records and confirm they belong to this customer.</span></label>
      <Button disabled={busy || !reviewed}><ShieldCheck />{busy ? 'Verifying ownership…' : 'Verify and preserve account'}</Button>
      {message && <p role="status" className="break-words text-sm text-muted-foreground">{message}</p>}
    </form>
  </section>;
}