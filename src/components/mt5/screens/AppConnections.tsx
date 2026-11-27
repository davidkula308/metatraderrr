import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Copy, Link2, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { generateAppLink } from '@/lib/trading/pairing.functions';
import type { PairingTarget } from '@/lib/trading/pairing-rules';

export function AppConnections() {
  const create = useServerFn(generateAppLink);
  const [target, setTarget] = useState<PairingTarget>('exness');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<Awaited<ReturnType<typeof generateAppLink>> | null>(null);
  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(() => setLink(null), Math.max(0, Date.parse(link.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [link]);
  const generate = async () => {
    setBusy(true); setLink(null);
    try { setLink(await create({ data: { target } })); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not create app link'); }
    finally { setBusy(false); }
  };
  return <div className="space-y-3">
    <label className="block text-sm font-medium">App
      <select aria-label="App to connect" className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-3 text-foreground" value={target} onChange={event => { setTarget(event.target.value as PairingTarget); setLink(null); }}>
        <option value="exness">Exness</option>
        <option value="remote">Remote Controller / High Frequency Bot</option>
        <option value="binancee">Binancee</option>
      </select>
    </label>
    <Button onClick={generate} disabled={busy} className="h-11 w-full">{busy ? <LoaderCircle className="animate-spin" /> : <Link2 />}Generate private link code</Button>
    {link && <div className="space-y-2" aria-live="polite">
      <div className="break-all text-xs text-muted-foreground">Customer: {link.tenantId}</div>
      <div className="flex items-center gap-2">
        <input aria-label="Private app link code" readOnly value={link.code} className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-sm text-foreground" />
        <Button variant="outline" size="icon" aria-label="Copy private link code" title="Copy private link code" onClick={async () => { try { await navigator.clipboard.writeText(link.code); toast.success('Link code copied'); } catch { toast.error('Select and copy the link code'); } }}><Copy /></Button>
      </div>
      <div className="text-xs text-muted-foreground">Single use · Expires {new Date(link.expiresAt).toLocaleTimeString()} · Keep private</div>
    </div>}
  </div>;
}