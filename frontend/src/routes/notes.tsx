import { createFileRoute, Link } from '@tanstack/react-router';
import { BrandLoader } from "@/components/loading/BrandLoader";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Expand, ExternalLink, Focus, Globe, Lock, MessageSquare, MessageSquareQuote, MoreHorizontal, Palette, PanelLeftClose,
  PanelLeftOpen, PictureInPicture2, Plus, Presentation, Save, Search, Settings2, Shrink, SquareArrowOutUpRight, Trash2, Users, X,
} from 'lucide-react';
import { renderMarkdown } from '@shared/markdown.mjs';
import { request, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { StudioShell } from '@/components/StudioShell';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/svg';
import { RichNotebookEditor } from '@/components/RichNotebookEditor';
import { ShareDialog, ROLE_LABEL, type NoteRole } from '@/components/notes/ShareDialog';
import { CommentsPanel, selectedQuote } from '@/components/notes/CommentsPanel';
import { StylePanel, uploadImage } from '@/components/notes/StylePanel';
import { TemplatePicker } from '@/components/notes/TemplatePicker';
import { PresentMode } from '@/components/notes/PresentMode';
import { ExternalWindow, canFloatAboveApps, openExternalWindow } from '@/components/notes/ExternalWindow';
import { closeMiniNote, openMiniNote, useMiniNote } from '@/lib/mini-note';
import { isTyping, paperStyles, readStyle, textColorFor, type PageStyle } from '@/lib/note-style';

export const Route = createFileRoute('/notes')({ component: Notes });

type Workspace = { id: string; name: string; slug: string };
type NotebookSummary = { id: string; title: string; slug: string; revision: number; published: boolean; updated_at: string; url: string;
  role?: NoteRole; members?: number; owner_username?: string; owner_name?: string | null };
type Notebook = NotebookSummary & { body: string; role: NoteRole; owner_id: string; page_style?: unknown };
type Head = { revision: number; updated_by: { id: string; username: string; full_name?: string | null } | null };
const HEAD_POLL_MS = 15_000;
type SaveState = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';
type EditorMode = 'rich' | 'write' | 'preview';
const MODE_LABEL: Record<EditorMode, string> = { rich: 'Rich', write: 'Markdown', preview: 'Preview' };
const MODE_KEY = 'biswa-notes-editor';
const PANEL_KEY = 'neronote-panel';
const initialMode = (): EditorMode => {
  try { const m = localStorage.getItem(MODE_KEY); return m === 'write' || m === 'rich' ? m : 'rich'; } catch { return 'rich'; }
};
const initialPanel = () => {
  try { const v = localStorage.getItem(PANEL_KEY); if (v) return v === 'open'; } catch { /* optional */ }
  return typeof window === 'undefined' || window.innerWidth >= 768;
};

const AUTOSAVE_MS = 2000;
const STYLE_SAVE_MS = 600;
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
  const [shared, setShared] = useState<NotebookSummary[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [side, setSide] = useState<'none' | 'comments' | 'style'>('none');
  const [openComments, setOpenComments] = useState<number | null>(null);
  const [draftQuote, setDraftQuote] = useState('');
  const [remote, setRemote] = useState('');
  const [panelOpen, setPanelOpenState] = useState(initialPanel);
  const [moreOpen, setMoreOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [presentWin, setPresentWin] = useState<Window | null>(null);
  const [styleSaving, setStyleSaving] = useState(false);
  const mini = useMiniNote();
  const noteRef = useRef<Notebook | null>(null);
  const editSeq = useRef(0);
  const saveStateRef = useRef<SaveState>('saved');
  const stageRef = useRef<HTMLDivElement>(null);
  const styleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { noteRef.current = note; }, [note]);
  useEffect(() => { saveStateRef.current = saveState; }, [saveState]);
  useEffect(() => { setRemote(''); setDraftQuote(''); setOpenComments(null); }, [note?.id]);
  const setPanelOpen = (open: boolean) => {
    setPanelOpenState(open);
    try { localStorage.setItem(PANEL_KEY, open ? 'open' : 'closed'); } catch { /* optional */ }
  };

  const dirty = saveState === 'dirty' || saveState === 'error';

  const loadList = useCallback(async () => {
    const result = await request<{ notebooks: NotebookSummary[] }>('/api/notes/notebooks');
    setItems(result.notebooks);
    return result.notebooks;
  }, []);

  const loadShared = useCallback(async () => {
    const result = await request<{ notebooks: NotebookSummary[] }>('/api/notes/shared');
    setShared(result.notebooks);
    return result.notebooks;
  }, []);

  // Initial load: shared list, workspace → list → optional deep link
  // (?shared=<id> from an invite email, ?id=<id> from the mini note, or ?notebook=<slug>).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const sharedList = await loadShared().catch(() => [] as NotebookSummary[]);
        const wantShared = params.get('shared');
        if (wantShared && sharedList.some(n => n.id === wantShared)) {
          const full = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${wantShared}`);
          if (!cancelled) setNote(full.notebook);
        }
        const wantId = params.get('id');
        if (wantId && /^[0-9a-f-]{36}$/.test(wantId)) {
          const full = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${wantId}`).catch(() => null);
          if (full && !cancelled) setNote(full.notebook);
        }
        const response = await fetch('/api/notes/workspace', { credentials: 'include' });
        if (response.status === 404) return;
        if (!response.ok) throw new Error('Could not load your workspace');
        const data = await response.json() as { workspace: Workspace };
        if (cancelled) return;
        setWorkspace(data.workspace);
        const list = await loadList();
        const wanted = list.find(n => n.slug === params.get('notebook'));
        if (wanted && (!params.get('workspace') || params.get('workspace') === data.workspace.slug)) {
          const full = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${wanted.id}`);
          if (!cancelled) setNote(full.notebook);
        }
      } catch (e) { if (!cancelled) setError(errorMessage(e)); }
      finally { if (!cancelled) setInitialized(true); }
    })();
    return () => { cancelled = true; };
  }, [user, loadList, loadShared]);

  // Shared notebooks: notice other people's saves. A clean copy refreshes
  // itself; unsaved edits are never replaced (saving then reports a conflict).
  const isShared = !!note && (note.role !== 'owner' || (items.find(n => n.id === note.id)?.members ?? 0) > 0);
  useEffect(() => {
    if (!note || !isShared) return;
    const id = note.id;
    const t = setInterval(() => void (async () => {
      const current = noteRef.current;
      if (document.visibilityState !== 'visible' || !current || current.id !== id) return;
      try {
        const head = await request<Head>(`/api/notes/notebooks/${id}/head`);
        if (head.revision <= current.revision) return;
        const who = head.updated_by && head.updated_by.id !== user?.id ? (head.updated_by.full_name || head.updated_by.username) : 'Another window';
        if (saveStateRef.current === 'saved') {
          const fresh = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${id}`);
          if (noteRef.current?.id !== id || saveStateRef.current !== 'saved') return;
          editSeq.current += 1;
          setNote(fresh.notebook); setRichKey(k => k + 1);
          setRemote(`Updated with changes from ${who}.`);
        } else {
          setRemote(`${who} saved a newer version. Copy your edits, then reload to merge them.`);
        }
      } catch { /* the next poll retries */ }
    })(), HEAD_POLL_MS);
    return () => clearInterval(t);
  }, [note?.id, isShared, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
    // Keep any keystrokes typed while the request was in flight, and the
    // page style (saved separately).
    setNote(prev => prev && prev.id === saved.id
      ? (editSeq.current === seq ? { ...saved, page_style: prev.page_style } : { ...prev, revision: saved.revision, url: saved.url, published: saved.published })
      : prev);
    setSaveState(editSeq.current === seq ? 'saved' : 'dirty');
    setError('');
    setItems(list => list.map(n => n.id === saved.id ? { ...n, ...saved, members: n.members } : n));
    setShared(list => list.map(n => n.id === saved.id ? { ...n, title: saved.title, revision: saved.revision, updated_at: saved.updated_at } : n));
    return saved;
  }, []);

  // Debounced autosave.
  useEffect(() => {
    if (saveState !== 'dirty') return;
    const t = setTimeout(() => { void save(); }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [note, saveState, save]);

  const edit = (patch: Partial<Notebook>) => {
    if (saveStateRef.current === 'conflict') return;
    editSeq.current += 1;
    setNote(prev => prev ? { ...prev, ...patch } : prev);
    setSaveState('dirty');
  };

  const confirmDiscard = () => !dirty || window.confirm('You have unsaved edits. Discard them?');

  const open = (id: string) => {
    if (note?.id === id || !confirmDiscard()) return;
    if (window.innerWidth < 768) setPanelOpen(false);
    void run(async () => {
      const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${id}`);
      editSeq.current += 1;
      setNote(result.notebook); setSaveState('saved'); setRichKey(k => k + 1);
      if (mode === 'preview') setMode('write');
    });
  };

  const reload = useCallback((id?: string) => {
    const target = id ?? noteRef.current?.id;
    if (!target) return;
    void run(async () => {
      const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${target}`);
      editSeq.current += 1;
      setNote(result.notebook); setSaveState('saved'); setRichKey(k => k + 1); setRemote('');
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The mini note's "Open in Neronote" while this page is already showing.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (noteRef.current?.id === id) reload(id); else open(id);
    };
    window.addEventListener('neronote:open', onOpen);
    return () => window.removeEventListener('neronote:open', onOpen);
  });

  // When the mini note showing this notebook closes, pick up its edits.
  const prevMini = useRef<string | null>(null);
  useEffect(() => {
    const was = prevMini.current;
    prevMini.current = mini.id;
    if (was && was !== mini.id && noteRef.current?.id === was) reload(was);
  }, [mini.id, reload]);

  const role: NoteRole = note?.role ?? 'owner';
  const isOwner = role === 'owner';
  const canEdit = role === 'owner' || role === 'editor';
  // Viewers and commenters read the rendered page.
  const shownMode: EditorMode = canEdit ? mode : 'preview';
  const inMini = !!note && mini.id === note.id;

  const style = useMemo(() => readStyle(note?.page_style), [note?.page_style]);
  const look = paperStyles(style);
  const ink = style.color ? textColorFor(style.color) : null;

  /** Change the page style now; save it to the server shortly after. */
  const changeStyle = (next: PageStyle) => {
    const id = note?.id;
    if (!id || !canEdit) return;
    setNote(prev => prev && prev.id === id ? { ...prev, page_style: next } : prev);
    clearTimeout(styleTimer.current);
    setStyleSaving(true);
    styleTimer.current = setTimeout(() => {
      request<{ notebook: Notebook }>(`/api/notes/notebooks/${id}/style`, { method: 'PATCH', body: JSON.stringify({ style: next }) })
        .then(r => setNote(prev => prev && prev.id === id ? { ...prev, page_style: r.notebook.page_style } : prev))
        .catch(e => setError(errorMessage(e)))
        .finally(() => setStyleSaving(false));
    }, STYLE_SAVE_MS);
  };

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => setError('Fullscreen is not available in this browser. Try focus mode instead.'));
  }, []);
  useEffect(() => {
    const onFull = () => setIsFull(document.fullscreenElement === stageRef.current && !!stageRef.current);
    document.addEventListener('fullscreenchange', onFull);
    return () => document.removeEventListener('fullscreenchange', onFull);
  }, []);

  // Shortcuts: F fullscreen, Ctrl/Cmd+S save, Esc leaves focus mode.
  useEffect(() => {
    if (!note || presenting || inMini) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (canEdit && saveStateRef.current !== 'conflict') void save();
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFullscreen(); }
      else if (e.key === 'Escape' && focusMode && !document.fullscreenElement) setFocusMode(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [note, presenting, inMini, canEdit, focusMode, save, toggleFullscreen]);

  // Close the "More" menu on outside click / Esc.
  useEffect(() => {
    if (!moreOpen) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.('[data-more-menu]')) setMoreOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [moreOpen]);

  const popOut = async (float: boolean) => {
    if (!note) return;
    setMoreOpen(false);
    // Open the floating window first, while the click still counts as a user action.
    let win: Window | null = null;
    if (float) {
      try { win = await openExternalWindow('pip', { title: note.title, width: 380, height: 480 }); } catch { win = null; }
    }
    if (dirty || saveState === 'saving') {
      const saved = await save();
      if (!saved) { try { win?.close(); } catch { /* ignore */ } setError('Save your edits before popping the note out.'); return; }
    }
    if (presentWin) setPresentWin(null);
    openMiniNote(note.id, win);
  };

  const presentInWindow = async () => {
    if (!note) return;
    const win = await openExternalWindow('popup', { title: 'Neronote – Presenting', width: 1280, height: 760 });
    if (!win) { setError('Your browser blocked the new window. Allow pop-ups for this site, then try again.'); return; }
    setPresenting(false);
    setPresentWin(win);
  };

  const saveDrawing = async (slide: number, blob: Blob) => {
    if (!canEdit || saveStateRef.current === 'conflict') throw new Error('You can’t edit this notebook right now.');
    const img = await uploadImage(blob, `drawing-slide-${slide + 1}.png`);
    const body = (noteRef.current?.body ?? '').replace(/\s*$/, '');
    edit({ body: `${body}${body ? '\n\n' : ''}![Drawing, slide ${slide + 1}](${img.url})\n` });
    setRichKey(k => k + 1);
  };

  const preview = useMemo(() => (shownMode === 'preview' && note ? renderMarkdown(note.body) : ''), [shownMode, note]);
  const words = useMemo(() => (note?.body.trim() ? note.body.trim().split(/\s+/).length : 0), [note?.body]);
  const visible = items.filter(n => n.title.toLowerCase().includes(query.toLowerCase()));
  const visibleShared = shared.filter(n => n.title.toLowerCase().includes(query.toLowerCase()));

  if (loading) return <StudioShell view="notes"><BrandLoader className="py-20" messages={["Opening your notebooks…", "Almost there…"]} /></StudioShell>;
  if (!user) return <div className="px-6 py-28"><Link to="/login" className="underline">Sign in to open your private workspace</Link></div>;

  // Button labels need room: hide them earlier when a side panel is open.
  const label = side === 'none' ? 'hidden lg:inline' : 'hidden 2xl:inline';
  const toolBtn = 'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground aria-pressed:bg-secondary aria-pressed:text-foreground disabled:opacity-50';
  const menuItem = 'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-secondary disabled:opacity-50';

  const publish = () => { if (!note || !window.confirm('Publish this notebook so anyone with its link can read it?')) return; void run(async () => {
    const saved = dirty ? await save() : note;
    if (!saved) throw new Error('Save your edits before publishing.');
    const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${note.id}/publish`, { method: 'POST', body: JSON.stringify({ revision: saved.revision }) });
    editSeq.current += 1;
    setNote(prev => ({ ...result.notebook, page_style: prev?.page_style ?? result.notebook.page_style })); setSaveState('saved'); await loadList(); setMessage('Published.');
  }); };

  return (
    <StudioShell view="notes">
      <div className="space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {initialized && (workspace || shared.length > 0) && (
              <button className={toolBtn} onClick={() => setPanelOpen(!panelOpen)} aria-expanded={panelOpen} aria-controls="notebook-panel"
                title={panelOpen ? 'Hide notebooks' : 'Show notebooks'}>
                {panelOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
                <span className="sm:hidden">Notebooks</span>
              </button>
            )}
            <div className="min-w-0">
              <p className="font-mono text-[10px] text-muted-foreground">NERONOTE</p>
              <h1 className="truncate font-display text-2xl font-semibold">{workspace?.name ?? 'My notebooks'}</h1>
            </div>
          </div>
          {workspace && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setSettingsOpen(v => !v)} aria-expanded={settingsOpen}>
                <Settings2 size={14} /> <span className="hidden sm:inline">Workspace</span>
              </Button>
              <Button size="sm" disabled={busy} onClick={() => { if (confirmDiscard()) setNewOpen(true); }}>
                <Plus size={14} /> New notebook
              </Button>
            </div>
          )}
        </header>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span>{error}</span>
            <span className="flex gap-2">
              {saveState === 'conflict' && <Button size="sm" variant="outline" onClick={() => { if (window.confirm('Reload the saved version? Copy any edits you want to keep first.')) reload(); }}>Reload saved version</Button>}
              <button className="text-xs underline" onClick={() => setError('')}>Dismiss</button>
            </span>
          </div>
        )}
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}

        {!initialized ? (
          <p className="py-16 text-center text-muted-foreground">Loading your workspace…</p>
        ) : !workspace && !shared.length ? (
          <EmptyState scene="notes" title="Start your Neronote workspace"
            action={<Button disabled={busy} onClick={() => void run(async () => {
              const result = await request<{ workspace: Workspace }>('/api/notes/workspace', { method: 'POST' });
              setWorkspace(result.workspace); await loadList();
            })}>Create my workspace</Button>}>
            You get a private workspace with its own web address. Notebooks stay private until you share or publish them.
          </EmptyState>
        ) : (
          <>
            {settingsOpen && workspace && (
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

            <div className={`grid gap-6 ${panelOpen ? 'md:grid-cols-[230px_minmax(0,1fr)]' : ''}`}>
              {panelOpen && (
                <aside id="notebook-panel" className="space-y-3 md:sticky md:top-24 md:h-fit" aria-label="Notebooks">
                  <label className="relative block">
                    <span className="sr-only">Search notebooks</span>
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input className={`${field} pl-8`} placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} />
                  </label>
                  {!workspace && (
                    <div className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                      <p>Want notebooks of your own?</p>
                      <Button size="sm" className="mt-2 w-full" disabled={busy} onClick={() => void run(async () => {
                        const result = await request<{ workspace: Workspace }>('/api/notes/workspace', { method: 'POST' });
                        setWorkspace(result.workspace); await loadList();
                      })}>Create my workspace</Button>
                    </div>
                  )}
                  <ul className="max-h-[40vh] space-y-1 overflow-y-auto md:max-h-[70vh]">
                    {workspace && shared.length > 0 && <li className="px-3 pt-1 font-mono text-[10px] text-muted-foreground">MY NOTEBOOKS</li>}
                    {workspace && visible.map(item => (
                      <li key={item.id}>
                        <button disabled={busy} onClick={() => open(item.id)} aria-current={note?.id === item.id ? 'true' : undefined}
                          className={`w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-secondary ${note?.id === item.id ? 'bg-secondary' : ''}`}>
                          <span className="block truncate font-medium">{item.title}</span>
                          <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                            {item.published ? <Globe size={11} /> : <Lock size={11} />}
                            {item.published ? 'Published' : 'Private'}{item.members ? <> · <Users size={11} /> {item.members}</> : null} · {new Date(item.updated_at).toLocaleDateString()}
                          </span>
                        </button>
                      </li>
                    ))}
                    {workspace && !visible.length && <li className="px-3 py-6 text-center text-xs text-muted-foreground">{items.length ? 'No matches' : 'No notebooks yet'}</li>}
                    {shared.length > 0 && <li className="px-3 pt-3 font-mono text-[10px] text-muted-foreground">SHARED WITH ME</li>}
                    {visibleShared.map(item => (
                      <li key={item.id}>
                        <button disabled={busy} onClick={() => open(item.id)} aria-current={note?.id === item.id ? 'true' : undefined}
                          className={`w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-secondary ${note?.id === item.id ? 'bg-secondary' : ''}`}>
                          <span className="block truncate font-medium">{item.title}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                            {item.owner_name || item.owner_username} · {item.role ? ROLE_LABEL[item.role] : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                    {shared.length > 0 && !visibleShared.length && <li className="px-3 py-3 text-center text-xs text-muted-foreground">No matches</li>}
                  </ul>
                </aside>
              )}

              {note && inMini ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-6 py-16 text-center">
                  <PictureInPicture2 size={28} className="text-muted-foreground" />
                  <p className="font-medium">“{note.title}” is open in the mini note.</p>
                  <p className="max-w-sm text-sm text-muted-foreground">Keep writing there while you move around the studio. Bring it back here to use the full editor.</p>
                  <Button onClick={() => void closeMiniNote()}>Bring it back</Button>
                </div>
              ) : note ? (
                <div className={`grid min-w-0 gap-6 ${side !== 'none' ? 'xl:grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
                  <section className="min-w-0 space-y-3" aria-label="Notebook editor">
                    {!isOwner && (
                      <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                        Shared by <b className="text-foreground">{shared.find(n => n.id === note.id)?.owner_name || shared.find(n => n.id === note.id)?.owner_username || 'the owner'}</b> · you {ROLE_LABEL[role].toLowerCase()}
                      </p>
                    )}
                    {remote && (
                      <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
                        <span>{remote}</span>
                        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setRemote('')}>Dismiss</button>
                      </div>
                    )}

                    {/* One slim sticky toolbar */}
                    <div role="toolbar" aria-label="Notebook tools" className="sticky top-[5.5rem] z-30 flex flex-wrap items-center gap-1 rounded-xl border border-border bg-background/90 px-1.5 py-1 shadow-sm backdrop-blur">
                      {canEdit ? (
                        <div role="tablist" aria-label="Editor" className="flex rounded-lg bg-secondary/60 p-0.5">
                          {(['rich', 'write', 'preview'] as const).map(m => (
                            <button key={m} role="tab" aria-selected={shownMode === m} onClick={() => setMode(m)}
                              className={`rounded-md px-2.5 py-1 text-xs font-medium ${shownMode === m ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{MODE_LABEL[m]}</button>
                          ))}
                        </div>
                      ) : <span className="px-2 text-xs text-muted-foreground">Read only</span>}
                      {canEdit ? <SaveBadge state={saveState} revision={note.revision} /> : <span className="hidden px-1 font-mono text-[10px] text-muted-foreground sm:inline">r{note.revision}</span>}
                      <span className="flex-1" />
                      <button className={toolBtn} onClick={() => setShareOpen(true)} title={isOwner ? 'Share' : 'People'}><Users size={15} /><span className={label}>{isOwner ? 'Share' : 'People'}</span></button>
                      <button className={toolBtn} aria-pressed={side === 'comments'} onClick={() => setSide(s => (s === 'comments' ? 'none' : 'comments'))} title="Comments">
                        <MessageSquare size={15} /><span className={label}>Comments</span>{openComments ? <span className="rounded-full bg-accent px-1.5 text-[10px] text-accent-foreground">{openComments}</span> : null}
                      </button>
                      <button className={toolBtn} aria-pressed={side === 'style'} onClick={() => setSide(s => (s === 'style' ? 'none' : 'style'))} title="Page style"><Palette size={15} /><span className={label}>Style</span></button>
                      <button className={toolBtn} onClick={() => { setMoreOpen(false); setPresenting(true); }} title="Present as slides"><Presentation size={15} /><span className={label}>Present</span></button>
                      <button className={toolBtn} onClick={() => void popOut(false)} title="Pop out into a floating mini note"><SquareArrowOutUpRight size={15} /><span className={label}>Pop out</span></button>
                      <div className="relative" data-more-menu>
                        <button className={toolBtn} aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen(o => !o)} title="More"><MoreHorizontal size={16} /><span className="sr-only">More</span></button>
                        {moreOpen && (
                          <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-64 rounded-xl border border-border bg-background p-1 shadow-xl">
                            <button role="menuitem" className={menuItem} onClick={() => { setMoreOpen(false); toggleFullscreen(); }}>{isFull ? <Shrink size={15} /> : <Expand size={15} />} {isFull ? 'Leave fullscreen' : 'Fullscreen'} <kbd className="ml-auto text-[10px] text-muted-foreground">F</kbd></button>
                            <button role="menuitem" className={menuItem} onClick={() => { setMoreOpen(false); setFocusMode(f => !f); }}><Focus size={15} /> {focusMode ? 'Leave focus mode' : 'Focus mode'}</button>
                            {canFloatAboveApps() && <button role="menuitem" className={menuItem} onClick={() => void popOut(true)}><PictureInPicture2 size={15} /> Float above other apps</button>}
                            {role !== 'viewer' && (
                              <button role="menuitem" className={menuItem} onMouseDown={e => e.preventDefault()}
                                onClick={() => { setDraftQuote(selectedQuote()); setSide('comments'); setMoreOpen(false); }}>
                                <MessageSquareQuote size={15} /> Comment on selection
                              </button>
                            )}
                            {canEdit && <button role="menuitem" className={menuItem} disabled={busy || saveState === 'saving' || saveState === 'conflict'} onClick={() => { setMoreOpen(false); void save(); }}><Save size={15} /> Save now <kbd className="ml-auto text-[10px] text-muted-foreground">Ctrl S</kbd></button>}
                            <hr className="my-1 border-border" />
                            {isOwner && <button role="menuitem" className={menuItem} disabled={busy || !user.email_verified || saveState === 'conflict'}
                              title={user.email_verified ? undefined : 'Verify your email before publishing'} onClick={() => { setMoreOpen(false); publish(); }}>
                              <Globe size={15} /> {note.published ? 'Publish update' : 'Publish'}
                            </button>}
                            {note.published && <a role="menuitem" className={menuItem} href={note.url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> View public page</a>}
                            {isOwner && note.published && (
                              <button role="menuitem" className={menuItem} disabled={busy || dirty} onClick={() => { setMoreOpen(false); void run(async () => {
                                const result = await request<{ notebook: Notebook }>(`/api/notes/notebooks/${note.id}/unpublish`, { method: 'POST', body: JSON.stringify({ revision: note.revision }) });
                                editSeq.current += 1;
                                setNote(prev => ({ ...result.notebook, page_style: prev?.page_style ?? result.notebook.page_style })); setSaveState('saved'); await loadList(); setMessage('Unpublished — the public link no longer works.');
                              }); }}><Lock size={15} /> Unpublish</button>
                            )}
                            {isOwner && <button role="menuitem" className={`${menuItem} text-destructive`} disabled={busy}
                              onClick={() => { setMoreOpen(false); if (!window.confirm(`Permanently delete “${note.title}”? This cannot be undone.`)) return; void run(async () => {
                                await request(`/api/notes/notebooks/${note.id}`, { method: 'DELETE' });
                                editSeq.current += 1;
                                setNote(null); setSaveState('saved'); await loadList();
                              }); }}>
                              <Trash2 size={15} /> Delete notebook
                            </button>}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* The page, centred like a sheet of paper */}
                    <div ref={stageRef} className={`neronote-stage ${focusMode ? 'fixed inset-0 z-[55] overflow-auto bg-background px-3 py-12 sm:px-6' : ''}`}>
                      {(focusMode || isFull) && (
                        <button onClick={() => { if (isFull) toggleFullscreen(); setFocusMode(false); }}
                          className="fixed right-4 top-4 z-[56] inline-flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-3 py-1.5 text-xs shadow-sm backdrop-blur hover:bg-secondary">
                          <X size={13} /> {isFull ? 'Leave fullscreen' : 'Leave focus'} <kbd className="text-muted-foreground">Esc</kbd>
                        </button>
                      )}
                      <article className={`neronote-paper relative isolate mx-auto w-full overflow-hidden rounded-2xl ${look.styled ? 'shadow-[0_1px_3px_rgba(0,0,0,.08),0_12px_40px_rgba(0,0,0,.08)]' : 'border border-border'}`}
                        data-ink={ink ? '' : undefined}
                        style={{ ...look.paper, ...(ink ? { ['--paper-ink' as string]: ink, ['--paper-ink-soft' as string]: `color-mix(in srgb, ${ink} 70%, transparent)`, ['--paper-ink-faint' as string]: `color-mix(in srgb, ${ink} 40%, transparent)` } : {}) }}>
                        {look.bg && <div aria-hidden="true" className="-z-10" style={look.bg} />}
                        <div className="px-4 pb-3 pt-6 sm:px-10 sm:pt-10">
                          <input aria-label="Title" className="w-full bg-transparent font-display text-2xl font-semibold outline-none sm:text-3xl" value={note.title} maxLength={200}
                            readOnly={!canEdit} onChange={e => edit({ title: e.target.value })} />
                          <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                            <span className="font-mono">/</span>
                            <input aria-label="Notebook URL name" className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 font-mono outline-none hover:border-border focus:border-accent read-only:hover:border-transparent"
                              value={note.slug} maxLength={80} readOnly={!isOwner} title={isOwner ? undefined : 'Only the owner can change the URL'}
                              onChange={e => edit({ slug: slugify(e.target.value) || note.slug })} />
                            <span className="shrink-0 font-mono text-[10px]">{words} words</span>
                          </div>
                        </div>
                        <div className="sm:px-6">
                          {shownMode === 'rich' ? (
                            <RichNotebookEditor key={`${note.id}:${richKey}`} markdown={note.body} tone={style.color ? look.tone : undefined}
                              readOnly={saveState === 'conflict'}
                              onChange={body => edit({ body })}
                              onUnavailable={message => { setError(`${message}. Switched to the Markdown editor.`); setModeState('write'); }} />
                          ) : shownMode === 'write' ? (
                            <textarea aria-label="Notebook content" className="block min-h-[55vh] w-full resize-y bg-transparent px-4 pb-8 font-mono text-sm leading-relaxed outline-none sm:px-4"
                              value={note.body} placeholder={'# Heading\n\nWrite with **Markdown** — lists, links, `code` and more.\n\n---\n\nA line of three dashes (or a top heading) starts a new slide when presenting.'}
                              onChange={e => edit({ body: e.target.value })} readOnly={saveState === 'conflict'} />
                          ) : (
                            <div className="markdown-body min-h-[55vh] px-4 pb-10" dangerouslySetInnerHTML={{ __html: preview || '<p class="text-muted-foreground">Nothing to preview yet.</p>' }} />
                          )}
                        </div>
                      </article>
                    </div>

                    {isOwner && (
                      <p className="break-all text-center text-xs text-muted-foreground">
                        {note.published ? 'Public at ' : 'Private. When published it will be at '}<span className="font-mono">{note.url}</span>
                        {!user.email_verified && ' · Verify your email before publishing.'}
                      </p>
                    )}
                  </section>
                  {side === 'comments' && (
                    <CommentsPanel notebookId={note.id} role={role} myId={user.id}
                      draftQuote={draftQuote} onDraftUsed={() => setDraftQuote('')} onCount={setOpenComments} />
                  )}
                  {side === 'style' && (
                    <StylePanel style={style} canEdit={canEdit} saving={styleSaving} onChange={changeStyle} onClose={() => setSide('none')}
                      onSaveTemplate={async name => {
                        await request('/api/notes/templates', { method: 'POST', body: JSON.stringify({ name, body: noteRef.current?.body ?? '', style }) });
                      }} />
                  )}
                  {shareOpen && (
                    <ShareDialog notebookId={note.id} title={note.title} myId={user.id} onClose={() => setShareOpen(false)}
                      onChanged={count => { if (isOwner) setItems(list => list.map(n => n.id === note.id ? { ...n, members: count } : n)); }}
                      onLeft={() => { setShareOpen(false); editSeq.current += 1; setNote(null); setSaveState('saved'); void loadShared(); }} />
                  )}
                  {presenting && (
                    <PresentMode title={note.title} body={note.body} style={style} canSaveDrawing={canEdit && saveState !== 'conflict'}
                      onSaveDrawing={saveDrawing} onPresentInWindow={() => void presentInWindow()} onClose={() => setPresenting(false)} />
                  )}
                  {presentWin && (
                    <ExternalWindow win={presentWin} onClose={() => setPresentWin(null)}>
                      <PresentMode external title={note.title} body={note.body} style={style} canSaveDrawing={canEdit && saveState !== 'conflict'}
                        onSaveDrawing={saveDrawing} onClose={() => setPresentWin(null)} />
                    </ExternalWindow>
                  )}
                </div>
              ) : (
                <EmptyState scene="notes" title={items.length ? 'Pick a notebook' : 'Write your first notebook'}>
                  {items.length ? 'Choose a notebook from the list, or start a new one.' : 'Use “New notebook” to start from a template. Markdown is supported.'}
                </EmptyState>
              )}
            </div>
          </>
        )}
      </div>
      <TemplatePicker open={newOpen} busy={busy} onClose={() => setNewOpen(false)}
        onCreate={(title, template) => void run(async () => {
          const result = await request<{ notebook: Notebook }>('/api/notes/notebooks', { method: 'POST', body: JSON.stringify({ title, template }) });
          editSeq.current += 1;
          setNewOpen(false);
          setNote(result.notebook); setSaveState('saved'); setRichKey(k => k + 1); await loadList();
        })} />
    </StudioShell>
  );
}

function SaveBadge({ state, revision }: { state: SaveState; revision: number }) {
  const label = { saved: `Saved · r${revision}`, dirty: 'Unsaved', saving: 'Saving…', conflict: 'Conflict', error: 'Not saved' }[state];
  const tone = { saved: 'bg-emerald-500', dirty: 'bg-amber-500', saving: 'bg-amber-500 animate-pulse', conflict: 'bg-destructive', error: 'bg-destructive' }[state];
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 px-1.5 text-[11px] text-muted-foreground">
      <span className={`size-1.5 rounded-full ${tone}`} /><span className="hidden sm:inline">{label}</span>
    </span>
  );
}
