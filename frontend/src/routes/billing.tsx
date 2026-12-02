import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarClock, Check, Crown, Loader2, Receipt, RefreshCw, Sparkles } from 'lucide-react';
import { StudioShell } from '@/components/StudioShell';
import { PaymentRecovery } from '@/components/PaymentRecovery';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { BILLING_CHANGED, rupees, startCheckout } from '@/lib/checkout';
import { useAddons, type Addon } from '@/components/billing/useAddons';
import { ExportButton } from '@/components/billing/LifecycleBanner';

export const Route = createFileRoute('/billing')({ component: BillingPage });

interface Txn {
  id: string; kind: 'plan' | 'addon'; item_name: string; amount: number; amountDisplay: string;
  status: 'created' | 'paid' | 'failed' | 'refunded'; method: string | null; failure_reason: string | null;
  refund_amount: number; order_id: string | null; payment_ref: string | null;
  created_at: string; paid_at: string | null; refunded_at: string | null;
}
interface UserAddon { id: string; addon_id: string; name: string; grants: Record<string, number>; status: string; starts_at: string; expires_at: string; current: boolean; gifted: boolean }
interface Billing {
  plan: { id: string; name: string; price: number };
  active: boolean; expiresAt: string | null; daysLeft: number | null; inGrace: boolean; graceEndsAt: string | null;
  limits: Record<string, number>; bonus: Record<string, number>;
  addons: UserAddon[]; transactions: Txn[];
}

const GRANT_LABEL: Record<string, string> = {
  artifacts: 'artifacts', published: 'published sites', diagrams: 'diagrams', images: 'images',
  imageMB: 'MB image storage', fileMB: 'MB file storage', collaborators: 'collaborators',
  notebooks: 'notebooks', apiTokens: 'API tokens', aiPerDay: 'AI generations/day',
};
const grantText = (g: Record<string, number>) =>
  Object.entries(g).map(([k, v]) => `+${v.toLocaleString('en-IN')} ${GRANT_LABEL[k] || k}`).join(' · ');
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const dateTime = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const STATUS: Record<Txn['status'], { label: string; cls: string }> = {
  paid:     { label: 'Paid',          cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  created:  { label: 'Not completed', cls: 'bg-secondary text-muted-foreground' },
  failed:   { label: 'Failed',        cls: 'bg-destructive/15 text-destructive' },
  refunded: { label: 'Refunded',      cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
};

function StatusPill({ status }: { status: Txn['status'] }) {
  const s = STATUS[status] || STATUS.created;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>;
}

function BillingSkeleton() {
  return (
    <div className="mt-8 space-y-4" aria-busy="true" aria-label="Loading billing">
      {[0, 1, 2].map(i => <div key={i} className="h-28 animate-pulse rounded-2xl bg-secondary/60" style={{ animationDelay: `${i * 120}ms` }} />)}
    </div>
  );
}

function BillingPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const addons = useAddons(!!user);

  useEffect(() => { document.title = 'Billing — Biswa Artifacts'; }, []);
  useEffect(() => { if (!loading && !user) void navigate({ to: '/login' }); }, [loading, user, navigate]);

  const load = useCallback(async () => {
    const res = await fetch('/api/subscriptions/billing', { credentials: 'include' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Could not load billing.');
    setData(json as Billing);
  }, []);

  useEffect(() => {
    if (!user) return;
    void load().catch(e => setError(e.message));
    const onChange = () => { void load().catch(() => {}); };
    window.addEventListener(BILLING_CHANGED, onChange);
    return () => window.removeEventListener(BILLING_CHANGED, onChange);
  }, [user, load]);

  const buy = async (addon: Addon) => {
    setBusy(addon.id); setError(''); setNotice('');
    try {
      const done = await startCheckout({ addonId: addon.id }, { name: user?.full_name, email: user?.email });
      if (done) setNotice(`${done.itemName} is active. Your new limits apply now.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Payment failed. Please retry.'); }
    finally { setBusy(null); void load().catch(() => {}); }
  };

  const current = data?.addons.filter(a => a.current) ?? [];
  const past = data?.addons.filter(a => !a.current) ?? [];
  const soon = data?.daysLeft != null && data.daysLeft <= 7;

  return (
    <StudioShell view="billing">
      <h1 className="font-display text-3xl font-semibold sm:text-4xl">Billing</h1>
      <p className="mt-2 text-sm text-muted-foreground">Your plan, add-ons and every payment you have made.</p>

      {error && <p role="alert" className="mt-6 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"><AlertCircle size={16} /> {error}</p>}
      {notice && <p role="status" className="mt-6 flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-accent"><Check size={16} /> {notice}</p>}

      {!data ? <BillingSkeleton /> : (
        <div className="mt-8 space-y-8">
          {/* Plan */}
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Current plan</p>
                <p className="mt-1 flex items-center gap-2 font-display text-2xl font-semibold">
                  <Crown size={20} className={data.active ? 'text-accent' : 'text-muted-foreground'} /> {data.plan.name}
                </p>
                {data.inGrace ? (
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-amber-600 dark:text-amber-400">
                    <CalendarClock size={14} /> Ended {date(data.expiresAt)} · grace period until {date(data.graceEndsAt)}
                  </p>
                ) : data.active ? (
                  <p className={`mt-1 flex items-center gap-1.5 text-sm ${soon ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                    <CalendarClock size={14} /> Ends {date(data.expiresAt)} · {data.daysLeft} day{data.daysLeft === 1 ? '' : 's'} left
                  </p>
                ) : <p className="mt-1 text-sm text-muted-foreground">Free forever. Upgrade or add an add-on when you need more.</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {data.active && addons.some(a => a.kind === 'extension') && (
                  <Button variant="outline" disabled={busy !== null} onClick={() => void buy(addons.find(a => a.kind === 'extension')!)}>
                    {busy && addons.find(a => a.id === busy)?.kind === 'extension' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Extend 7 days
                  </Button>
                )}
                <Button onClick={() => void navigate({ to: '/pricing' })}>{data.active ? 'Renew or change plan' : 'Upgrade plan'}</Button>
              </div>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              Plans don’t renew automatically. We email you 7, 3 and 1 day before yours ends. After it ends you get a 5-day grace period;
              then sites above the free limit go offline, and extra artifacts are archived 10 days later (kept for 90 days, restored when you renew).
            </p>
            <div className="mt-3"><ExportButton /></div>
          </section>

          {/* Add-ons */}
          <section>
            <h2 className="font-display text-xl font-semibold">Add-ons</h2>
            {current.length > 0 ? (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {current.map(a => (
                  <li key={a.id} className="rounded-xl border border-accent/30 bg-accent/5 p-4">
                    <p className="flex items-center gap-2 font-medium"><Sparkles size={16} className="text-accent" /> {a.name}{a.gifted && <span className="rounded bg-secondary px-1.5 text-[10px] uppercase">gift</span>}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{grantText(a.grants)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Active until {date(a.expires_at)}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-muted-foreground">No active add-ons.</p>}

            <h3 className="mt-6 text-sm font-medium text-muted-foreground">Buy an add-on</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {addons.filter(a => a.kind === 'quota').map(a => (
                <div key={a.id} className="flex flex-col rounded-xl border border-border bg-card p-4">
                  <p className="font-medium">{a.name}</p>
                  <p className="mt-1 flex-1 text-sm text-muted-foreground">{a.description}</p>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="font-display text-lg font-semibold">{rupees(a.price)}<span className="text-xs font-normal text-muted-foreground"> / {a.days} days</span></span>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void buy(a)}>
                      {busy === a.id ? <Loader2 size={14} className="animate-spin" /> : 'Buy'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            {past.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-muted-foreground">Past add-ons ({past.length})</summary>
                <ul className="mt-2 space-y-1 text-muted-foreground">
                  {past.map(a => <li key={a.id}>{a.name} · {a.status === 'active' ? 'ended' : a.status} {date(a.expires_at)}</li>)}
                </ul>
              </details>
            )}
          </section>

          {/* Transactions */}
          <section>
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Receipt size={18} /> Transactions</h2>
            {data.transactions.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No payments yet. <Link to="/pricing" className="text-accent underline">See plans</Link></p>
            ) : (
              <>
                {/* Phone: cards */}
                <ul className="mt-3 space-y-2 md:hidden">
                  {data.transactions.map(t => (
                    <li key={t.id} className="rounded-xl border border-border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium">{t.item_name}</p>
                        <p className="font-display font-semibold">{t.amountDisplay}</p>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <StatusPill status={t.status} /> {dateTime(t.created_at)} {t.method && `· ${t.method}`}
                      </div>
                      {t.failure_reason && t.status === 'failed' && <p className="mt-1 text-xs text-destructive">{t.failure_reason}</p>}
                      {t.payment_ref && <p className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{t.payment_ref}</p>}
                    </li>
                  ))}
                </ul>
                {/* Desktop: table */}
                <div className="mt-3 hidden overflow-x-auto rounded-xl border border-border md:block">
                  <table className="w-full text-sm">
                    <thead className="bg-secondary/50 text-left text-muted-foreground">
                      <tr><th className="p-3 font-medium">Date</th><th className="p-3 font-medium">Item</th><th className="p-3 font-medium">Amount</th><th className="p-3 font-medium">Status</th><th className="p-3 font-medium">Method</th><th className="p-3 font-medium">Reference</th></tr>
                    </thead>
                    <tbody>
                      {data.transactions.map(t => (
                        <tr key={t.id} className="border-t border-border/60 align-top">
                          <td className="whitespace-nowrap p-3">{dateTime(t.created_at)}</td>
                          <td className="p-3">{t.item_name}{t.status === 'failed' && t.failure_reason && <span className="block text-xs text-destructive">{t.failure_reason}</span>}</td>
                          <td className="whitespace-nowrap p-3 font-medium">{t.amountDisplay}{t.refund_amount > 0 && <span className="block text-xs text-amber-600">−{rupees(t.refund_amount)} refunded</span>}</td>
                          <td className="p-3"><StatusPill status={t.status} /></td>
                          <td className="p-3 capitalize text-muted-foreground">{t.method || '—'}</td>
                          <td className="p-3 font-mono text-xs text-muted-foreground">{t.payment_ref || t.order_id || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <PaymentRecovery onRecovered={() => { void load().catch(() => {}); }} />
        </div>
      )}
    </StudioShell>
  );
}
