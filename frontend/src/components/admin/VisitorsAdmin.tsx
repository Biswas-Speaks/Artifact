import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, Download, Eye, Globe2, RefreshCw, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandLoader } from '@/components/loading/BrandLoader';

interface Row { label: string | null; views: number; visitors?: number }
interface Summary {
  filters: { from: string; to: string; bots: string };
  totals: { views: number; visitors: number; bots: number; humans: number };
  daily: { day: string; views: number; visitors: number }[];
  top: Record<'countries' | 'cities' | 'referrers' | 'browsers' | 'os' | 'devices' | 'sites' | 'pages' | 'bots' | 'utm', Row[]>;
  ipRetentionDays: number;
}
interface Visit {
  id: string; created_at: string; site_kind: string; host: string; path: string; ip: string | null;
  country: string | null; region: string | null; city: string | null; browser: string; os: string; device: string;
  is_bot: boolean; bot_name: string | null; ref_host: string | null; ref_url: string | null; utm_source: string | null;
}

const IST = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const daysAgo = (n: number) => IST(new Date(Date.now() - n * 86_400_000));
const num = (n: number) => n.toLocaleString('en-IN');
const flag = (cc: string | null) => cc && /^[A-Z]{2}$/.test(cc)
  ? String.fromCodePoint(...[...cc].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : '';
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const input = 'h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus:border-accent';

function TopList({ title, rows, total, format = (r: Row) => r.label ?? '—' }: { title: string; rows: Row[]; total: number; format?: (r: Row) => string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">No data</p> : (
        <ul className="space-y-1.5">
          {rows.map((r, i) => {
            const pct = total ? Math.max(2, Math.round((r.views / total) * 100)) : 0;
            return (
              <li key={i} className="relative overflow-hidden rounded-md px-2 py-1 text-xs">
                <span className="absolute inset-y-0 left-0 rounded-md bg-accent/12" style={{ width: `${pct}%` }} aria-hidden="true" />
                <span className="relative flex justify-between gap-3">
                  <span className="truncate" title={format(r)}>{format(r)}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{num(r.views)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DailyChart({ daily }: { daily: Summary['daily'] }) {
  const max = Math.max(1, ...daily.map(d => d.views));
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between text-sm">
        <h3 className="font-semibold">Views per day</h3>
        <span className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-accent" /> Views</span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-accent/35" /> Visitors</span>
        </span>
      </div>
      <div className="flex h-40 items-end gap-[2px]" role="img" aria-label={`Daily views from ${daily[0]?.day} to ${daily[daily.length - 1]?.day}`}>
        {daily.map(d => (
          <div key={d.day} className="group relative flex h-full min-w-0 flex-1 items-end" title={`${d.day}: ${d.views} views, ${d.visitors} visitors`}>
            <div className="absolute bottom-0 w-full rounded-t-sm bg-accent/35" style={{ height: `${(d.visitors / max) * 100}%` }} />
            <div className="relative w-full rounded-t-sm bg-accent/85 group-hover:bg-accent" style={{ height: `${(d.views / max) * 100}%`, minHeight: d.views ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{daily[0]?.day}</span><span>{daily[daily.length - 1]?.day}</span></div>
    </div>
  );
}

export function VisitorsAdmin() {
  const [filters, setFilters] = useState({ from: daysAgo(6), to: daysAgo(0), site: '', kind: '', bots: 'exclude', country: '' });
  const [summary, setSummary] = useState<Summary | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) p.set(k, v); });
    return p.toString();
  }, [filters]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [s, r] = await Promise.all([
        fetch(`/api/admin/visitors/summary?${qs}`, { credentials: 'include' }),
        fetch(`/api/admin/visitors/recent?${qs}`, { credentials: 'include' }),
      ]);
      const sj = await s.json(), rj = await r.json();
      if (!s.ok) throw new Error(sj.error || 'Could not load visitors');
      setSummary(sj); setVisits(rj.visits || []); setNext(rj.next ?? null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load visitors'); }
    finally { setLoading(false); }
  }, [qs]);

  useEffect(() => { void load(); }, [load]);

  const more = async () => {
    if (!next) return;
    const r = await fetch(`/api/admin/visitors/recent?${qs}&before=${next}`, { credentials: 'include' });
    const j = await r.json();
    if (r.ok) { setVisits(v => [...v, ...j.visits]); setNext(j.next ?? null); }
  };

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilters(f => ({ ...f, [k]: e.target.value }));
  const preset = (days: number) => setFilters(f => ({ ...f, from: daysAgo(days - 1), to: daysAgo(0) }));
  const total = summary?.totals.views ?? 0;
  const allAgents = (summary?.totals.bots ?? 0) + (summary?.totals.humans ?? 0);

  return (
    <section className="my-4 space-y-5">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-card p-3">
        <div className="flex gap-1">
          {[1, 7, 30, 90].map(d => <button key={d} onClick={() => preset(d)} className="h-9 rounded-md border border-border px-2.5 text-xs hover:bg-secondary">{d === 1 ? 'Today' : `${d}d`}</button>)}
        </div>
        <label className="text-xs text-muted-foreground">From<br /><input type="date" value={filters.from} onChange={set('from')} className={input} /></label>
        <label className="text-xs text-muted-foreground">To<br /><input type="date" value={filters.to} onChange={set('to')} className={input} /></label>
        <label className="text-xs text-muted-foreground">Site<br /><input value={filters.site} onChange={set('site')} placeholder="subdomain or host" className={`${input} w-40`} /></label>
        <label className="text-xs text-muted-foreground">Kind<br />
          <select value={filters.kind} onChange={set('kind')} className={input}>
            <option value="">All</option><option value="artifact">Sites</option><option value="notebook">Notebooks</option><option value="app">Main app</option>
          </select></label>
        <label className="text-xs text-muted-foreground">Bots<br />
          <select value={filters.bots} onChange={set('bots')} className={input}>
            <option value="exclude">Hide bots</option><option value="include">Include bots</option><option value="only">Only bots</option>
          </select></label>
        <label className="text-xs text-muted-foreground">Country<br /><input value={filters.country} onChange={set('country')} maxLength={3} placeholder="IN" className={`${input} w-16 uppercase`} /></label>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh</Button>
          <a href={`/api/admin/visitors/export.csv?${qs}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-foreground px-3 text-xs font-medium text-background hover:opacity-85"><Download size={14} /> CSV</a>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!summary ? <BrandLoader className="py-16" messages={['Counting visitors…', 'Almost there…']} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { icon: <Eye size={16} />, label: 'Page views', value: num(summary.totals.views) },
              { icon: <Users size={16} />, label: 'Visitors (per day)', value: num(summary.totals.visitors) },
              { icon: <Globe2 size={16} />, label: 'Countries', value: num(summary.top.countries.filter(c => c.label !== '??').length) },
              { icon: <Bot size={16} />, label: 'Bot traffic', value: allAgents ? `${Math.round((summary.totals.bots / allAgents) * 100)}%` : '0%' },
            ].map(c => (
              <div key={c.label} className="rounded-xl border border-border bg-card p-4">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">{c.icon} {c.label}</p>
                <p className="mt-1 font-display text-2xl font-semibold tabular-nums">{c.value}</p>
              </div>
            ))}
          </div>
          <DailyChart daily={summary.daily} />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <TopList title="Countries" rows={summary.top.countries} total={total} format={r => r.label === '??' ? 'Unknown' : `${flag(r.label)} ${r.label}`} />
            <TopList title="Cities" rows={summary.top.cities} total={total} />
            <TopList title="Referrers" rows={summary.top.referrers} total={total} />
            <TopList title="Sites" rows={summary.top.sites} total={total} />
            <TopList title="Pages" rows={summary.top.pages} total={total} />
            <TopList title="Browsers" rows={summary.top.browsers} total={total} />
            <TopList title="Operating systems" rows={summary.top.os} total={total} />
            <TopList title="Devices" rows={summary.top.devices} total={total} />
            <TopList title="Bots (all, ignores bot filter)" rows={summary.top.bots} total={summary.totals.bots} />
            {summary.top.utm.length > 0 && <TopList title="Campaigns (utm_source)" rows={summary.top.utm} total={total} />}
          </div>

          <div className="rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <h3 className="text-sm font-semibold">Recent visits</h3>
              <p className="text-xs text-muted-foreground">IP addresses are kept {summary.ipRetentionDays} days, then only the location remains. Visitors sending Do Not Track / GPC are counted without an IP.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-xs">
                <thead className="bg-secondary/50 text-muted-foreground">
                  <tr>{['Time', 'Site / page', 'IP', 'Location', 'Device', 'Referrer'].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {visits.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">No visits in this range.</td></tr>}
                  {visits.map(v => (
                    <tr key={v.id} className="border-t border-border align-top">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{when(v.created_at)}</td>
                      <td className="max-w-[260px] px-3 py-2"><span className="block truncate font-medium">{v.host}</span><span className="block truncate text-muted-foreground">{v.path}</span></td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono">{v.ip ?? <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-3 py-2">{flag(v.country)} {[v.city, v.region, v.country].filter(Boolean).join(', ') || <span className="text-muted-foreground">Unknown</span>}</td>
                      <td className="px-3 py-2">{v.is_bot
                        ? <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-400"><Bot size={11} /> {v.bot_name}</span>
                        : <>{v.browser} · {v.os} · <span className="capitalize">{v.device}</span></>}</td>
                      <td className="max-w-[220px] px-3 py-2"><span className="block truncate" title={v.ref_url ?? ''}>{v.ref_host ?? <span className="text-muted-foreground">Direct</span>}</span>
                        {v.utm_source && <span className="text-muted-foreground">utm: {v.utm_source}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {next && <div className="border-t border-border p-3 text-center"><Button size="sm" variant="outline" onClick={() => void more()}>Load more</Button></div>}
          </div>
        </>
      )}
    </section>
  );
}
