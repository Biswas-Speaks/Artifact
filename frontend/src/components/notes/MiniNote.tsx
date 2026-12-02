import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ChevronDown, ChevronUp, Loader2, Maximize2, PictureInPicture2, RefreshCw, X } from 'lucide-react';
import { renderMarkdown } from '@shared/markdown.mjs';
import { request, errorMessage } from '@/lib/api';
import { closeMiniNote, registerMiniFlush, setMiniWindow, useMiniNote } from '@/lib/mini-note';
import { paperStyles, readStyle } from '@/lib/note-style';
import { ExternalWindow, canFloatAboveApps, openExternalWindow } from './ExternalWindow';
import type { NoteRole } from './ShareDialog';

type Note = { id: string; title: string; slug: string; body: string; revision: number; role: NoteRole; page_style?: unknown };
type Box = { x: number; y: number; w: number; h: number };
const BOX_KEY = 'neronote-mini-box';
const MARGIN = 16;
const loadBox = (): Box => {
  const fallback = { w: 360, h: 420, x: window.innerWidth - 360 - MARGIN, y: window.innerHeight - 420 - MARGIN };
  try { const b = JSON.parse(localStorage.getItem(BOX_KEY) || 'null') as Box | null; return b && b.w ? b : fallback; } catch { return fallback; }
};
/** Keep the box on screen. */
const clamp = (b: Box): Box => {
  const w = Math.min(Math.max(260, b.w), window.innerWidth - 8);
  const h = Math.min(Math.max(160, b.h), window.innerHeight - 8);
  return { w, h, x: Math.min(Math.max(4, b.x), window.innerWidth - w - 4), y: Math.min(Math.max(4, b.y), window.innerHeight - h - 4) };
};
/** Snap to the nearest corner when released close to it (like a mini player). */
const dock = (b: Box): Box => {
  const right = window.innerWidth - b.w - MARGIN, bottom = window.innerHeight - b.h - MARGIN;
  const nearX = b.x < 120 ? MARGIN : right - b.x < 120 ? right : null;
  const nearY = b.y < 120 ? MARGIN + 56 : bottom - b.y < 120 ? bottom : null;
  return nearX !== null && nearY !== null ? { ...b, x: nearX, y: nearY } : b;
};

/**
 * Floating mini note: a small window you can drag, resize and dock to a
 * corner that stays open while moving around the studio. "Float above other
 * apps" moves it into a Document Picture-in-Picture window (Chrome/Edge), so
 * it stays visible over Teams or Zoom. Editing follows the person's role.
 */
export function MiniNote() {
  const { id, win } = useMiniNote();
  const navigate = useNavigate();
  const [note, setNote] = useState<Note | null>(null);
  const [error, setError] = useState('');
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'conflict'>('saved');
  const [mode, setMode] = useState<'read' | 'write'>('read');
  const [collapsed, setCollapsed] = useState(false);
  const [box, setBox] = useState<Box>(() => clamp(loadBox()));
  const noteRef = useRef<Note | null>(null);
  const seq = useRef(0);
  noteRef.current = note;
  const canEdit = note?.role === 'owner' || note?.role === 'editor';

  const load = useCallback(async (nid: string) => {
    setError('');
    try {
      const r = await request<{ notebook: Note }>(`/api/notes/notebooks/${nid}`);
      seq.current += 1; setNote(r.notebook); setState('saved');
      setMode(r.notebook.role === 'owner' || r.notebook.role === 'editor' ? 'write' : 'read');
    } catch (e) { setError(errorMessage(e)); }
  }, []);
  useEffect(() => { setNote(null); if (id) void load(id); }, [id, load]);

  const save = useCallback(async () => {
    const current = noteRef.current;
    if (!current) return;
    const mine = seq.current;
    setState('saving');
    const res = await fetch(`/api/notes/notebooks/${current.id}`, {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: current.title, slug: current.slug, body: current.body, revision: current.revision }),
    });
    const data = await res.json().catch(() => ({})) as { notebook?: Note; error?: string };
    if (res.status === 409) { setState('conflict'); setError(data.error || 'Someone else saved this notebook.'); return; }
    if (!res.ok || !data.notebook) { setState('dirty'); setError(data.error || 'Save failed'); return; }
    const saved = data.notebook;
    setNote(prev => prev && prev.id === saved.id ? (seq.current === mine ? saved : { ...prev, revision: saved.revision }) : prev);
    setState(seq.current === mine ? 'saved' : 'dirty');
    setError('');
  }, []);

  useEffect(() => {
    if (state !== 'dirty') return;
    const t = setTimeout(() => void save(), 1500);
    return () => clearTimeout(t);
  }, [note, state, save]);

  // Let closeMiniNote() save pending edits first.
  useEffect(() => {
    registerMiniFlush(async () => { if (state === 'dirty' || state === 'saving') await save(); });
    return () => registerMiniFlush(null);
  }, [state, save]);

  // Warn before leaving the site with unsaved mini-note edits.
  useEffect(() => {
    if (state !== 'dirty') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  useEffect(() => {
    try { localStorage.setItem(BOX_KEY, JSON.stringify(box)); } catch { /* optional */ }
  }, [box]);
  useEffect(() => {
    const onResize = () => setBox(b => clamp(b));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const style = useMemo(() => readStyle(note?.page_style), [note?.page_style]);
  const html = useMemo(() => (note && mode === 'read' ? renderMarkdown(note.body) : ''), [note, mode]);

  if (!id) return null;

  const float = async () => {
    try {
      const w = await openExternalWindow('pip', { title: note?.title || 'Neronote', width: Math.round(box.w), height: Math.round(box.h) });
      if (w) setMiniWindow(w);
    } catch (e) { setError(errorMessage(e)); }
  };
  const openFull = async () => {
    const nid = id;
    await closeMiniNote();
    void navigate({ to: '/notes', search: { id: nid } as never });
    window.dispatchEvent(new CustomEvent('neronote:open', { detail: nid }));
  };

  const look = paperStyles(style, { fill: true });
  const badge = { saved: 'Saved', dirty: 'Unsaved', saving: 'Saving…', conflict: 'Conflict' }[state];
  const iconBtn = 'rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground';

  const header = (dragProps: React.HTMLAttributes<HTMLDivElement>) => (
    <div {...dragProps} className="flex shrink-0 select-none items-center gap-1 border-b border-border bg-secondary/60 px-2 py-1.5" style={{ cursor: win ? undefined : 'grab', touchAction: 'none' }}>
      <span className="min-w-0 flex-1 truncate px-1 text-xs font-semibold">{note?.title ?? 'Loading…'}</span>
      {canEdit && <span className="text-[10px] text-muted-foreground" role="status">{badge}</span>}
      {canEdit && (
        <button className={iconBtn} onPointerDown={e => e.stopPropagation()} onClick={() => setMode(m => (m === 'read' ? 'write' : 'read'))} title={mode === 'read' ? 'Edit' : 'Read'}>
          <span className="text-[10px] font-medium">{mode === 'read' ? 'Edit' : 'Read'}</span>
        </button>
      )}
      {!win && canFloatAboveApps() && (
        <button className={iconBtn} onPointerDown={e => e.stopPropagation()} onClick={() => void float()} title="Float above other apps (stays on top of Teams, Zoom…)" aria-label="Float above other apps"><PictureInPicture2 size={14} /></button>
      )}
      {!win && (
        <button className={iconBtn} onPointerDown={e => e.stopPropagation()} onClick={() => setCollapsed(c => !c)} aria-label={collapsed ? 'Expand' : 'Minimise'} title={collapsed ? 'Expand' : 'Minimise'}>
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      )}
      <button className={iconBtn} onPointerDown={e => e.stopPropagation()} onClick={() => void openFull()} aria-label="Open in Neronote" title="Open in Neronote"><Maximize2 size={14} /></button>
      <button className={iconBtn} onPointerDown={e => e.stopPropagation()} onClick={() => void closeMiniNote()} aria-label="Close mini note" title="Close"><X size={14} /></button>
    </div>
  );

  const content = (
    <div className="relative min-h-0 flex-1 overflow-hidden" style={look.paper}>
      {look.bg && <div aria-hidden="true" style={look.bg} />}
      {!note && !error && <p className="flex items-center gap-2 p-4 text-xs text-muted-foreground"><Loader2 size={12} className="animate-spin" /> Opening…</p>}
      {error && (
        <div role="alert" className="relative m-2 flex items-center justify-between gap-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          <span>{error}</span>
          {state === 'conflict' && <button className="inline-flex items-center gap-1 underline" onClick={() => id && void load(id)}><RefreshCw size={11} /> Reload</button>}
        </div>
      )}
      {note && (mode === 'write' && canEdit ? (
        <textarea aria-label="Notebook text (Markdown)" value={note.body} readOnly={state === 'conflict'}
          onChange={e => { seq.current += 1; const body = e.target.value; setNote(n => n ? { ...n, body } : n); setState('dirty'); }}
          className="relative block h-full w-full resize-none bg-transparent p-3 font-mono text-[13px] leading-relaxed outline-none" />
      ) : (
        <div className="markdown-body relative h-full overflow-auto p-4 text-sm" dangerouslySetInnerHTML={{ __html: html || '<p class="text-muted-foreground">Empty notebook.</p>' }} />
      ))}
    </div>
  );

  if (win) {
    return (
      <ExternalWindow win={win} onClose={() => setMiniWindow(null)}>
        <div className="flex h-full flex-col">{header({})}{content}</div>
      </ExternalWindow>
    );
  }

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY, box };
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setBox(clamp({ ...start.box, x: start.box.x + ev.clientX - start.x, y: start.box.y + ev.clientY - start.y }));
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); setBox(b => clamp(dock(b))); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY, box };
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setBox(clamp({ ...start.box, w: start.box.w + ev.clientX - start.x, h: start.box.h + ev.clientY - start.y }));
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <section aria-label="Mini note" className="fixed z-[65] flex flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      style={{ left: box.x, top: box.y, width: box.w, height: collapsed ? undefined : box.h }}>
      {header({ onPointerDown: startDrag })}
      {!collapsed && content}
      {!collapsed && (
        <div onPointerDown={startResize} role="separator" aria-label="Resize" title="Drag to resize"
          className="absolute bottom-0 right-0 z-10 size-4 cursor-nwse-resize" style={{ touchAction: 'none', background: 'linear-gradient(135deg,transparent 50%,var(--border) 50%)' }} />
      )}
    </section>
  );
}
