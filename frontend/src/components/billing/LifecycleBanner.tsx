import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Archive, CloudOff, Download, Hourglass, Loader2, Pin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface Lifecycle {
  inGrace: boolean;
  planEndedAt: string | null;
  graceEndsAt: string | null;
  archiveAt: string | null;
  offlineSites: number;
  archived: { id: string; name: string; archived_at: string; purge_after: string }[];
}

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** "Download all my work" — a plain link so the browser handles the file. */
export function ExportButton({ variant = 'outline' as 'outline' | 'ghost' | 'default', label = 'Download all my work' }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button asChild variant={variant} size="sm">
      <a href="/api/export/all.zip" download onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 4000); }}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {label}
      </a>
    </Button>
  );
}

interface Item { id: string; name: string; status: string; keep_online: boolean; offline_by_plan: boolean; access_role: string; updated_at: string }

/** Pick which artifacts stay online / are never archived first. */
export function KeepDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setItems(null); setError('');
    fetch('/api/artifacts', { credentials: 'include' }).then(r => r.json())
      .then((d: { items?: Item[] }) => setItems((d.items || []).filter(i => i.access_role === 'owner')))
      .catch(() => setError('Could not load your artifacts.'));
  }, [open]);
  const toggle = async (item: Item) => {
    setSaving(item.id); setError('');
    try {
      const res = await fetch(`/api/artifacts/${item.id}/keep`, {
        method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keep: !item.keep_online }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not save');
      setItems(list => list?.map(i => (i.id === item.id ? { ...i, keep_online: !i.keep_online } : i)) ?? null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
    finally { setSaving(null); }
  };
  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[88vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl">
        <DialogTitle className="font-display text-xl">Choose what to keep</DialogTitle>
        <DialogDescription>
          Pinned artifacts stay online and are never archived first. Everything else follows “most recently edited stays”.
        </DialogDescription>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!items ? (
          <div className="space-y-2" aria-busy="true">{[0, 1, 2].map(i => <div key={i} className="h-12 animate-pulse rounded-lg bg-secondary/60" />)}</div>
        ) : items.length === 0 ? <p className="text-sm text-muted-foreground">You have no artifacts.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {items.map(item => (
              <li key={item.id} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.status === 'published' ? 'Online' : item.offline_by_plan ? 'Offline (plan ended)' : 'Draft'} · edited {day(item.updated_at)}
                  </p>
                </div>
                <Button size="sm" variant={item.keep_online ? 'default' : 'outline'} disabled={saving !== null} onClick={() => void toggle(item)}
                  aria-pressed={item.keep_online}>
                  {saving === item.id ? <Loader2 size={14} className="animate-spin" /> : <Pin size={14} />} {item.keep_online ? 'Pinned' : 'Pin'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button onClick={onClose}>Done</Button>
      </DialogContent>
    </Dialog>
  );
}

/** Shown at the top of every studio page while a plan is ending or has ended. */
export function LifecycleBanner({ lifecycle }: { lifecycle?: Lifecycle }) {
  const [keepOpen, setKeepOpen] = useState(false);
  if (!lifecycle) return null;
  const rows: { icon: React.ReactNode; text: React.ReactNode; keep?: boolean; exportBtn?: boolean }[] = [];
  if (lifecycle.inGrace && lifecycle.graceEndsAt) {
    rows.push({ icon: <Hourglass size={16} />, keep: true,
      text: <>Your plan ended{lifecycle.planEndedAt ? ` on ${day(lifecycle.planEndedAt)}` : ''}. Everything keeps working until <b>{day(lifecycle.graceEndsAt)}</b>; after that, sites above the free limit go offline.</> });
  }
  if (lifecycle.offlineSites > 0) {
    rows.push({ icon: <CloudOff size={16} />,
      text: <>{lifecycle.offlineSites} site{lifecycle.offlineSites === 1 ? ' is' : 's are'} offline because your plan ended. Renew and {lifecycle.offlineSites === 1 ? 'it comes' : 'they come'} back automatically.</> });
  }
  if (lifecycle.archiveAt) {
    rows.push({ icon: <Archive size={16} />, keep: true, exportBtn: true,
      text: <>You have more artifacts than your plan allows. The extra ones will be archived on <b>{day(lifecycle.archiveAt)}</b>.</> });
  }
  if (lifecycle.archived.length > 0) {
    const first = lifecycle.archived.reduce((m, a) => (a.purge_after < m ? a.purge_after : m), lifecycle.archived[0].purge_after);
    rows.push({ icon: <Archive size={16} />,
      text: <>{lifecycle.archived.length} artifact{lifecycle.archived.length === 1 ? ' is' : 's are'} archived. Renew to restore {lifecycle.archived.length === 1 ? 'it' : 'them'} automatically, or contact us, before <b>{day(first)}</b>.</> });
  }
  if (!rows.length) return null;
  return (
    <div role="status" className="mb-6 overflow-hidden rounded-2xl border border-amber-500/40 bg-amber-500/10">
      {rows.map((r, i) => (
        <div key={i} className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center ${i ? 'border-t border-amber-500/20' : ''}`}>
          <p className="flex flex-1 items-start gap-2 text-sm"><span className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400">{r.icon}</span><span>{r.text}</span></p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm"><Link to="/pricing">Renew</Link></Button>
            {r.keep && <Button size="sm" variant="outline" onClick={() => setKeepOpen(true)}><Pin size={14} /> Choose what to keep</Button>}
            {r.exportBtn && <ExportButton />}
          </div>
        </div>
      ))}
      <KeepDialog open={keepOpen} onClose={() => setKeepOpen(false)} />
    </div>
  );
}
