import { useCallback, useEffect, useState } from 'react';
import { Gift, Loader2, Plus, RefreshCw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { rupees } from '@/lib/checkout';
import { loadAddons } from './useAddons';

interface AdminAddon {
  id: string; name: string; description: string; price: number; duration_days: number;
  kind: 'quota' | 'extension'; grants: Record<string, number>; active: boolean; sort_order: number; active_count: number;
}
interface AdminPayment {
  id: string; kind: string; item_name: string | null; plan_id: string | null; addon_id: string | null; amount: number;
  status: string; method: string | null; failure_reason: string | null; refund_amount: number;
  order_id: string | null; payment_ref: string | null; created_at: string; username: string; email: string;
}
interface Totals { revenue: number; paid: number; failed: number; refunded: number }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;
}

const input = 'w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus:border-accent';

function AddonRow({ addon, grantKeys, onSaved }: { addon: AdminAddon; grantKeys: string[]; onSaved: () => void }) {
  const [draft, setDraft] = useState(addon);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const dirty = JSON.stringify(draft) !== JSON.stringify(addon);
  const save = async () => {
    setBusy(true); setMsg('');
    try {
      await call(`/api/subscriptions/admin/addons/${addon.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: draft.name, description: draft.description, price: Math.round(Number(draft.price)),
          duration_days: Number(draft.duration_days), active: draft.active, sort_order: Number(draft.sort_order), grants: draft.grants,
        }),
      });
      setMsg('Saved'); onSaved(); void loadAddons(true);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusy(false); }
  };
  return (
    <div className={`rounded-xl border p-4 ${draft.active ? 'border-border' : 'border-dashed border-border opacity-70'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-xs text-muted-foreground">{addon.id} · {addon.kind} · {addon.active_count} active</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })} /> On sale</label>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs">Name<input className={input} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="text-xs">Price (₹){addon.kind === 'extension' && <span className="text-muted-foreground"> · ¼ plan, auto</span>}
          <input className={input} type="number" min={0} step={1} disabled={addon.kind === 'extension'} value={draft.price / 100}
            onChange={e => setDraft({ ...draft, price: Math.round(Number(e.target.value) * 100) })} /></label>
        <label className="text-xs">Days<input className={input} type="number" min={1} value={draft.duration_days} onChange={e => setDraft({ ...draft, duration_days: Number(e.target.value) })} /></label>
        <label className="text-xs">Order<input className={input} type="number" min={0} value={draft.sort_order} onChange={e => setDraft({ ...draft, sort_order: Number(e.target.value) })} /></label>
        <label className="text-xs sm:col-span-2 lg:col-span-4">Description<input className={input} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
      </div>
      {addon.kind === 'quota' && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {grantKeys.map(k => (
            <label key={k} className="text-[11px] text-muted-foreground">+{k}
              <input className={input} type="number" min={0} value={draft.grants[k] ?? 0}
                onChange={e => { const n = Number(e.target.value); const g = { ...draft.grants }; if (n > 0) g[k] = n; else delete g[k]; setDraft({ ...draft, grants: g }); }} />
            </label>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" disabled={!dirty || busy} onClick={() => void save()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save</Button>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function BillingAdmin() {
  const [addons, setAddons] = useState<AdminAddon[]>([]);
  const [grantKeys, setGrantKeys] = useState<string[]>([]);
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [filter, setFilter] = useState({ status: '', kind: '', q: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [gift, setGift] = useState({ user: '', addonId: '' });
  const [giftMsg, setGiftMsg] = useState('');
  const [newId, setNewId] = useState('');

  const loadAddonsAdmin = useCallback(async () => {
    const d = await call<{ addons: AdminAddon[]; grantKeys: string[] }>('/api/subscriptions/admin/addons');
    setAddons(d.addons); setGrantKeys(d.grantKeys);
  }, []);
  const loadPayments = useCallback(async () => {
    const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
    const d = await call<{ payments: AdminPayment[]; totals: Totals }>(`/api/subscriptions/admin/payments${qs ? '?' + qs : ''}`);
    setPayments(d.payments); setTotals(d.totals);
  }, [filter]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadAddonsAdmin(), loadPayments()]).catch(e => setError(e.message)).finally(() => setLoading(false));
  }, [loadAddonsAdmin, loadPayments]);

  const create = async () => {
    setError('');
    try {
      await call('/api/subscriptions/admin/addons', { method: 'POST', body: JSON.stringify({ id: newId, name: 'New add-on', price: 1000, duration_days: 30, active: false, grants: {} }) });
      setNewId(''); await loadAddonsAdmin();
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
  };

  const sendGift = async () => {
    setGiftMsg('');
    try {
      const { users } = await call<{ users: { id: string; username: string; email: string }[] }>('/api/admin/users');
      const term = gift.user.trim().toLowerCase();
      const found = users.find(u => u.username.toLowerCase() === term || u.email?.toLowerCase() === term);
      if (!found) throw new Error('No user with that username or email');
      await call(`/api/subscriptions/admin/${found.id}/addons`, { method: 'POST', body: JSON.stringify({ addonId: gift.addonId }) });
      setGiftMsg(`Gifted to ${found.username}`); setGift({ user: '', addonId: gift.addonId }); await loadAddonsAdmin();
    } catch (e) { setGiftMsg(e instanceof Error ? e.message : 'Failed'); }
  };

  return (
    <div className="my-6 space-y-10">
      {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Transactions</h2>
            {totals && <p className="text-sm text-muted-foreground">Net revenue {rupees(totals.revenue)} · {totals.paid} paid · {totals.failed} failed · {totals.refunded} refunded</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <select className={input + ' w-auto'} value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })} aria-label="Status">
              <option value="">All statuses</option><option value="paid">Paid</option><option value="created">Not completed</option><option value="failed">Failed</option><option value="refunded">Refunded</option>
            </select>
            <select className={input + ' w-auto'} value={filter.kind} onChange={e => setFilter({ ...filter, kind: e.target.value })} aria-label="Type">
              <option value="">Plans & add-ons</option><option value="plan">Plans</option><option value="addon">Add-ons</option>
            </select>
            <input className={input + ' w-48'} placeholder="User, email or payment id" defaultValue={filter.q}
              onKeyDown={e => { if (e.key === 'Enter') setFilter({ ...filter, q: (e.target as HTMLInputElement).value }); }} />
            <Button size="sm" variant="outline" onClick={() => void loadPayments().catch(e => setError(e.message))}><RefreshCw size={14} /></Button>
          </div>
        </div>
        {loading ? <div className="mt-4 h-24 animate-pulse rounded-xl bg-secondary/60" /> : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-secondary/50 text-left text-muted-foreground">
                <tr><th className="p-3 font-medium">Date</th><th className="p-3 font-medium">User</th><th className="p-3 font-medium">Item</th><th className="p-3 font-medium">Amount</th><th className="p-3 font-medium">Status</th><th className="p-3 font-medium">Reference</th></tr>
              </thead>
              <tbody>
                {payments.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-muted-foreground">No transactions.</td></tr>}
                {payments.map(p => (
                  <tr key={p.id} className="border-t border-border/60 align-top">
                    <td className="whitespace-nowrap p-3">{new Date(p.created_at).toLocaleString('en-IN')}</td>
                    <td className="p-3">{p.username}<span className="block text-xs text-muted-foreground">{p.email}</span></td>
                    <td className="p-3">{p.item_name || p.plan_id || p.addon_id}<span className="block text-xs text-muted-foreground">{p.kind}{p.method ? ` · ${p.method}` : ''}</span></td>
                    <td className="whitespace-nowrap p-3">{rupees(p.amount)}{p.refund_amount > 0 && <span className="block text-xs text-amber-600">−{rupees(p.refund_amount)}</span>}</td>
                    <td className="p-3">{p.status}{p.failure_reason && <span className="block max-w-[14rem] text-xs text-destructive">{p.failure_reason}</span>}</td>
                    <td className="p-3 font-mono text-xs text-muted-foreground">{p.payment_ref || p.order_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="font-display text-xl font-semibold">Add-on catalog</h2>
        <p className="text-sm text-muted-foreground">Price changes apply to new purchases only; people keep what they already bought.</p>
        <div className="mt-4 space-y-3">
          {addons.map(a => <AddonRow key={a.id + a.price + a.active + a.name} addon={a} grantKeys={grantKeys} onSaved={() => void loadAddonsAdmin()} />)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input className={input + ' w-56'} placeholder="new_addon_id" value={newId} onChange={e => setNewId(e.target.value.toLowerCase())} />
          <Button size="sm" variant="outline" disabled={!/^[a-z0-9_]{1,40}$/.test(newId)} onClick={() => void create()}><Plus size={14} /> New add-on (starts off sale)</Button>
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Gift size={18} /> Gift an add-on</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className={input + ' w-56'} placeholder="Username or email" value={gift.user} onChange={e => setGift({ ...gift, user: e.target.value })} />
          <select className={input + ' w-auto'} value={gift.addonId} onChange={e => setGift({ ...gift, addonId: e.target.value })} aria-label="Add-on">
            <option value="">Choose add-on</option>
            {addons.filter(a => a.kind === 'quota').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <Button size="sm" disabled={!gift.user.trim() || !gift.addonId} onClick={() => void sendGift()}>Gift</Button>
          {giftMsg && <span className="text-sm text-muted-foreground">{giftMsg}</span>}
        </div>
      </section>
    </div>
  );
}
