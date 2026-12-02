import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Eraser, Expand, Highlighter, ImageDown, Loader2, MonitorUp, MousePointer2, Pen,
  Presentation, RotateCcw, Shrink, Trash2, Undo2, Video, X, Zap,
} from 'lucide-react';
import { renderMarkdown } from '@shared/markdown.mjs';
import { isTyping, paperStyles, splitSlides, type PageStyle } from '@/lib/note-style';
import { DRAW_COLORS, DrawingLayer, strokesToPng, type DrawTool, type Stroke } from './DrawingLayer';

const TOOLS: { tool: DrawTool; label: string; key: string; icon: typeof Pen }[] = [
  { tool: 'none', label: 'Pointer', key: 'V', icon: MousePointer2 },
  { tool: 'pen', label: 'Pen', key: 'P', icon: Pen },
  { tool: 'highlighter', label: 'Highlighter', key: 'H', icon: Highlighter },
  { tool: 'laser', label: 'Laser pointer', key: 'L', icon: Zap },
  { tool: 'eraser', label: 'Eraser', key: 'E', icon: Eraser },
];

const GUIDES = [
  { app: 'Microsoft Teams', steps: ['Click “Present in a new window” below.', 'In the meeting, choose Share (or Share content) → Window.', 'Pick the “Neronote – Presenting” window.', 'Use the arrow keys or your clicker in that window to move between slides.'] },
  { app: 'Google Meet', steps: ['Click “Present in a new window”.', 'In Meet, click Present now → A window (or A tab).', 'Pick the “Neronote – Presenting” window.', 'Keep that window in front while you present.'] },
  { app: 'Zoom', steps: ['Click “Present in a new window”.', 'In Zoom, click Share Screen → choose the “Neronote – Presenting” window.', 'Tick “Optimize for video clip” only if slides contain video.', 'Drawings you make are visible to everyone.'] },
];

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (s: number) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;

/**
 * The notebook as slides: split at each top heading or `---`, big type, page
 * style kept. Arrow keys / clicker / swipe move between slides; the presenter
 * bar has the slide count, a timer and drawing tools. Drawings are temporary
 * unless saved to the notebook as an image.
 */
export function PresentMode({ title, body, style, external = false, canSaveDrawing, onSaveDrawing, onPresentInWindow, onClose }: {
  title: string; body: string; style: PageStyle;
  /** Rendered inside a separate window (for sharing in a meeting). */
  external?: boolean;
  canSaveDrawing: boolean;
  onSaveDrawing?: (slide: number, image: Blob) => Promise<void>;
  onPresentInWindow?: () => void;
  onClose: () => void;
}) {
  const slides = useMemo(() => splitSlides(body), [body]);
  const html = useMemo(() => slides.map(s => renderMarkdown(s)), [slides]);
  const [index, setIndex] = useState(0);
  const [tool, setTool] = useState<DrawTool>('none');
  const [color, setColor] = useState(DRAW_COLORS[0]);
  const [drawings, setDrawings] = useState<Record<number, Stroke[]>>({});
  const [history, setHistory] = useState<Record<number, Stroke[][]>>({});
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(true);
  const [guide, setGuide] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [isFull, setIsFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const last = slides.length - 1;
  const current = Math.min(index, last);
  const strokes = drawings[current] ?? [];
  const look = paperStyles(style, { fill: true });

  const go = useCallback((to: number) => setIndex(Math.max(0, Math.min(last, to))), [last]);
  const setStrokes = (next: Stroke[]) => {
    setHistory(h => ({ ...h, [current]: [...(h[current] ?? []), strokes].slice(-50) }));
    setDrawings(d => ({ ...d, [current]: next }));
  };
  const undo = () => {
    const stack = history[current] ?? [];
    if (!stack.length) return;
    setDrawings(d => ({ ...d, [current]: stack[stack.length - 1] }));
    setHistory(h => ({ ...h, [current]: stack.slice(0, -1) }));
  };
  const clear = () => { if (strokes.length) setStrokes([]); };

  const toggleFullscreen = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const doc = el.ownerDocument;
    if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  }, []);

  // Timer.
  useEffect(() => {
    if (!running) return;
    const view = root.current?.ownerDocument.defaultView ?? window;
    const t = view.setInterval(() => setSeconds(s => s + 1), 1000);
    return () => view.clearInterval(t);
  }, [running]);

  // Keyboard: arrows, PageUp/PageDown (clickers), space, tool shortcuts.
  useEffect(() => {
    const doc = root.current?.ownerDocument ?? document;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      // Space/Enter on a focused button press that button, not "next slide".
      if ((k === ' ' || k === 'Enter') && (e.target as HTMLElement)?.tagName === 'BUTTON') return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); go(current + 1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); go(current - 1); }
      else if (k === 'Home') go(0);
      else if (k === 'End') go(last);
      else if (k === 'Escape') { if (tool !== 'none') setTool('none'); else if (!doc.fullscreenElement) onClose(); }
      else if (k === 'f' || k === 'F') toggleFullscreen();
      else if (k === 'z' || k === 'Z') undo();
      else if (k === 'c' || k === 'C') clear();
      else {
        const hit = TOOLS.find(t => t.key === k.toUpperCase());
        if (hit) setTool(prev => (prev === hit.tool ? 'none' : hit.tool));
      }
    };
    const onFull = () => setIsFull(!!doc.fullscreenElement);
    doc.addEventListener('keydown', onKey);
    doc.addEventListener('fullscreenchange', onFull);
    return () => { doc.removeEventListener('keydown', onKey); doc.removeEventListener('fullscreenchange', onFull); };
  });

  // Hide the presenter bar when the mouse rests.
  useEffect(() => {
    const doc = root.current?.ownerDocument ?? document;
    let t: ReturnType<typeof setTimeout>;
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), 3000); };
    wake();
    doc.addEventListener('pointermove', wake);
    doc.addEventListener('keydown', wake);
    return () => { clearTimeout(t); doc.removeEventListener('pointermove', wake); doc.removeEventListener('keydown', wake); };
  }, []);

  const saveDrawing = async () => {
    if (!onSaveDrawing || !strokes.length) return;
    setSaving(true); setNotice('');
    try {
      const blob = await strokesToPng(strokes, 1600, 900, style.color || '#ffffff');
      if (!blob) throw new Error('Could not create the image');
      await onSaveDrawing(current, blob);
      setNotice('Drawing saved to the end of the notebook.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not save the drawing'); }
    finally { setSaving(false); }
  };

  const btn = 'inline-flex size-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-40 aria-pressed:bg-white/25 aria-pressed:text-white';
  const showBar = !idle || tool !== 'none' || guide;

  return (
    <div ref={root} role="dialog" aria-label={`Presenting ${title}`}
      className={`${external ? 'relative h-full' : 'fixed inset-0 z-[70]'} flex flex-col items-center justify-center bg-neutral-950 text-white`}
      style={{ cursor: idle && tool === 'none' ? 'none' : undefined }}>
      {/* 16:9 stage, as large as fits */}
      <div className="relative w-full flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4"
        onPointerDown={e => { if (tool === 'none') swipe.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={e => {
          const s = swipe.current; swipe.current = null;
          if (!s || tool !== 'none') return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - s.y)) go(current + (dx < 0 ? 1 : -1));
        }}>
        <div className="relative overflow-hidden rounded-md shadow-2xl"
          style={{ aspectRatio: '16 / 9', width: 'min(100%, calc((100vh - 5.5rem) * 16 / 9))', containerType: 'inline-size',
            ...look.paper, ...(style.color ? {} : { backgroundColor: 'var(--background)', color: 'var(--foreground)' }) }}>
          {look.bg && <div aria-hidden="true" style={look.bg} />}
          <div key={current} data-theme={look.tone}
            className="markdown-body present-slide absolute inset-0 overflow-auto"
            style={{ padding: '5cqw 6cqw', fontSize: 'clamp(12px, 2.3cqw, 44px)' }}
            dangerouslySetInnerHTML={{ __html: html[current] || `<h1>${title.replace(/[&<>"]/g, '')}</h1>` }} />
          <DrawingLayer strokes={strokes} onChange={setStrokes} tool={tool} color={color} />
        </div>
      </div>

      {/* Presenter bar */}
      <div className={`mb-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-1 rounded-2xl bg-neutral-900/95 px-2 py-1.5 shadow-xl ring-1 ring-white/10 transition-opacity ${showBar ? 'opacity-100' : 'opacity-0'}`}
        onFocus={() => setIdle(false)}>
        <button className={btn} onClick={() => go(current - 1)} disabled={current === 0} title="Previous (←)" aria-label="Previous slide"><ChevronLeft size={18} /></button>
        <span className="min-w-14 text-center font-mono text-xs tabular-nums" aria-live="polite">{current + 1} / {slides.length}</span>
        <button className={btn} onClick={() => go(current + 1)} disabled={current === last} title="Next (→)" aria-label="Next slide"><ChevronRight size={18} /></button>
        <span className="mx-1 h-6 w-px bg-white/15" />
        <button className="rounded-lg px-2 py-1 font-mono text-xs tabular-nums text-white/85 hover:bg-white/15" title="Click to pause or resume the timer"
          onClick={() => setRunning(r => !r)}>{running ? '' : '⏸ '}{clock(seconds)}</button>
        <button className={btn} onClick={() => setSeconds(0)} title="Reset timer" aria-label="Reset timer"><RotateCcw size={14} /></button>
        <span className="mx-1 h-6 w-px bg-white/15" />
        {TOOLS.map(t => (
          <button key={t.tool} className={btn} aria-pressed={tool === t.tool} onClick={() => setTool(t.tool)} title={`${t.label} (${t.key})`} aria-label={t.label}>
            <t.icon size={16} />
          </button>
        ))}
        {(tool === 'pen' || tool === 'highlighter') && DRAW_COLORS.map(c => (
          <button key={c} onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color === c}
            className="size-6 rounded-full ring-white/80 aria-pressed:ring-2" style={{ background: c, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.35)' }} />
        ))}
        <button className={btn} onClick={undo} disabled={!(history[current]?.length)} title="Undo (Z)" aria-label="Undo"><Undo2 size={16} /></button>
        <button className={btn} onClick={clear} disabled={!strokes.length} title="Clear slide (C)" aria-label="Clear drawing"><Trash2 size={16} /></button>
        {canSaveDrawing && onSaveDrawing && (
          <button className={btn} onClick={() => void saveDrawing()} disabled={!strokes.length || saving} title="Save this drawing to the notebook as an image" aria-label="Save drawing to notebook">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <ImageDown size={16} />}
          </button>
        )}
        <span className="mx-1 h-6 w-px bg-white/15" />
        {!external && onPresentInWindow && (
          <button className={btn} onClick={onPresentInWindow} title="Present in a new window (to share in Teams, Meet or Zoom)" aria-label="Present in a new window"><MonitorUp size={16} /></button>
        )}
        <button className={btn} aria-pressed={guide} onClick={() => setGuide(g => !g)} title="How to present in a meeting" aria-label="How to present in a meeting"><Video size={16} /></button>
        <button className={btn} onClick={toggleFullscreen} title="Fullscreen (F)" aria-label={isFull ? 'Leave fullscreen' : 'Fullscreen'}>{isFull ? <Shrink size={16} /> : <Expand size={16} />}</button>
        <button className={btn} onClick={onClose} title="Stop presenting (Esc)" aria-label="Stop presenting"><X size={18} /></button>
      </div>
      {notice && <p role="status" className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-neutral-900/95 px-4 py-1.5 text-xs ring-1 ring-white/10">{notice}</p>}

      {guide && (
        <div className="absolute bottom-16 left-1/2 z-20 max-h-[70vh] w-[min(560px,calc(100%-1rem))] -translate-x-1/2 overflow-auto rounded-2xl bg-neutral-900 p-4 text-sm shadow-2xl ring-1 ring-white/10">
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-2 font-semibold"><Presentation size={16} /> Present in a meeting</p>
            <button className={btn} onClick={() => setGuide(false)} aria-label="Close"><X size={16} /></button>
          </div>
          {!external && onPresentInWindow && (
            <button onClick={onPresentInWindow} className="mb-3 inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-neutral-900">
              <MonitorUp size={14} /> Present in a new window
            </button>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {GUIDES.map(g => (
              <div key={g.app}>
                <p className="mb-1 text-xs font-semibold text-white">{g.app}</p>
                <ol className="list-decimal space-y-1 pl-4 text-xs text-white/75">{g.steps.map(s => <li key={s}>{s}</li>)}</ol>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-white/60">Tip: sharing a window (not your whole screen) keeps your other apps private. Keys: ← → slides, P pen, H highlighter, L laser, E eraser, Z undo, C clear, F fullscreen, Esc stop.</p>
        </div>
      )}
    </div>
  );
}
