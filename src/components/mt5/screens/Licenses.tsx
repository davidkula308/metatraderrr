import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Copy, Download, Eye, EyeOff, KeyRound, Link2, LockKeyhole, LogOut, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { activateDevice, forgetManagerSession, licensingRequest } from '@/lib/licensing/client';
import { LICENSE_APPS, type LicenseApp } from '@/lib/licensing/rules';
import { Page, Scroll, TopBar } from '../Shell';
import type { Database } from '@/integrations/supabase/types';
import { CurrentDeviceLicense } from '../CurrentDeviceLicense';
import { copyText } from '@/lib/clipboard';

type License = Omit<Database['public']['Tables']['app_licenses']['Row'], 'key_hash' | 'device_key'> & { customerId: string | null; deviceLimit: number; extraDevices: string[]; hasStoredKey: boolean };
const field = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-primary';
function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const escape = (value: string) => {
    const safe = /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const csv = [headers, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}
function Term({ value, days, setValue, setDays }: { value: string; days: number; setValue: (v: string) => void; setDays: (v: number) => void }) {
  return <div className="grid grid-cols-2 gap-2"><select aria-label="License duration" value={value} onChange={e => setValue(e.target.value)} className={field}><option value="30">30 days</option><option value="lifetime">Lifetime</option><option value="custom">Custom days</option></select>{value === 'custom' && <input aria-label="Custom days" className={field} type="number" min={1} max={36500} value={days} onChange={e => setDays(Number(e.target.value))} required />}</div>;
}
function Apps({ selected, onChange }: { selected: string[]; onChange: (apps: LicenseApp[]) => void }) {
  return <fieldset className="flex flex-wrap gap-x-4 gap-y-2"><legend className="mb-2 text-sm font-medium">Apps</legend>{LICENSE_APPS.map(app => <label key={app} className="flex items-center gap-2 text-sm capitalize"><input type="checkbox" className="accent-primary" checked={selected.includes(app)} onChange={e => onChange(e.target.checked ? [...selected.filter((a): a is LicenseApp => LICENSE_APPS.some(v => v === a)), app] : selected.filter((a): a is LicenseApp => a !== app && LICENSE_APPS.some(v => v === a)))} />{app === 'remote' ? 'Remote control' : app}</label>)}</fieldset>;
}
function LicenseItem({ license, refresh, run, busy }: { license: License; refresh: () => Promise<void>; run: (job: () => Promise<void>) => Promise<void>; busy: boolean }) {
  const [duration, setDuration] = useState(license.duration_days === null ? 'lifetime' : license.duration_days === 30 ? '30' : 'custom');
  const [days, setDays] = useState(license.duration_days || 30);
  const [apps, setApps] = useState<string[]>(license.apps);
  const [fullKey, setFullKey] = useState('');
  const devices = [...(license.device_id ? [license.device_id] : []), ...license.extraDevices];
  const revoked = license.status === 'revoked';
  const expired = Boolean(license.expires_at && Date.parse(license.expires_at) <= Date.now());
  const status = license.status === 'active' ? expired ? 'Expired' : devices.length ? 'Active' : 'Not activated' : license.status;
  const change = (payload: Record<string, unknown>) => run(async () => { await licensingRequest({ action: 'update', id: license.id, ...payload }); await refresh(); });
  return <article className="rounded-md border border-border bg-card p-4">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-medium">{license.customer || 'Unnamed customer'}</h3><p className="font-num text-sm text-muted-foreground">Key ending {license.key_label}</p></div><span className={`shrink-0 text-sm capitalize ${revoked || expired || license.status === 'suspended' ? 'text-destructive' : 'text-primary'}`}>{status}</span></div>
    <div className="mt-3 space-y-2">{license.hasStoredKey ? <Button variant="outline" disabled={busy} onClick={() => { if (fullKey) setFullKey(''); else void run(async () => { const result = await licensingRequest<{ key: string }>({ action: 'reveal-key', id: license.id }); setFullKey(result.key); }); }}>{fullKey ? <EyeOff /> : <Eye />}{fullKey ? 'Hide full key' : 'Show full key'}</Button> : <><p className="text-sm text-muted-foreground">Original full key not saved.</p><Button variant="outline" disabled={busy || revoked} onClick={() => { if (window.confirm('Replace this lost key? The old key will stop working for new activations. The Customer ID, account, registered devices, app links and expiry stay unchanged.')) void run(async () => { const result = await licensingRequest<{ key: string }>({ action: 'replace-legacy-key', id: license.id }); setFullKey(result.key); await refresh(); }); }}><KeyRound />Replace lost key</Button></>}{fullKey && <div className="flex items-start gap-2"><code aria-label="Full license key" className="min-w-0 flex-1 break-all rounded-md bg-section p-3 text-sm">{fullKey}</code><Button variant="ghost" size="icon" aria-label="Copy full license key" title="Copy full license key" disabled={busy} onClick={() => void run(async () => { await copyText(fullKey); })}><Copy /></Button></div>}</div>
    <div className="mt-4 space-y-2 text-sm"><h4 className="font-semibold">Registered MT5 devices · {devices.length} / {license.deviceLimit}</h4>{license.extraDevices.map((device, index) => <p key={device} className="break-all font-num text-muted-foreground">Extra device {index + 1}: {device}</p>)}{!revoked && <Button variant="outline" disabled={busy} onClick={() => void run(async () => { await licensingRequest({ action: 'add-device', id: license.id }); await refresh(); })}><Plus />Add an extra device</Button>}</div>
    <dl className="my-4 space-y-2 text-sm"><div><dt className="text-muted-foreground">Customer ID</dt><dd className="flex items-center gap-2 break-all font-num">{license.customerId || 'Not assigned'}{license.customerId && <Button variant="ghost" size="icon" title="Copy Customer ID" aria-label="Copy Customer ID" onClick={() => void run(async () => { await copyText(license.customerId ?? ''); })}><Copy /></Button>}</dd></div><div><dt className="text-muted-foreground">Created</dt><dd>{new Date(license.created_at).toLocaleString()}</dd></div><div><dt className="text-muted-foreground">Device ID</dt><dd className="break-all font-num">{license.device_id || 'Not registered'}</dd></div><div><dt className="text-muted-foreground">Expires</dt><dd>{license.expires_at ? new Date(license.expires_at).toLocaleString() : license.duration_days === null ? 'Lifetime' : `${license.duration_days} days from activation`}</dd></div><div><dt className="text-muted-foreground">Activated</dt><dd>{license.activated_at ? new Date(license.activated_at).toLocaleString() : 'Not yet'}</dd></div></dl>
    {revoked && <div className="space-y-3 border-t border-border pt-3">
      <p className="text-sm text-muted-foreground">Reactivation keeps the same key, customer account, registered devices and expiry. Previously revoked app links and removed-device blocks stay invalid.</p>
      <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm('Reactivate this license with the same key, devices and expiry? Previously revoked app links and removed-device blocks will not be restored.')) void change({ change: 'reactivate' }); }}><ShieldCheck />Reactivate key</Button>
    </div>}
    {!revoked && <div className="space-y-3">
      <Term value={duration} days={days} setValue={setDuration} setDays={setDays} />
      <Button variant="outline" disabled={busy || (duration === 'custom' && (!Number.isInteger(days) || days < 1 || days > 36500))} onClick={() => void change({ change: 'term', days: duration === 'lifetime' ? null : duration === 'custom' ? days : 30 })}>Save duration</Button>
      <Apps selected={apps} onChange={setApps} /><Button variant="outline" disabled={busy || !apps.length} onClick={() => void change({ change: 'apps', apps })}>Save apps</Button>
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <Button variant="outline" disabled={busy || license.status !== 'active' || expired || !license.apps.includes('simulator')} onClick={() => { if (window.confirm('Activate this license on this device and replace its current license? Customer balances and history will not change. An available device slot is required.')) void run(async () => { await activateDevice({ id: license.id }); window.location.assign('/'); }); }}><ShieldCheck />Activate on this device</Button>
        <Button variant="outline" disabled={busy} onClick={() => void change({ change: license.status === 'suspended' ? 'resume' : 'suspend' })}>{license.status === 'suspended' ? 'Resume' : 'Suspend'}</Button>
        <Button variant="outline" disabled={busy || !devices.length} onClick={() => { if (window.confirm('Unregister all devices and app links for this license? Registered devices will be locked. Customer balances and history will not change.')) void change({ change: 'device' }); }}>Reset devices</Button>
        <Button variant="destructive" disabled={busy} onClick={() => { if (window.confirm('Revoke this license? Devices will lose access and existing app links will be invalidated. You can reactivate the key later in License Manager.')) void change({ change: 'revoke' }); }}>Revoke</Button>
      </div>
      <AppConnections license={license} run={run} busy={busy} />
    </div>}
  </article>;
}
function AppConnections({ license, run, busy }: { license: License; run: (job: () => Promise<void>) => Promise<void>; busy: boolean }) {
  const [target, setTarget] = useState<'remote' | 'exness' | 'binance'>('remote');
  const [link, setLink] = useState<{ code: string; expiresAt: string | null; maxUses: number } | null>(null);
  return <div className="space-y-2 border-t border-border pt-3">
    <h4 className="flex items-center gap-2 text-sm font-semibold"><Link2 size={16} />Private app connections</h4>
    <select aria-label="App to connect" className={field} value={target} onChange={e => { setTarget(e.target.value as 'remote' | 'exness' | 'binance'); setLink(null); }}>
      <option value="remote">Remote / High Frequency Bot</option>
      <option value="exness">Exness broker</option>
      <option value="binance">Binance</option>
    </select>
    <Button variant="outline" className="w-full" disabled={busy || !license.device_id} onClick={() => void run(async () => { setLink(await licensingRequest<{ code: string; expiresAt: string | null; maxUses: number }>({ action: 'pair', id: license.id, target })); })}>Generate link code</Button>
    {!license.device_id && <p className="text-xs text-muted-foreground">Activate this license in MT5 first.</p>}
    {link && <div className="space-y-1" aria-live="polite">
      <div className="flex items-center gap-2"><input aria-label="App link code" readOnly value={link.code} className={`${field} font-mono`} /><Button variant="ghost" size="icon" title="Copy link code" aria-label="Copy link code" onClick={() => void run(async () => { await copyText(link.code); })}><Copy /></Button></div>
      <p className="text-xs text-muted-foreground">{link.maxUses} {link.maxUses === 1 ? 'use' : 'uses'} · No expiry</p>
    </div>}
  </div>;
}
export function LicensesScreen() {
  const [signedIn, setSignedIn] = useState(false), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [identifier, setIdentifier] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [licenses, setLicenses] = useState<License[]>([]), [search, setSearch] = useState(''), [filter, setFilter] = useState('all');
  const [customer, setCustomer] = useState(''), [duration, setDuration] = useState('30'), [days, setDays] = useState(30);
  const [apps, setApps] = useState<LicenseApp[]>([...LICENSE_APPS]), [newKey, setNewKey] = useState('');
  const [newCustomerId, setNewCustomerId] = useState('');
  const [newLicenseId, setNewLicenseId] = useState('');
  const [current, setCurrent] = useState(''), [replacement, setReplacement] = useState('');
  const refresh = async () => { const data = await licensingRequest<{ licenses: License[] }>({ action: 'list' }); setLicenses(data.licenses); setSignedIn(true); };
  useEffect(() => { forgetManagerSession(); setLoading(false); }, []);
  const run = async (job: () => Promise<void>) => { setBusy(true); setError(''); setNotice(''); try { await job(); } catch (err) { setError(err instanceof Error ? err.message : 'Request failed'); } finally { setBusy(false); } };
  const shown = licenses.filter(l => {
    const expired = Boolean(l.expires_at && Date.parse(l.expires_at) <= Date.now());
    const hasDevice = Boolean(l.device_id || l.extraDevices.length);
    const match = filter === 'all' || (filter === 'active' ? l.status === 'active' && hasDevice && !expired : filter === 'unused' ? l.status === 'active' && !hasDevice && !expired : filter === 'expired' ? expired && l.status === 'active' : l.status === filter);
    const created = new Date(l.created_at);
    const searchable = `${l.customer} ${l.customerId || ''} ${l.id} ${l.key_label} ${l.device_id || ''} ${l.extraDevices.join(' ')} ${l.apps.join(' ')} ${l.status} ${l.created_at} ${created.toLocaleString()} ${l.activated_at || ''} ${l.expires_at || ''}`;
    return match && searchable.toLowerCase().includes(search.trim().toLowerCase());
  });
  return <Page nav={false}><TopBar back title="License management" /><Scroll><div className="mx-auto max-w-3xl">
    <CurrentDeviceLicense />
    {loading ? <p role="status" className="p-5 text-muted-foreground">Checking manager session…</p> : !signedIn ? <form className="space-y-4 px-5 py-8" onSubmit={e => { e.preventDefault(); void run(async () => { await licensingRequest({ action: 'login', identifier }); setIdentifier(''); await refresh(); }); }}>
      <ShieldCheck className="mb-4 h-10 w-10 text-primary" /><h1 className="text-2xl font-semibold">License manager</h1>
      <label htmlFor="manager-identifier" className="block text-sm font-medium">Manager identifier</label><input id="manager-identifier" type="password" autoComplete="off" value={identifier} onChange={e => setIdentifier(e.target.value)} className={field} required minLength={8} maxLength={128} />
      <Button className="h-11 w-full" disabled={busy}><LockKeyhole />{busy ? 'Verifying…' : 'Unlock license manager'}</Button>
    </form> : <>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-4"><h1 className="text-xl font-semibold">Licenses <span className="text-sm font-normal text-muted-foreground">{licenses.length}</span></h1><div className="flex gap-2"><Button asChild variant="outline"><Link to="/admin">Admin</Link></Button><Button variant="ghost" size="icon" title="Refresh licenses" aria-label="Refresh licenses" disabled={busy} onClick={() => void run(refresh)}><RefreshCw /></Button><Button variant="ghost" title="Sign out" aria-label="Sign out" size="icon" disabled={busy} onClick={() => void run(async () => { await licensingRequest({ action: 'logout' }); setSignedIn(false); setLicenses([]); setNewKey(''); })}><LogOut /></Button></div></header>
      <section className="space-y-4 border-b-8 border-section px-4 py-5"><h2 className="flex items-center gap-2 font-semibold"><Plus size={18} />Generate license</h2><form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(async () => { const result = await licensingRequest<{ key: string; customerId: string; id: string }>({ action: 'generate', customer, days: duration === 'lifetime' ? null : duration === 'custom' ? days : 30, apps }); setNewKey(result.key); setNewCustomerId(result.customerId); setNewLicenseId(result.id); await refresh(); }); }}>
        <label className="block space-y-2 text-sm"><span>Customer / label</span><input className={field} value={customer} onChange={e => setCustomer(e.target.value)} maxLength={80} /></label><Term value={duration} days={days} setValue={setDuration} setDays={setDays} /><Apps selected={apps} onChange={setApps} /><Button disabled={busy || !apps.length || (duration === 'custom' && (!Number.isInteger(days) || days < 1 || days > 36500))}><KeyRound />Generate key</Button>
      </form>{newKey && <div className="space-y-3 border-t border-border pt-4"><div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">License and Customer ID</span><Button size="icon" variant="outline" aria-label="Copy new license key" title="Copy license and Customer ID" onClick={() => void run(async () => { await copyText(`Customer ID: ${newCustomerId}\nLicense key: ${newKey}`); setNotice('License and Customer ID copied'); })}><Copy /></Button></div><code className="block break-all rounded-md bg-section p-3 text-sm">{newCustomerId}<br />{newKey}</code><Button variant="outline" disabled={busy || !newLicenseId || !apps.includes('simulator')} onClick={() => { if (window.confirm('Replace the current license on this device and activate this new license?')) void run(async () => { await activateDevice({ id: newLicenseId }); window.location.assign('/'); }); }}><ShieldCheck />Activate new key on this device</Button></div>}</section>
      <section className="space-y-4 px-4 py-5"><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><input aria-label="Search licenses" type="search" placeholder="Customer, license key, device, created date or keyword" className={field} value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Filter licenses" className={field} value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All licenses</option><option value="active">Active devices</option><option value="unused">Not activated</option><option value="suspended">Suspended</option><option value="revoked">Revoked</option><option value="expired">Expired</option></select></div><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-muted-foreground">Showing {shown.length} of {licenses.length}</span><Button variant="outline" disabled={!shown.length} onClick={() => downloadCsv('metatrader-licenses.csv',['Key label','Record ID','Customer','Customer ID','Created','Apps','Status','Plan / duration','Expires','Activated','Primary device','Extra devices','Device limit'],shown.map(l=>[l.key_label,l.id,l.customer,l.customerId??'',new Date(l.created_at).toISOString(),l.apps.join('; '),(l.status==='active'&&l.expires_at&&Date.parse(l.expires_at)<=Date.now()?'expired':l.status),l.duration_days===null?'Lifetime':`${l.duration_days} days`,l.expires_at??'',l.activated_at??'',l.device_id??'',l.extraDevices.join('; '),String(l.deviceLimit)]))}><Download />Export CSV</Button></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{shown.map(l => <LicenseItem key={`${l.id}:${l.status}:${l.expires_at}:${l.device_id}:${l.apps.join(',')}`} license={l} refresh={refresh} run={run} busy={busy} />)}</div>{!shown.length && <p className="py-6 text-center text-muted-foreground">No licenses found</p>}</section>
      <section className="space-y-4 border-t-8 border-section px-4 py-5"><h2 className="font-semibold">Manager security</h2><form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(async () => { await licensingRequest({ action: 'identifier', current, replacement }); setCurrent(''); setReplacement(''); setSignedIn(false); setLicenses([]); setNewKey(''); setNotice('Identifier changed. Sign in again.'); }); }}><label className="block space-y-2 text-sm"><span>Current identifier</span><input type="password" autoComplete="off" className={field} value={current} onChange={e => setCurrent(e.target.value)} required minLength={8} maxLength={128} /></label><label className="block space-y-2 text-sm"><span>New identifier</span><input type="password" autoComplete="new-password" className={field} value={replacement} onChange={e => setReplacement(e.target.value)} required minLength={8} maxLength={128} /></label><Button variant="outline" disabled={busy}>Change identifier</Button></form></section>
    </>}
    {error && <p role="alert" className="sticky bottom-0 border-t border-border bg-background px-4 py-3 text-sm text-destructive">{error}</p>}{notice && <p role="status" className="sticky bottom-0 border-t border-border bg-background px-4 py-3 text-sm text-primary">{notice}</p>}
  </div></Scroll></Page>;
}
