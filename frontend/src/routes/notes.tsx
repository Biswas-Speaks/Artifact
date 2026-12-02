import { createFileRoute, Link } from '@tanstack/react-router';
import { BrandLoader } from "@/components/loading/BrandLoader";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Globe, Lock, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { renderMarkdown } from '@shared/markdown.mjs';
import { request, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { StudioShell } from '@/components/StudioShell';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/svg';
import { RichNotebookEditor } from '@/components/RichNotebookEditor';

export const Route = createFileRoute('/notes')({ component: Notes });

type Workspace = { id: string; name: string; slug: string };
type NotebookSummary = { id: string; title: string; slug: string; revision: number; published: boolean; updated_at: string; url: string };
type Notebook = NotebookSummary & { body: string };
type SaveState = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';
type EditorMode = 'rich' | 'write' | 'preview';
const MODE_LABEL: Record<EditorMode, string> = { rich: 'Rich (AFFiNE)', write: 'Markdown', preview: 'Preview' };
const MODE_KEY = 'biswa-notes-editor';
const initialMode = (): EditorMode => {
  try { const m = localStorage.getItem(MODE_KEY); return m === 'write' || m === 'rich' ? m : 'rich'; } catch { return 'rich'; }
};

const AUTOSAVE_MS = 2000;
const field = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none transition-colors focus:border-accent';
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

function Notes() {
  const { user, loading } = useAuth();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [items, setItems] = useState<NotebookSummary[]>([]);
  const [note, setNote] = useState<Notebook | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [query, setQuery] = useState('');
  const [mode, setModeState] = useState<EditorMode>(initialMode);
  // Bumped whenever the notebook text is replaced from outside the rich editor
  // (open, reload, Markdown edits) so the rich editor re-imports it.
  const [richKey, setRichKey] = useState(0);
  const setMode = (m: EditorMode) => {
    if (m === 'rich' && mode !== 'rich') setRichKey(k => k + 1);
    setModeState(m);
    if (m !== 'preview') { try { localStorage.setItem(MODE_KEY, m); } catch { /* optional */ } }
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const noteRef = useRef<Notebook | null>(null);
  const editSeq = useRef(0);
  useEffect(() => { noteRef.current = note; }, [note]);

  const dirty = saveState === 'dirty' || saveState === 'error';

  const loadList = useCallback(async () => {
    const result = await request<{ notebooks: NotebookSummary[] }>('/api/notes/notebooks');
    setItems(result.notebooks);
    return result.notebooks;
  }, []);

  // Initial load: workspace → list → optional ?notebook= deep link.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/notes/workspace', { credentials: 'include' });
        if (response.status === 404) return;
        if (!response.ok) throw new Error('Could not load your workspace');
        const data = await response.json() as { workspace: Workspace };
        if (cancelled) return;
        setWorkspace(data.workspace);
        const list = await loadList();
        const params = new URLSearchParams(window.location.search);
        const wanted = list.find(n => n.slug === params.get('notebook'));
        if (wanted && (!params.get('workspace') || params.get('workspace') === data.workspace.slug)) {
          const full = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${wanted.id}`);
          if (!cancelled) setNote(full.notebook);
        }
      } catch (e) { if (!cancelled) setError(errorMessage(e)); }
      finally { if (!cancelled) setInitialized(true); }
    })();
    return () => { cancelled = true; };
  }, [user, loadList]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  /** Save the latest local notebook. Conflicts stop autosave until reload. */
  const save = useCallback(async (): Promise<Notebook | null> => {
    const current = noteRef.current;
    if (!current) return null;
    const seq = editSeq.current;
    setSaveState('saving');
    const res = await fetch(`/api/notes/notebooks/${current.id}`, {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: current.title, slug: current.slug, body: current.body, revision: current.revision }),
    });
    const data = await res.json().catch(() => ({})) as { notebook?: Notebook; error?: string };
    if (res.status === 409) { setSaveState('conflict'); setError(data.error ?? 'This notebook changed elsewhere.'); return null; }
    if (!res.ok || !data.notebook) { setSaveState('error'); setError(data.error ?? 'Save failed'); return null; }
    const saved = data.notebook;
    // Keep any keystrokes typed while the request was in flight.
    setNote(prev => prev && prev.id === saved.id
      ? (editSeq.current === seq ? saved : { ...prev, revision: saved.revision, url: saved.url, published: saved.published })
      : prev);
    setSaveState(editSeq.current === seq ? 'saved' : 'dirty');
    setError('');
    setItems(list => list.map(n => n.id === saved.id ? { ...n, ...saved } : n));
    return saved;
  }, []);

  // Debounced autosave.
  useEffect(() => {
    if (saveState !== 'dirty') return;
    const t = setTimeout(() => { void save(); }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [note, saveState, save]);

  const edit = (patch: Partial<Notebook>) => {
    if (saveState === 'conflict') return;
    editSeq.current += 1;
    setNote(prev => prev ? { ...prev, ...patch } : prev);
    setSaveState('dirty');
  };

  const confirmDiscard = () => !dirty || window.confirm('You have unsaved edits. Discard them?');

  const open = (id: string) => {
    if (note?.id === id || !confirmDiscard()) return;
    void run(async () => {
      const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${id}`);
      editSeq.current += 1;
      setNote(result.notebook); setSaveState('saved'); setRichKey(k => k + 1);
      if (mode === 'preview') setMode('write');
    });
  };

  const reload = () => note && void run(async () => {
    const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${note.id}`);
    editSeq.current += 1;
    setNote(result.notebook); setSaveState('saved'); setRichKey(k => k + 1);
  });

  const preview = useMemo(() => (mode === 'preview' && note ? renderMarkdown(note.body) : ''), [mode, note]);
  const words = useMemo(() => (note?.body.trim() ? note.body.trim().split(/\s+/).length : 0), [note?.body]);
  const visible = items.filter(n => n.title.toLowerCase().includes(query.toLowerCase()));

  if (loading) return <StudioShell view="notes"><BrandLoader className="py-20" messages={["Opening your notebooks…", "Almost there…"]} /></StudioShell>;
  if (!user) return <div className="px-6 py-28"><Link to="/login" className="underline">Sign in to open your private workspace</Link></div>;

  return (
    <StudioShell view="notes">
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] text-muted-foreground">NOTES</p>
            <h1 className="font-display text-3xl font-semibold">{workspace?.name ?? 'My notebooks'}</h1>
            {workspace && <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{workspace.slug}</p>}
          </div>
          {workspace && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setSettingsOpen(v => !v)} aria-expanded={settingsOpen}>
                <Settings2 size={14} /> Workspace
              </Button>
              <Button size="sm" disabled={busy} onClick={() => { if (!confirmDiscard()) return; void run(async () => {
                const result = await request<{ notebook: Notebook }>('/api/notes/notebooks', { method: 'POST', body: JSON.stringify({ title: 'Untitled notebook' }) });
                editSeq.current += 1;
                setNote(result.notebook); setSaveState('saved'); setRichKey(k => k + 1); await loadList();
              }); }}>
                <Plus size={14} /> New notebook
              </Button>
            </div>
          )}
        </header>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span>{error}</span>
            {saveState === 'conflict' && <Button size="sm" variant="outline" onClick={() => { if (window.confirm('Reload the saved version? Copy any edits you want to keep first.')) reload(); }}>Reload saved version</Button>}
          </div>
        )}
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}

        {!initialized ? (
          <p className="py-16 text-center text-muted-foreground">Loading your workspace…</p>
        ) : !workspace ? (
          <EmptyState scene="notes" title="Start your notes workspace"
            action={<Button disabled={busy} onClick={() => void run(async () => {
              const result = await request<{ workspace: Workspace }>('/api/notes/workspace', { method: 'POST' });
              setWorkspace(result.workspace); await loadList();
            })}>Create my workspace</Button>}>
            You get a private workspace with its own web address. Notebooks stay private until you publish them.
          </EmptyState>
        ) : (
          <>
            {settingsOpen && (
              <form className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                onSubmit={e => { e.preventDefault(); if (!window.confirm('Changing the URL name changes every notebook link. Continue?')) return; void run(async () => {
                  const result = await request<{ workspace: Workspace }>('/api/notes/workspace', { method: 'PATCH', body: JSON.stringify({ name: workspace.name, slug: workspace.slug }) });
                  setWorkspace(result.workspace);
                  const list = await loadList();
                  // Refresh only the URL of the open notebook — never its unsaved text.
                  const fresh = list.find(n => n.id === noteRef.current?.id);
                  if (fresh) setNote(prev => prev ? { ...prev, url: fresh.url } : prev);
                  setMessage('Workspace updated.'); setSettingsOpen(false);
                }); }}>
                <label className="text-xs font-medium">Display name
                  <input required className={`${field} mt-1`} value={workspace.name} maxLength={100} onChange={e => setWorkspace({ ...workspace, name: e.target.value })} />
                </label>
                <label className="text-xs font-medium">URL name
                  <input required className={`${field} mt-1 font-mono`} value={workspace.slug} maxLength={40} onChange={e => setWorkspace({ ...workspace, slug: e.target.value.toLowerCase() })} />
                </label>
                <Button disabled={busy}>Save</Button>
              </form>
            )}

            <div className="grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
              <aside className="space-y-3" aria-label="Notebooks">
                <label className="relative block">
                  <span className="sr-only">Search notebooks</span>
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input className={`${field} pl-8`} placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} />
                </label>
                <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
                  {visible.map(item => (
                    <li key={item.id}>
                      <button disabled={busy} onClick={() => open(item.id)} aria-current={note?.id === item.id ? 'true' : undefined}
                        className={`w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-secondary ${note?.id === item.id ? 'bg-secondary' : ''}`}>
                        <span className="block truncate font-medium">{item.title}</span>
                        <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                          {item.published ? <Globe size={11} /> : <Lock size={11} />}
                          {item.published ? 'Published' : 'Private'} · {new Date(item.updated_at).toLocaleDateString()}
                        </span>
                      </button>
                    </li>
                  ))}
                  {!visible.length && <li className="px-3 py-6 text-center text-xs text-muted-foreground">{items.length ? 'No matches' : 'No notebooks yet'}</li>}
                </ul>
              </aside>

              {note ? (
                <section className="min-w-0 space-y-4" aria-label="Notebook editor">
                  <input aria-label="Title" className="w-full bg-transparent font-display text-2xl font-semibold outline-none" value={note.title} maxLength={200}
                    onChange={e => edit({ title: e.target.value })} />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-mono">/</span>
                    <input aria-label="Notebook URL name" className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 font-mono outline-none hover:border-border focus:border-accent"
                      value={note.slug} maxLength={80} onChange={e => edit({ slug: slugify(e.target.value) || note.slug })} />
                    <SaveBadge state={saveState} revision={note.revision} />
                  </div>

                  <div className="overflow-hidden rounded-xl border border-border">
                    <div role="tablist" className="flex items-center gap-1 border-b border-border bg-secondary/30 px-2 py-1.5">
                      {(['rich', 'write', 'preview'] as const).map(m => (
                        <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                          className={`rounded-md px-3 py-1 text-xs font-medium ${mode === m ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{MODE_LABEL[m]}</button>
                      ))}
                      <span className="ml-auto pr-2 font-mono text-[10px] text-muted-foreground">{words} words · Markdown</span>
                    </div>
                    {mode === 'rich' ? (
                      <RichNotebookEditor key={`${note.id}:${richKey}`} markdown={note.body}
                        readOnly={saveState === 'conflict'}
                        onChange={body => edit({ body })}
                        onUnavailable={message => { setError(`${message}. Switched to the Markdown editor.`); setModeState('write'); }} />
                    ) : mode === 'write' ? (
                      <textarea aria-label="Notebook content" className="block min-h-[55vh] w-full resize-y bg-background p-4 font-mono text-sm leading-relaxed outline-none"
                        value={note.body} placeholder={'# Heading\n\nWrite with **Markdown** — lists, links, `code` and more.'}
                        onChange={e => edit({ body: e.target.value })} readOnly={saveState === 'conflict'} />
                    ) : (
                      <div className="markdown-body min-h-[55vh] p-6" dangerouslySetInnerHTML={{ __html: preview || '<p class="text-muted-foreground">Nothing to preview yet.</p>' }} />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button disabled={busy || saveState === 'saving' || saveState === 'conflict'} onClick={() => void save()}>Save</Button>
                    <Button variant="outline" disabled={busy || !user.email_verified || saveState === 'conflict'}
                      title={user.email_verified ? undefined : 'Verify your email before publishing'}
                      onClick={() => { if (!window.confirm('Publish this notebook so anyone with its link can read it?')) return; void run(async () => {
                        const saved = dirty ? await save() : note;
                        if (!saved) throw new Error('Save your edits before publishing.');
                        const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${note.id}/publish`, { method: 'POST', body: JSON.stringify({ revision: saved.revision }) });
                        editSeq.current += 1;
                        setNote(result.notebook); setSaveState('saved'); await loadList(); setMessage('Published.');
                      }); }}>
                      <Globe size={14} /> {note.published ? 'Publish update' : 'Publish'}
                    </Button>
                    {note.published && (
                      <>
                        <Button asChild variant="ghost"><a href={note.url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> View public page</a></Button>
                        <Button variant="outline" disabled={busy || dirty} onClick={() => void run(async () => {
                          const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${note.id}/unpublish`, { method: 'POST', body: JSON.stringify({ revision: note.revision }) });
                          editSeq.current += 1;
                          setNote(result.notebook); setSaveState('saved'); await loadList(); setMessage('Unpublished — the public link no longer works.');
                        })}>Unpublish</Button>
                      </>
                    )}
                    <Button variant="ghost" className="ml-auto text-destructive hover:text-destructive" disabled={busy}
                      onClick={() => { if (!window.confirm(`Permanently delete “${note.title}”? This cannot be undone.`)) return; void run(async () => {
                        await request(`/api/notes/notebooks/${note.id}`, { method: 'DELETE' });
                        editSeq.current += 1;
                        setNote(null); setSaveState('saved'); await loadList();
                      }); }}>
                      <Trash2 size={14} /> Delete
                    </Button>
                  </div>
                  <p className="break-all text-xs text-muted-foreground">
                    {note.published ? 'Public at ' : 'Private. When published it will be at '}<span className="font-mono">{note.url}</span>
                    {!user.email_verified && ' · Verify your email before publishing.'}
                  </p>
                </section>
              ) : (
                <EmptyState scene="notes" title={items.length ? 'Pick a notebook' : 'Write your first notebook'}>
                  {items.length ? 'Choose a notebook from the list, or start a new one.' : 'Use “New notebook” to start writing. Markdown is supported.'}
                </EmptyState>
              )}
            </div>
          </>
        )}
      </div>
    </StudioShell>
  );
}

function SaveBadge({ state, revision }: { state: SaveState; revision: number }) {
  const label = { saved: `Saved · r${revision}`, dirty: 'Unsaved', saving: 'Saving…', conflict: 'Conflict', error: 'Not saved' }[state];
  const tone = { saved: 'bg-emerald-500', dirty: 'bg-amber-500', saving: 'bg-amber-500 animate-pulse', conflict: 'bg-destructive', error: 'bg-destructive' }[state];
  return (
    <span role="status" aria-live="polite" className="ml-auto inline-flex items-center gap-1.5">
      <span className={`size-1.5 rounded-full ${tone}`} />{label}
    </span>
  );
}
