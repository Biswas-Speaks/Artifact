import { useCallback, useEffect, useState } from 'react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
type Post = { id?: string; title: string; slug: string; excerpt: string; banner_url: string; html_content: string; tags: string[]; published: boolean };
const empty: Post = { title: '', slug: '', excerpt: '', banner_url: '', html_content: '', tags: [], published: false };

export function LibraryAdmin() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [draft, setDraft] = useState<Post | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const load = useCallback(async () => { const data = await request<{ posts: Post[] }>(`/api/admin/library?offset=${offset}`); setPosts(data.posts); }, [offset]);
  useEffect(() => { void load().catch(e => setError(errorMessage(e))); }, [load]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); await load(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } };
  return <section className="mt-6 space-y-4">
    <Button onClick={() => setDraft({ ...empty })}>New library post</Button>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {draft && <form className="space-y-3 rounded-xl border p-4" onSubmit={e => { e.preventDefault(); void run(async () => {
      await request(draft.id ? `/api/library/${draft.id}` : '/api/library', { method: draft.id ? 'PUT' : 'POST', body: JSON.stringify(draft) }); setDraft(null);
    }); }}>
      {(['title', 'slug', 'excerpt', 'banner_url'] as const).map(key => <label key={key} className="block text-sm">{key.replace('_', ' ')}
        <input className="mt-1 w-full rounded border bg-background p-2" value={draft[key] || ''} required={key === 'title' || key === 'slug'} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
      </label>)}
      <label className="block text-sm">Tags (comma separated)<input className="mt-1 w-full rounded border bg-background p-2" value={draft.tags.join(',')} onChange={e => setDraft({ ...draft, tags: e.target.value.split(',') })} /></label>
      <label className="block text-sm">HTML content<textarea required rows={12} className="mt-1 w-full rounded border bg-background p-2 font-mono" value={draft.html_content} onChange={e => setDraft({ ...draft, html_content: e.target.value })} /></label>
      <label className="flex gap-2"><input type="checkbox" checked={draft.published} onChange={e => setDraft({ ...draft, published: e.target.checked })} />Published</label>
      <details><summary>Preview</summary><iframe title="Post preview" srcDoc={draft.html_content} sandbox="allow-scripts" className="h-96 w-full bg-white" /></details>
      <div className="flex gap-2"><Button disabled={busy}>Save post</Button><Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button></div>
    </form>}
    {posts.map(p => <div key={p.id} className="flex flex-wrap items-center gap-3 rounded border p-3">
      <span className="flex-1">{p.title} · {p.published ? 'Published' : 'Draft'}</span>
      <Button variant="outline" onClick={() => setDraft(p)}>Edit</Button>
      <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm(`Delete “${p.title}”?`)) void run(async () => { await request(`/api/library/${p.id}`, { method: 'DELETE' }); }); }}>Delete</Button>
    </div>)}
    {!posts.length && <p>No posts on this page.</p>}
    <div className="flex gap-2"><Button disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 50))}>Previous</Button><Button disabled={posts.length < 50} onClick={() => setOffset(n => n + 50)}>Next</Button></div>
  </section>;
}
