import { useCallback, useEffect, useState } from 'react';
import { Loader2, Play, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ArchivedRow { id: string; name: string; subdomain: string | null; reason: string; archived_at: string; purge_after: string; versions: number; username: string; email: string }
interface EventRow { id: number; action: string; artifact_name: string | null; detail: Record<string, unknown>; created_at: string; username: string | null; actor: string | null }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;
}
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const daysLeft = (d: string) => Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 86400000));
const ACTION_STYLE: Record<string, string> = {
  unpublished: 'text-amber-600', archived: 'text-orange-600', purged: 'text-destructive',
  restored: 'text-emerald-600', republished: 'text-emerald-600', archive_scheduled: 'text-muted-foreground',
};
const input = 'rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus:border-accent';

export function ArchiveAdmin() {
  const [rows, setRows] = useState<ArchivedRow[] | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const qs = term ? `?q=${encodeURIComponent(term)}` : '';
    const [a, e] = await Promise.all([
      call<{ archived: ArchivedRow[] }>(`/api/admin/archive${qs}`),
      call<{ events: EventRow[] }>(`/api/admin/lifecycle/events${qs}`),
    ]);
    setRows(a.archived); setEvents(e.events);
  }, [term]);
  useEffect(() => { void load().catch(e => setMsg(e.message)); }, [load]);

  const act = async (key: string, fn: () => Promise<string>) => {
    setBusy(key); setMsg('');
    try { setMsg(await fn()); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed'); }
    finally { setBusy(null); }
  };

  return (
    <div className="my-6 space-y-10">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Archive</h2>
            <p className="text-sm text-muted-foreground">Artifacts archived after a plan ended. Recover puts one back for its owner (and it is never auto-archived again).</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input className={input + ' w-56'} placeholder="User, email or artifact" defaultValue={term}
              onKeyDown={e => { if (e.key === 'Enter') setTerm((e.target as HTMLInputElement).value.trim()); }} aria-label="Search archive" />
            <Button size="sm" variant="outline" onClick={() => void load().catch(e => setMsg(e.message))}><RefreshCw size={14} /></Button>
            <Button size="sm" disabled={busy !== null} onClick={() => void act('run', async () => {
              const { summary } = await call<{ summary: Record<string, number> }>('/api/admin/lifecycle/run', { method: 'POST' });
              return summary.skipped ? 'Another run is in progress.' : `Run complete: ${Object.entries(summary).map(([k, v]) => `${k} ${v}`).join(', ')}`;
            })}>{busy === 'run' ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Run lifecycle now</Button>
          </div>
        </div>
        {msg && <p role="status" className="mt-3 rounded-md bg-secondary px-3 py-2 text-sm">{msg}</p>}
        {!rows ? <div className="mt-4 h-24 animate-pulse rounded-xl bg-secondary/60" /> : rows.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">Nothing archived.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-secondary/50 text-left text-muted-foreground">
                <tr><th className="p-3 font-medium">Artifact</th><th className="p-3 font-medium">Owner</th><th className="p-3 font-medium">Archived</th><th className="p-3 font-medium">Deleted in</th><th className="p-3" /></tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className="border-t border-border/60 align-top">
                    <td className="p-3">{r.name}<span className="block text-xs text-muted-foreground">{r.subdomain || 'no subdomain'} · {r.versions} versions</span></td>
                    <td className="p-3">{r.username}<span className="block text-xs text-muted-foreground">{r.email}</span></td>
                    <td className="whitespace-nowrap p-3">{when(r.archived_at)}</td>
                    <td className="whitespace-nowrap p-3">{daysLeft(r.purge_after)} days</td>
                    <td className="p-3">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void act(r.id, async () => {
                          const d = await call<{ subdomainLost: boolean }>(`/api/admin/archive/${r.id}/recover`, { method: 'POST' });
                          return `Recovered "${r.name}"${d.subdomainLost ? ' (its old address was taken; it is now a draft)' : ''}.`;
                        })}>{busy === r.id ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Recover</Button>
                        <Button size="sm" variant="ghost" className="text-destructive" disabled={busy !== null} onClick={() => {
                          if (!window.confirm(`Delete "${r.name}" permanently? This cannot be undone.`)) return;
                          void act(r.id, async () => { await call(`/api/admin/archive/${r.id}`, { method: 'DELETE' }); return `Deleted "${r.name}".`; });
                        }}><Trash2 size={14} /> Delete now</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="font-display text-xl font-semibold">Lifecycle log</h2>
        <p className="text-sm text-muted-foreground">Every automatic and admin change: offline, archived, restored, deleted.</p>
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border text-sm">
          {events.length === 0 && <li className="p-3 text-muted-foreground">No events yet.</li>}
          {events.map(e => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3">
              <span className="whitespace-nowrap text-xs text-muted-foreground">{when(e.created_at)}</span>
              <span className={`font-medium ${ACTION_STYLE[e.action] || ''}`}>{e.action.replace('_', ' ')}</span>
              <span>{e.artifact_name || ''}</span>
              <span className="text-muted-foreground">{e.username ? `· ${e.username}` : ''}{e.actor ? ` · by ${e.actor}` : ' · automatic'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
