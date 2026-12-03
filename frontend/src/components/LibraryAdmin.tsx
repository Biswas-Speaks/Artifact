import { useCallback, useEffect, useState } from 'react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { renderMarkdown } from '@shared/markdown.mjs';
import { LibraryImport } from '@/components/LibraryImport';
type Post = { id?: string; title: string; slug: string; excerpt: string; banner_url: string; html_content: string; tags: string[]; published: boolean;
  category: string; content_format: 'markdown' | 'html'; demo_url: string };
const empty: Post = { title: '', slug: '', excerpt: '', banner_url: '', html_content: '', tags: [], published: false, category: 'guide', content_format: 'markdown', demo_url: '' };
const CATEGORIES = ['guide', 'tutorial', 'integration', 'ideas', 'news'];

export function LibraryAdmin() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [draft, setDraft] = useState<Post | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const [importing, setImporting] = useState(false);
  const load = useCallback(async () => { const data = await request<{ posts: Post[] }>(`/api/admin/library?offset=${offset}`); setPosts(data.posts); }, [offset]);
  useEffect(() => { void load().catch(e => setError(errorMessage(e))); }, [load]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); await load(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } };
  return <section className="mt-6 space-y-4">
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => { setImporting(false); setDraft({ ...empty }); }}>New library post</Button>
      <Button variant="outline" onClick={() => { setDraft(null); setImporting(true); }}>Paste JSON from AI</Button>
    </div>
    {importing && <LibraryImport onClose={() => setImporting(false)} onSaved={() => void load().catch(e => setError(errorMessage(e)))}
      onOpen={p => { setDraft({ ...empty, ...p }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {draft && <form className="space-y-3 rounded-xl border p-4" onSubmit={e => { e.preventDefault(); void run(async () => {
      const body = { ...draft, tags: draft.tags.map(t => t.trim()).filter(Boolean), demo_url: draft.demo_url || null, banner_url: draft.banner_url || null };
      await request(draft.id ? `/api/library/${draft.id}` : '/api/library', { method: draft.id ? 'PUT' : 'POST', body: JSON.stringify(body) }); setDraft(null);
    }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Category<select className="mt-1 w-full rounded border bg-background p-2" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
        <label className="block text-sm">Format<select className="mt-1 w-full rounded border bg-background p-2" value={draft.content_format} onChange={e => setDraft({ ...draft, content_format: e.target.value as Post['content_format'] })}>
          <option value="markdown">Markdown (recommended)</option><option value="html">HTML (sandboxed)</option></select></label>
      </div>
      {(['title', 'slug', 'excerpt', 'banner_url', 'demo_url'] as const).map(key => <label key={key} className="block text-sm">{key.replace('_', ' ')}
        <input className="mt-1 w-full rounded border bg-background p-2" value={draft[key] || ''} required={key === 'title' || key === 'slug'} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
      </label>)}
      <label className="block text-sm">Tags (comma separated)<input className="mt-1 w-full rounded border bg-background p-2" value={draft.tags.join(',')} onChange={e => setDraft({ ...draft, tags: e.target.value.split(',') })} /></label>
      <label className="block text-sm">{draft.content_format === 'markdown' ? 'Markdown content' : 'HTML content'}<textarea required rows={12} className="mt-1 w-full rounded border bg-background p-2 font-mono" value={draft.html_content} onChange={e => setDraft({ ...draft, html_content: e.target.value })} /></label>
      <label className="flex gap-2"><input type="checkbox" checked={draft.published} onChange={e => setDraft({ ...draft, published: e.target.checked })} />Published</label>
      <details><summary>Preview</summary>{draft.content_format === 'markdown'
        ? <div className="markdown-body max-h-96 overflow-auto rounded border p-4" dangerouslySetInnerHTML={{ __html: renderMarkdown(draft.html_content) }} />
        : <iframe title="Post preview" srcDoc={draft.html_content} sandbox="allow-scripts allow-forms" className="h-96 w-full bg-white" />}</details>
      <div className="flex gap-2"><Button disabled={busy}>Save post</Button><Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button></div>
    </form>}
    {posts.map(p => <div key={p.id} className="flex flex-wrap items-center gap-3 rounded border p-3">
      <span className="flex-1">{p.title} · {p.published ? 'Published' : 'Draft'}</span>
      <Button variant="outline" onClick={() => setDraft({ ...empty, ...p, demo_url: p.demo_url || '', banner_url: p.banner_url || '', excerpt: p.excerpt || '' })}>Edit</Button>
      <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm(`Delete “${p.title}”?`)) void run(async () => { await request(`/api/library/${p.id}`, { method: 'DELETE' }); }); }}>Delete</Button>
    </div>)}
    {!posts.length && <p>No posts on this page.</p>}
    <div className="flex gap-2"><Button disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 50))}>Previous</Button><Button disabled={posts.length < 50} onClick={() => setOffset(n => n + 50)}>Next</Button></div>
  </section>;
}
