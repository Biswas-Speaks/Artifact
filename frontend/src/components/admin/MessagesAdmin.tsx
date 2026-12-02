import { useCallback, useEffect, useState } from 'react';
import { Check, Mail, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandLoader } from '@/components/loading/BrandLoader';

interface Message {
  id: string; name: string; email: string; topic: string; topicLabel: string; message: string;
  status: 'new' | 'handled'; created_at: string; handled_at: string | null; username: string | null;
}

const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Admin inbox for the public contact form. */
export function MessagesAdmin() {
  const [filter, setFilter] = useState<'new' | 'handled' | ''>('new');
  const [rows, setRows] = useState<Message[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const res = await fetch(`/api/admin/contact${filter ? `?status=${filter}` : ''}`, { credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Could not load messages'); setRows([]); return; }
    setRows(data.messages);
  }, [filter]);

  useEffect(() => { setRows(null); void load(); }, [load]);

  const mark = async (id: string, status: 'new' | 'handled') => {
    const res = await fetch(`/api/admin/contact/${id}`, {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
    });
    if (res.ok) setRows(prev => (prev ?? []).filter(m => filter === '' || m.id !== id).map(m => (m.id === id ? { ...m, status } : m)));
  };

  return (
    <section className="my-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['new', 'handled', ''] as const).map(f => (
          <button key={f || 'all'} onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-xs ${filter === f ? 'border-accent bg-accent/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
            {f === 'new' ? 'New' : f === 'handled' ? 'Handled' : 'All'}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {rows === null ? <BrandLoader className="py-10" messages={['Loading messages…']} />
        : rows.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No messages here.</p>
        : rows.map(m => (
          <article key={m.id} className="rounded-xl border border-border bg-card p-4">
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">{m.name} <span className="text-sm font-normal text-muted-foreground">&lt;{m.email}&gt;</span>
                  {m.username && <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">@{m.username}</span>}</p>
                <p className="text-xs text-muted-foreground">{m.topicLabel} · {when(m.created_at)} · Ref {m.id.slice(0, 8).toUpperCase()}</p>
              </div>
              <div className="flex gap-2">
                <a className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs hover:bg-secondary"
                  href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(`Re: ${m.topicLabel} (Ref ${m.id.slice(0, 8).toUpperCase()})`)}`}>
                  <Mail size={13} /> Reply
                </a>
                {m.status === 'new'
                  ? <Button size="sm" variant="outline" onClick={() => void mark(m.id, 'handled')}><Check size={13} /> Handled</Button>
                  : <Button size="sm" variant="ghost" onClick={() => void mark(m.id, 'new')}><RotateCcw size={13} /> Reopen</Button>}
              </div>
            </header>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm">{m.message}</p>
          </article>
        ))}
    </section>
  );
}
