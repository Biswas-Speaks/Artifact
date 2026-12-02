import { useEffect, useState } from 'react';
import { useRouter } from '@tanstack/react-router';
import { ArrowUpRight, Check, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { LIMIT_EVENT, appPath, type LimitEventDetail } from '@/lib/limits';
import { rupees, startCheckout } from '@/lib/checkout';
import { useAddons, type Addon } from './useAddons';

const fmt = (n: number, unit: string) => (unit === 'MB' && n >= 1024 ? `${+(n / 1024).toFixed(1)} GB` : `${n.toLocaleString('en-IN')}${unit ? ' ' + unit : ''}`);

/** Animated gauge: a full ring with boxes stacked up against the top. */
function LimitArt({ pct }: { pct: number }) {
  const offset = 260 - (260 * Math.min(100, pct)) / 100;
  return (
    <svg viewBox="0 0 160 120" className="mx-auto h-28 w-36" aria-hidden="true">
      <defs>
        <linearGradient id="limit-g" x1="0" x2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <circle cx="80" cy="62" r="41" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="10" />
      <circle cx="80" cy="62" r="41" fill="none" stroke="url(#limit-g)" strokeWidth="10" strokeLinecap="round"
        className="limit-gauge-fill" transform="rotate(-90 80 62)" style={{ ['--limit-offset' as string]: offset }} />
      <g>
        <rect className="limit-box" x="62" y="66" width="16" height="16" rx="3" fill="var(--accent)" fillOpacity=".85" />
        <rect className="limit-box" x="81" y="66" width="16" height="16" rx="3" fill="#f59e0b" fillOpacity=".85" />
        <rect className="limit-box" x="71" y="48" width="16" height="16" rx="3" fill="var(--accent)" fillOpacity=".55" />
      </g>
      <g className="limit-arrow" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M80 40 L80 26 M73 33 L80 26 L87 33" />
      </g>
      <path className="limit-spark" d="M132 26 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill="#f59e0b" />
      <path className="limit-spark" d="M26 82 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="var(--accent)" />
    </svg>
  );
}

export function LimitReachedDialog() {
  const { user } = useAuth();
  const router = useRouter();
  const go = (path: string) => { setDetail(null); router.history.push(path); };
  const [detail, setDetail] = useState<LimitEventDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [bought, setBought] = useState('');
  const addons = useAddons(!!detail);

  useEffect(() => {
    const onLimit = (e: Event) => {
      setDetail((e as CustomEvent<LimitEventDetail>).detail);
      setError(''); setBought(''); setBusy(null);
    };
    window.addEventListener(LIMIT_EVENT, onLimit);
    return () => window.removeEventListener(LIMIT_EVENT, onLimit);
  }, []);

  if (!detail) return null;
  const { limit } = detail;
  const pct = limit.max > 0 ? Math.round((limit.used / limit.max) * 100) : 100;
  const suggested = limit.addons.map(id => addons.find(a => a.id === id)).filter((a): a is Addon => !!a);
  const manage = appPath(limit.manageUrl);
  const upgrade = appPath(limit.upgradeUrl) || '/pricing';

  const buy = async (addon: Addon) => {
    setBusy(addon.id); setError('');
    try {
      const done = await startCheckout({ addonId: addon.id }, { name: user?.full_name, email: user?.email });
      if (done) setBought(done.itemName);
    } catch (e) { setError(e instanceof Error ? e.message : 'Payment failed. Please retry.'); }
    finally { setBusy(null); }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) setDetail(null); }}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl p-5 sm:p-6">
        {bought ? (
          <div className="py-2 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent"><Check size={28} /></div>
            <DialogTitle className="mt-4 font-display text-xl">{bought} is active</DialogTitle>
            <DialogDescription className="mt-2">Your new limits apply right away. Try your action again.</DialogDescription>
            <Button className="mt-5 w-full" onClick={() => setDetail(null)}>Continue</Button>
          </div>
        ) : (
          <>
            <LimitArt pct={pct} />
            <DialogTitle className="text-center font-display text-xl">Limit reached</DialogTitle>
            <DialogDescription className="text-center">{detail.message}</DialogDescription>

            <div className="mt-2">
              <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                <span className="capitalize">{limit.label}</span>
                <span>{fmt(limit.used, limit.unit)} / {fmt(limit.max, limit.unit)}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}>
                <div className="limit-bar h-full rounded-full bg-gradient-to-r from-accent to-amber-500" style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
            </div>

            {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

            {suggested.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Quick add-on</p>
                {suggested.map(a => (
                  <button key={a.id} type="button" disabled={busy !== null} onClick={() => void buy(a)}
                    className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left transition hover:border-accent hover:bg-accent/5 disabled:opacity-60">
                    <Sparkles size={18} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{a.name}</span>
                      <span className="block text-xs text-muted-foreground">{a.description}</span>
                    </span>
                    <span className="shrink-0 font-display font-semibold">
                      {busy === a.id ? <Loader2 size={16} className="animate-spin" /> : a.kind === 'extension' ? a.priceDisplay : rupees(a.price)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="flex-1" disabled={busy !== null} onClick={() => go(upgrade)}>Upgrade plan <ArrowUpRight size={14} /></Button>
              {manage && (
                <Button variant="outline" className="flex-1" disabled={busy !== null} onClick={() => go(manage)}>
                  <Trash2 size={14} /> Free up space
                </Button>
              )}
            </div>
            {!user && <p className="text-center text-xs text-muted-foreground">Sign in to buy add-ons.</p>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
