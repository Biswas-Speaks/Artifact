import { useCallback, useEffect, useState } from 'react';
import { Loader2, LogOut, UserPlus, X } from 'lucide-react';
import { request, errorMessage } from '@/lib/api';
import { Avatar } from '@/components/profile/Avatar';
import { Button } from '@/components/ui/button';

export type NoteRole = 'owner' | 'editor' | 'commenter' | 'viewer';
type Person = { id: string; username: string; full_name?: string | null; avatar_version?: number; email?: string | null };
type Member = Person & { role: Exclude<NoteRole, 'owner'>; created_at: string };
type MembersResponse = { owner: Person; members: Member[]; role: NoteRole; limit: number | null };

export const ROLE_LABEL: Record<NoteRole, string> = { owner: 'Owner', editor: 'Can edit', commenter: 'Can comment', viewer: 'Can view' };
const ROLE_HELP: Record<Exclude<NoteRole, 'owner'>, string> = {
  viewer: 'Read the notebook and its comments',
  commenter: 'Read and add comments',
  editor: 'Edit the text and resolve comments',
};
const field = 'rounded-lg border border-input bg-background px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 sm:text-sm';

/**
 * Who can open a notebook. The owner invites by email or username and picks a
 * role; everyone else sees the list and can leave.
 */
export function ShareDialog({ notebookId, title, myId, onClose, onLeft, onChanged }: {
  notebookId: string; title: string; myId: string;
  onClose: () => void; onLeft: () => void; onChanged?: (members: number) => void;
}) {
  const [data, setData] = useState<MembersResponse | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [role, setRole] = useState<Exclude<NoteRole, 'owner'>>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await request<MembersResponse>(`/api/notes/notebooks/${notebookId}/members`);
      setData(d); onChanged?.(d.members.length);
    } catch (e) { setError(errorMessage(e)); }
  }, [notebookId, onChanged]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const isOwner = data?.role === 'owner';
  const full = data && data.limit !== null && data.members.length >= data.limit;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Share ${title}`} onClick={e => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold">Share notebook</h2>
            <p className="truncate text-sm text-muted-foreground">{title}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-secondary"><X size={16} /></button>
        </div>

        {isOwner && (
          <form className="mt-4 space-y-2" onSubmit={e => { e.preventDefault(); void act(async () => {
            const r = await request<{ member: Member }>(`/api/notes/notebooks/${notebookId}/members`, { method: 'POST', body: JSON.stringify({ identifier: identifier.trim(), role }) });
            setIdentifier(''); setNotice(`${r.member.full_name || r.member.username} can now ${ROLE_LABEL[role].replace('Can ', '').toLowerCase()} this notebook.`);
            await load();
          }); }}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input required value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="Email or username" aria-label="Email or username"
                autoComplete="off" className={`${field} min-w-0 flex-1`} disabled={!!full} />
              <select value={role} onChange={e => setRole(e.target.value as typeof role)} aria-label="Access" className={field}>
                {(['viewer', 'commenter', 'editor'] as const).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
              <Button type="submit" disabled={busy || !identifier.trim() || !!full}>{busy ? <Loader2 className="animate-spin" /> : <UserPlus size={14} />} Invite</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {ROLE_HELP[role]}. They need a Biswa Artifacts account and get an email.
              {data?.limit !== null && data?.limit !== undefined && ` ${data.members.length} of ${data.limit} people on your plan.`}
            </p>
          </form>
        )}

        {error && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}

        {!data ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-muted-foreground" /></div> : (
          <ul className="mt-4 divide-y divide-border">
            <li className="flex items-center gap-3 py-2.5">
              <Avatar user={data.owner} size={32} />
              <PersonName person={data.owner} me={data.owner.id === myId} />
              <span className="ml-auto text-xs text-muted-foreground">Owner</span>
            </li>
            {data.members.map(m => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Avatar user={m} size={32} />
                <PersonName person={m} me={m.id === myId} />
                <div className="ml-auto flex items-center gap-1">
                  {isOwner ? (
                    <>
                      <select value={m.role} aria-label={`Access for ${m.username}`} disabled={busy} className="rounded-md border border-input bg-background px-2 py-1 text-xs"
                        onChange={e => { const next = e.target.value; void act(async () => {
                          await request(`/api/notes/notebooks/${notebookId}/members/${m.id}`, { method: 'PATCH', body: JSON.stringify({ role: next }) });
                          await load();
                        }); }}>
                        {(['viewer', 'commenter', 'editor'] as const).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                      <button type="button" aria-label={`Remove ${m.username}`} disabled={busy} className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-destructive"
                        onClick={() => { if (!window.confirm(`Remove ${m.full_name || m.username}? They lose access straight away.`)) return; void act(async () => {
                          await request(`/api/notes/notebooks/${notebookId}/members/${m.id}`, { method: 'DELETE' });
                          await load();
                        }); }}><X size={14} /></button>
                    </>
                  ) : <span className="text-xs text-muted-foreground">{ROLE_LABEL[m.role]}</span>}
                </div>
              </li>
            ))}
            {!data.members.length && <li className="py-4 text-center text-sm text-muted-foreground">Only you can open this notebook.</li>}
          </ul>
        )}

        {data && !isOwner && (
          <Button variant="outline" className="mt-4 w-full" disabled={busy}
            onClick={() => { if (!window.confirm('Leave this notebook? You will need a new invite to open it again.')) return; void act(async () => {
              await request(`/api/notes/notebooks/${notebookId}/members/${myId}`, { method: 'DELETE' });
              onLeft();
            }); }}>
            <LogOut size={14} /> Leave notebook
          </Button>
        )}
        <p className="mt-4 text-xs text-muted-foreground">Sharing is separate from publishing: a published notebook is readable by anyone with its public link, but only the people here can open the working copy.</p>
      </div>
    </div>
  );
}

function PersonName({ person, me }: { person: Person; me: boolean }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-medium">{person.full_name || person.username}{me && <span className="text-muted-foreground"> (you)</span>}</p>
      <p className="truncate text-xs text-muted-foreground">@{person.username}{person.email ? ` · ${person.email}` : ''}</p>
    </div>
  );
}
