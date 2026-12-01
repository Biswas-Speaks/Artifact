import { useCallback, useEffect, useState } from 'react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

type Member = { user_id: string; username: string; role: string };
type Comment = { id: string; user_id: string; username: string; body: string; parent_id: string | null };

/** Server authorization is authoritative; controls reflect the effective artifact role. */
export function CollaborationPanel({ id, role, userId, open, onOpenChange, onTransfer }: {
  id: string; role: string; userId: string; open: boolean;
  onOpenChange: (open: boolean) => void; onTransfer: () => Promise<void>;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [identifier, setIdentifier] = useState('');
  const [inviteRole, setInviteRole] = useState('viewer');
  const [body, setBody] = useState('');
  const [parent, setParent] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = `/api/artifacts/${id}`;
  const load = useCallback(async () => {
    const [m, c] = await Promise.all([
      request<{ collaborators: Member[] }>(`${base}/collaborators`),
      request<{ comments: Comment[] }>(`${base}/comments`),
    ]);
    setMembers(m.collaborators); setComments(c.comments);
  }, [base]);
  useEffect(() => { if (open) { setError(''); void load().catch(e => setError(errorMessage(e))); } }, [open, load]);
  const action = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const field = 'w-full rounded border border-border bg-background p-2 text-sm';
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-y-auto">
    <DialogTitle>Share and discuss</DialogTitle>
    <DialogDescription>Your access: {role}. Editors can save drafts; only the owner publishes and manages sharing.</DialogDescription>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <h3 className="font-semibold">Collaborators</h3>
    {members.length === 0 && <p className="text-sm text-muted-foreground">No collaborators yet.</p>}
    {members.map(m => <div key={m.user_id} className="flex items-center justify-between text-sm"><span>{m.username} · {m.role}</span>
      {role === 'owner' && <Button variant="outline" disabled={busy} onClick={() => void action(async () => { await request(`${base}/collaborators/${m.user_id}`, { method: 'DELETE' }); })}>Remove</Button>}
    </div>)}
    {role === 'owner' && <form className="space-y-2" onSubmit={e => { e.preventDefault(); void action(async () => {
      await request(`${base}/collaborators`, { method: 'POST', body: JSON.stringify({ identifier, role: inviteRole }) }); setIdentifier('');
    }); }}>
      <input aria-label="Invite username or email" className={field} value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="Username or email" required />
      <select aria-label="Access role" className={field} value={inviteRole} onChange={e => setInviteRole(e.target.value)}><option value="viewer">Viewer</option><option value="editor">Editor</option></select>
      <Button disabled={busy}>Invite / update role</Button>
    </form>}
    <h3 className="mt-3 font-semibold">Comments</h3>
    {comments.length === 0 && <p className="text-sm text-muted-foreground">Start the discussion.</p>}
    {comments.map(c => <div key={c.id} className={`rounded border p-3 text-sm ${c.parent_id ? 'ml-4' : ''}`}>
      <strong>{c.username}</strong>{c.parent_id && <span className="text-muted-foreground"> · reply</span>}
      <p className="whitespace-pre-wrap break-words">{c.body}</p>
      <button className="mr-3 underline" onClick={() => setParent(c.id)}>Reply</button>
      {(role === 'owner' || c.user_id === userId) && <button disabled={busy} className="underline" onClick={() => void action(async () => { await request(`${base}/comments/${c.id}`, { method: 'DELETE' }); })}>Delete</button>}
    </div>)}
    <form className="space-y-2" onSubmit={e => { e.preventDefault(); void action(async () => {
      await request(`${base}/comments`, { method: 'POST', body: JSON.stringify({ body, parent_id: parent }) }); setBody(''); setParent(null);
    }); }}>
      {parent && <button type="button" onClick={() => setParent(null)} className="text-sm underline">Reply selected · cancel</button>}
      <textarea aria-label="Comment" className={field} value={body} onChange={e => setBody(e.target.value)} maxLength={10000} required />
      <Button disabled={busy || !body.trim()}>Post comment</Button>
    </form>
    {role === 'owner' && <details className="mt-3"><summary>Transfer ownership</summary><form className="mt-3 space-y-2" onSubmit={e => {
      e.preventDefault(); void action(async () => { await request(`${base}/transfer`, { method: 'POST', body: JSON.stringify({ identifier: target }) }); await onTransfer(); setTarget(''); setConfirmed(false); });
    }}>
      <input aria-label="New owner" className={field} value={target} onChange={e => setTarget(e.target.value)} placeholder="New owner's username or email" required />
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I understand I will become an editor and lose publishing and ownership controls.</label>
      <Button disabled={busy || !confirmed || !target.trim()}>Transfer ownership</Button>
    </form></details>}
  </DialogContent></Dialog>;
}
