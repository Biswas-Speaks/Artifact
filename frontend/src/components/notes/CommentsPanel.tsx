import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CornerDownRight, Loader2, MessageSquarePlus, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import { request, errorMessage } from '@/lib/api';
import { Avatar } from '@/components/profile/Avatar';
import { Button } from '@/components/ui/button';
import type { NoteRole } from './ShareDialog';

export type NoteComment = {
  id: string; user_id: string | null; parent_id: string | null; body: string; quote: string | null; resolved: boolean;
  created_at: string; updated_at: string; username: string | null; full_name: string | null; avatar_version?: number;
};

const when = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};
const field = 'w-full rounded-lg border border-input bg-background px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 sm:text-sm';

/** The text the reader has selected inside the notebook, for quoting. */
export function selectedQuote(): string {
  const text = window.getSelection?.()?.toString().trim() ?? '';
  return text.replace(/\s+/g, ' ').slice(0, 500);
}

/**
 * Comment threads beside a notebook. Threads are one level deep. Viewers read;
 * commenters and editors write; authors, editors and the owner resolve.
 */
export function CommentsPanel({ notebookId, role, myId, draftQuote, onDraftUsed, onCount }: {
  notebookId: string; role: NoteRole; myId: string;
  draftQuote: string; onDraftUsed: () => void; onCount: (open: number) => void;
}) {
  const [comments, setComments] = useState<NoteComment[] | null>(null);
  const [error, setError] = useState('');
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [busy, setBusy] = useState(false);
  const canWrite = role !== 'viewer';
  const canModerate = role === 'owner' || role === 'editor';

  const load = useCallback(async () => {
    try {
      const r = await request<{ comments: NoteComment[] }>(`/api/notes/notebooks/${notebookId}/comments`);
      setComments(r.comments);
    } catch (e) { setError(errorMessage(e)); }
  }, [notebookId]);
  useEffect(() => { setComments(null); void load(); }, [load]);
  // Pick up other people's comments while the panel is open.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 20_000);
    return () => clearInterval(t);
  }, [load]);

  const threads = useMemo(() => {
    const top = (comments ?? []).filter(c => !c.parent_id);
    const replies = new Map<string, NoteComment[]>();
    for (const c of comments ?? []) if (c.parent_id) replies.set(c.parent_id, [...(replies.get(c.parent_id) ?? []), c]);
    return top.map(t => ({ ...t, replies: replies.get(t.id) ?? [] })).reverse();
  }, [comments]);
  const openCount = threads.filter(t => !t.resolved).length;
  useEffect(() => { if (comments) onCount(openCount); }, [comments, openCount, onCount]);
  const visible = threads.filter(t => showResolved || !t.resolved);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const post = (text: string, extra: Record<string, unknown>) => request(`/api/notes/notebooks/${notebookId}/comments`, { method: 'POST', body: JSON.stringify({ body: text.trim(), ...extra }) });
  const patch = (id: string, change: Record<string, unknown>) => request(`/api/notes/notebooks/${notebookId}/comments/${id}`, { method: 'PATCH', body: JSON.stringify(change) });
  const remove = (c: NoteComment) => {
    if (!window.confirm(c.parent_id ? 'Delete this reply?' : 'Delete this comment and its replies?')) return;
    void act(async () => { await request(`/api/notes/notebooks/${notebookId}/comments/${c.id}`, { method: 'DELETE' }); });
  };

  const renderComment = (c: NoteComment, isReply: boolean) => {
    const mine = c.user_id === myId;
    const name = c.full_name || c.username || 'Former member';
    return (
      <div className={`flex gap-2.5 ${isReply ? 'mt-3' : ''}`}>
        {c.user_id && c.username ? <Avatar user={{ id: c.user_id, username: c.username, full_name: c.full_name, avatar_version: c.avatar_version }} size={isReply ? 22 : 26} />
          : <span className="size-6 shrink-0 rounded-full bg-secondary" />}
        <div className="min-w-0 flex-1">
          <p className="text-xs"><b className="font-semibold">{name}</b> <span className="text-muted-foreground">· {when(c.created_at)}{c.updated_at !== c.created_at && !c.resolved ? ' · edited' : ''}</span></p>
          {editing?.id === c.id ? (
            <form className="mt-1 space-y-1.5" onSubmit={e => { e.preventDefault(); void act(async () => { await patch(c.id, { body: editing.body }); setEditing(null); }); }}>
              <textarea rows={3} maxLength={5000} value={editing.body} onChange={e => setEditing({ id: c.id, body: e.target.value })} className={field} aria-label="Edit comment" />
              <div className="flex gap-1.5"><Button size="sm" type="submit" disabled={busy || !editing.body.trim()}>Save</Button><Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)}>Cancel</Button></div>
            </form>
          ) : <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{c.body}</p>}
          {editing?.id !== c.id && (
            <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
              {mine && canWrite && <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setEditing({ id: c.id, body: c.body })}><Pencil size={11} /> Edit</button>}
              {(mine || role === 'owner') && <button type="button" className="inline-flex items-center gap-1 hover:text-destructive" onClick={() => remove(c)}><Trash2 size={11} /> Delete</button>}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside aria-label="Comments" className="space-y-4">
      {canWrite ? (
        <form className="space-y-2 rounded-xl border border-border p-3" onSubmit={e => { e.preventDefault(); void act(async () => {
          await post(body, draftQuote ? { quote: draftQuote } : {});
          setBody(''); onDraftUsed();
        }); }}>
          {draftQuote && (
            <div className="flex items-start gap-2 rounded-md border-l-2 border-accent bg-accent/5 px-2 py-1.5 text-xs text-muted-foreground">
              <span className="line-clamp-3 flex-1 italic">“{draftQuote}”</span>
              <button type="button" aria-label="Remove quote" onClick={onDraftUsed}><X size={12} /></button>
            </div>
          )}
          <textarea rows={3} maxLength={5000} value={body} onChange={e => setBody(e.target.value)} className={field}
            placeholder={draftQuote ? 'Comment on the selected text…' : 'Add a comment. Tip: select text in the notebook first to quote it.'} aria-label="New comment" />
          <Button type="submit" size="sm" disabled={busy || !body.trim()}>{busy ? <Loader2 className="animate-spin" /> : <MessageSquarePlus size={14} />} Comment</Button>
        </form>
      ) : <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">You can view comments. Ask the owner for comment access to join in.</p>}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{openCount} open · {threads.length - openCount} resolved</span>
        {threads.length > openCount && <button type="button" className="hover:text-foreground" onClick={() => setShowResolved(v => !v)}>{showResolved ? 'Hide resolved' : 'Show resolved'}</button>}
      </div>

      {!comments ? <div className="flex justify-center py-6"><Loader2 className="animate-spin text-muted-foreground" /></div> : (
        <ul className="space-y-3">
          {visible.map(t => (
            <li key={t.id} className={`rounded-xl border border-border p-3 ${t.resolved ? 'opacity-70' : ''}`}>
              {t.quote && <p className="mb-2 line-clamp-3 border-l-2 border-accent/60 pl-2 text-xs italic text-muted-foreground">“{t.quote}”</p>}
              {renderComment(t, false)}
              {t.replies.map(r => <div key={r.id} className="ml-6">{renderComment(r, true)}</div>)}
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                {canWrite && !t.resolved && replyTo !== t.id && (
                  <button type="button" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => { setReplyTo(t.id); setReplyBody(''); }}>
                    <CornerDownRight size={11} /> Reply
                  </button>
                )}
                {canWrite && (canModerate || t.user_id === myId) && (
                  <button type="button" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground" disabled={busy}
                    onClick={() => void act(async () => { await patch(t.id, { resolved: !t.resolved }); })}>
                    {t.resolved ? <><RotateCcw size={11} /> Reopen</> : <><Check size={11} /> Resolve</>}
                  </button>
                )}
              </div>
              {replyTo === t.id && (
                <form className="ml-6 mt-2 space-y-1.5" onSubmit={e => { e.preventDefault(); void act(async () => { await post(replyBody, { parent_id: t.id }); setReplyTo(null); }); }}>
                  <textarea autoFocus rows={2} maxLength={5000} value={replyBody} onChange={e => setReplyBody(e.target.value)} className={field} placeholder="Reply…" aria-label="Reply" />
                  <div className="flex gap-1.5"><Button size="sm" type="submit" disabled={busy || !replyBody.trim()}>Reply</Button><Button size="sm" variant="ghost" type="button" onClick={() => setReplyTo(null)}>Cancel</Button></div>
                </form>
              )}
            </li>
          ))}
          {!visible.length && <li className="py-6 text-center text-sm text-muted-foreground">{threads.length ? 'All comments are resolved.' : 'No comments yet.'}</li>}
        </ul>
      )}
    </aside>
  );
}
