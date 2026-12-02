import { useEffect, useState } from 'react';
import { Eye, X } from 'lucide-react';
import { BrandLoader } from '@/components/loading/BrandLoader';

export interface SiteTotals { id: string; views: number; visitors: number; today: number }
interface Daily { days: number; totals: { views: number; visitors: number }; daily: { day: string; views: number; visitors: number }[] }

const compact = (n: number) => n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

/** "123 views" pill on a published card; opens the 30-day chart. */
export function ViewsBadge({ id, name, stats }: { id: string; name: string; stats?: SiteTotals }) {
  const [open, setOpen] = useState(false);
  const views = stats?.views ?? 0;
  return (
    <>
      <button type="button" onClick={e => { e.stopPropagation(); setOpen(true); }}
        className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
        title="Views in the last 30 days (bots excluded)">
        <Eye size={10} /> {compact(views)} view{views === 1 ? '' : 's'}
      </button>
      {open && <StatsDialog id={id} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function StatsDialog({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [data, setData] = useState<Daily | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch(`/api/artifacts/${id}/stats?days=30`, { credentials: 'include' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not load'); setData(j); })
      .catch(e => setError(e instanceof Error ? e.message : 'Could not load'));
  }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const max = Math.max(1, ...(data?.daily.map(d => d.views) ?? [1]));
  return (
    <div role="dialog" aria-modal="true" aria-label={`Visitors for ${name}`} onClick={e => { e.stopPropagation(); onClose(); }}
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <div onClick={e => e.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate font-display text-lg font-semibold">{name}</h3>
            <p className="text-xs text-muted-foreground">Last 30 days · bots excluded</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-secondary"><X size={16} /></button>
        </div>
        {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : !data ? <BrandLoader className="py-10" messages={['Counting views…']} /> : (
          <>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-secondary/60 p-3"><p className="text-xs text-muted-foreground">Page views</p><p className="font-display text-2xl font-semibold tabular-nums">{data.totals.views.toLocaleString('en-IN')}</p></div>
              <div className="rounded-xl bg-secondary/60 p-3"><p className="text-xs text-muted-foreground">Visitors (per day)</p><p className="font-display text-2xl font-semibold tabular-nums">{data.totals.visitors.toLocaleString('en-IN')}</p></div>
            </div>
            <div className="mt-5 flex h-32 items-end gap-[3px]" role="img" aria-label="Views per day">
              {data.daily.map(d => (
                <div key={d.day} className="flex h-full min-w-0 flex-1 items-end" title={`${d.day}: ${d.views} views`}>
                  <div className="w-full rounded-t-sm bg-accent/80 hover:bg-accent" style={{ height: `${(d.views / max) * 100}%`, minHeight: d.views ? 2 : 0 }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{data.daily[0]?.day}</span><span>Today</span></div>
            <p className="mt-4 text-xs text-muted-foreground">You see totals only. Visitors aren't identified to site owners.</p>
          </>
        )}
      </div>
    </div>
  );
}
