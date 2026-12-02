import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { BrandLoader } from "@/components/loading/BrandLoader";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  AlignCenterVertical, AlignHorizontalJustifyCenter, AlignLeft, AlignStartHorizontal, ArrowLeft, Copy, Download, FileJson,
  Grid3x3, LayoutTemplate, Loader2, Magnet, Maximize, Minus, PanelLeft, PanelRight, Plus, Redo2, Search, Share2, Trash2, Undo2, Upload,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CopyButton } from '@/components/AiConnections';
import { DiagramSvg } from '@/components/diagram/DiagramSvg';
import { DiagramIcon, ICON_TINT } from '@/components/diagram/icons';
import {
  CATALOG, TEMPLATES, anchor, asDiagram, bounds, newNode, snap, uid,
  type DEdge, type DNode, type Diagram, type Point, type ShapeId, type Side,
} from '@/lib/diagram/model';
import { exportDiagram, readDiagramFile, type ExportFormat } from '@/lib/diagram/export';

export const Route = createFileRoute('/diagram/$id')({ component: DiagramEditor });

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';
type Share = { enabled: boolean; allowDownload: boolean; url: string | null };
type Drag =
  | { kind: 'pan'; start: Point; vp: { x: number; y: number } }
  | { kind: 'move'; start: Point; origin: Map<string, Point>; before: Diagram; moved: boolean }
  | { kind: 'resize'; id: string; start: Point; w: number; h: number; before: Diagram }
  | { kind: 'marquee'; start: Point; now: Point }
  | { kind: 'connect'; from: string; side: Side; now: Point };

const ZOOM_MIN = 0.2, ZOOM_MAX = 3;
const isTyping = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

function DiagramEditor() {
  const { id } = Route.useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  const [diagram, setDiagram] = useState<Diagram>({ version: 2, nodes: [], edges: [] });
  const [title, setTitle] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [watermark, setWatermark] = useState<string | null>(null);
  const [share, setShare] = useState<Share>({ enabled: false, allowDownload: true, url: null });

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hovered, setHovered] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [vp, setVp] = useState({ x: -40, y: -40, zoom: 1 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [grid, setGrid] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [past, setPast] = useState<Diagram[]>([]);
  const [future, setFuture] = useState<Diagram[]>([]);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [query, setQuery] = useState('');
  // Side panels start open on large screens and closed on phones/tablets.
  const [showPalette, setShowPalette] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const [showProps, setShowProps] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const [shareOpen, setShareOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState('');

  const wrapRef = useRef<HTMLDivElement>(null);
  const clipboard = useRef<{ nodes: DNode[]; edges: DEdge[] } | null>(null);
  const editSeq = useRef(0);
  const diagramRef = useRef(diagram); diagramRef.current = diagram;
  const titleRef = useRef(title); titleRef.current = title;

  // ── Load ────────────────────────────────────────────────────────────────────
  useEffect(() => { if (!loading && !user) void navigate({ to: '/login', search: { next: `/diagram/${id}` } as never }); }, [loading, user, navigate, id]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetch(`/api/diagrams/${id}`, { credentials: 'include' })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Could not open this diagram'); return d; })
      .then(d => {
        if (cancelled) return;
        const data = asDiagram(d.data);
        setDiagram(data); setTitle(d.title); setWatermark(d.watermark ? d.watermarkText : null); setShare(d.share);
        setLoaded(true);
        if (!data.nodes.length) setTemplatesOpen(true);
        document.title = `${d.title} — Diagram`;
      })
      .catch(e => !cancelled && setLoadError(e.message));
    return () => { cancelled = true; };
  }, [id, user]);

  // ── Canvas size / viewport ──────────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el); return () => ro.disconnect();
  }, [loaded]);
  const viewBox = { x: vp.x, y: vp.y, w: size.w / vp.zoom, h: size.h / vp.zoom };
  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: vp.x + (clientX - r.left) / vp.zoom, y: vp.y + (clientY - r.top) / vp.zoom };
  }, [vp]);
  const fit = useCallback((d: Diagram = diagramRef.current) => {
    const b = bounds(d, 60);
    const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(size.w / b.w, size.h / b.h, 1.4)));
    setVp({ zoom, x: b.x - (size.w / zoom - b.w) / 2, y: b.y - (size.h / zoom - b.h) / 2 });
  }, [size]);
  const fitted = useRef(false);
  useEffect(() => { if (loaded && !fitted.current && size.w > 100) { fitted.current = true; if (diagram.nodes.length) fit(); } }, [loaded, size, fit, diagram.nodes.length]);
  const zoomAt = (factor: number, cx = size.w / 2, cy = size.h / 2) => setVp(v => {
    const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom * factor));
    const wx = v.x + cx / v.zoom, wy = v.y + cy / v.zoom;
    return { zoom, x: wx - cx / zoom, y: wy - cy / zoom };
  });

  // ── History + autosave ──────────────────────────────────────────────────────
  const commit = useCallback((next: Diagram, before: Diagram = diagramRef.current) => {
    setPast(p => [...p.slice(-99), before]); setFuture([]);
    setDiagram(next); editSeq.current++; setSaveState('dirty');
  }, []);
  const undo = () => { if (!past.length) return; setFuture(f => [diagram, ...f]); setDiagram(past[past.length - 1]); setPast(p => p.slice(0, -1)); editSeq.current++; setSaveState('dirty'); };
  const redo = () => { if (!future.length) return; setPast(p => [...p, diagram]); setDiagram(future[0]); setFuture(f => f.slice(1)); editSeq.current++; setSaveState('dirty'); };

  const save = useCallback(async () => {
    const seq = editSeq.current;
    setSaveState('saving');
    try {
      const r = await fetch(`/api/diagrams/${id}`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: titleRef.current, data: diagramRef.current }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Save failed (${r.status})`);
      setSaveError(''); setSaveState(editSeq.current === seq ? 'saved' : 'dirty');
    } catch (e) { setSaveError(e instanceof Error ? e.message : 'Save failed'); setSaveState('error'); }
  }, [id]);
  useEffect(() => {
    if (saveState !== 'dirty' || drag) return;
    const t = setTimeout(() => void save(), 900);
    return () => clearTimeout(t);
  }, [saveState, diagram, title, drag, save]);
  useEffect(() => {
    if (saveState !== 'dirty' && saveState !== 'error') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [saveState]);

  // ── Mutations ───────────────────────────────────────────────────────────────
  const nodeMap = useMemo(() => new Map(diagram.nodes.map(n => [n.id, n])), [diagram.nodes]);
  const selNodes = diagram.nodes.filter(n => selected.has(n.id));
  const selEdge = selected.size === 1 ? diagram.edges.find(e => selected.has(e.id)) : undefined;
  const selNode = selNodes.length === 1 && selected.size === 1 ? selNodes[0] : undefined;

  const addNode = (shape: ShapeId, at?: Point, icon?: string) => {
    if (diagram.nodes.length >= CATALOG.limits.nodes) { setSaveError(`A diagram can have at most ${CATALOG.limits.nodes} nodes`); return; }
    const p = at ?? { x: vp.x + size.w / vp.zoom / 2, y: vp.y + size.h / vp.zoom / 2 };
    const node = newNode(shape, p.x, p.y, icon);
    commit({ ...diagram, nodes: [...diagram.nodes, node] });
    setSelected(new Set([node.id]));
    return node;
  };
  const updateNodes = (ids: Set<string>, patch: Partial<DNode> | ((n: DNode) => Partial<DNode>)) =>
    commit({ ...diagram, nodes: diagram.nodes.map(n => (ids.has(n.id) ? { ...n, ...(typeof patch === 'function' ? patch(n) : patch) } : n)) });
  const updateEdge = (eid: string, patch: Partial<DEdge>) =>
    commit({ ...diagram, edges: diagram.edges.map(e => (e.id === eid ? { ...e, ...patch } : e)) });
  const removeSelected = () => {
    if (!selected.size) return;
    commit({ ...diagram, nodes: diagram.nodes.filter(n => !selected.has(n.id)),
      edges: diagram.edges.filter(e => !selected.has(e.id) && !selected.has(e.from) && !selected.has(e.to)) });
    setSelected(new Set());
  };
  const duplicate = (src = { nodes: selNodes, edges: diagram.edges.filter(e => selected.has(e.from) && selected.has(e.to)) }, offset = 30) => {
    if (!src.nodes.length) return;
    const ids = new Map(src.nodes.map(n => [n.id, uid('n')]));
    const nodes = src.nodes.map(n => ({ ...n, id: ids.get(n.id)!, x: n.x + offset, y: n.y + offset }));
    const edges = src.edges.map(e => ({ ...e, id: uid('e'), from: ids.get(e.from)!, to: ids.get(e.to)! }));
    commit({ ...diagram, nodes: [...diagram.nodes, ...nodes], edges: [...diagram.edges, ...edges] });
    setSelected(new Set(nodes.map(n => n.id)));
  };
  const align = (mode: 'left' | 'center' | 'top' | 'middle') => {
    if (selNodes.length < 2) return;
    const minX = Math.min(...selNodes.map(n => n.x)), minY = Math.min(...selNodes.map(n => n.y));
    const cx = selNodes.reduce((s, n) => s + n.x + n.w / 2, 0) / selNodes.length;
    const cy = selNodes.reduce((s, n) => s + n.y + n.h / 2, 0) / selNodes.length;
    updateNodes(selected, n => mode === 'left' ? { x: minX } : mode === 'top' ? { y: minY } : mode === 'center' ? { x: snap(cx - n.w / 2, snapOn) } : { y: snap(cy - n.h / 2, snapOn) });
  };

  // ── Pointer interactions ────────────────────────────────────────────────────
  const onBackgroundDown = (e: RPointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    setEditing(null);
    const p = toWorld(e.clientX, e.clientY);
    if (e.shiftKey) setDrag({ kind: 'marquee', start: p, now: p });
    else { setSelected(new Set()); setDrag({ kind: 'pan', start: { x: e.clientX, y: e.clientY }, vp: { x: vp.x, y: vp.y } }); }
  };
  const onNodeDown = (e: RPointerEvent, n: DNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    let next = selected;
    if (e.shiftKey) { next = new Set(selected); next.has(n.id) ? next.delete(n.id) : next.add(n.id); }
    else if (!selected.has(n.id)) next = new Set([n.id]);
    setSelected(next);
    const origin = new Map(diagram.nodes.filter(x => next.has(x.id)).map(x => [x.id, { x: x.x, y: x.y }]));
    setDrag({ kind: 'move', start: toWorld(e.clientX, e.clientY), origin, before: diagram, moved: false });
  };
  const onEdgeDown = (e: RPointerEvent, edge: DEdge) => { e.stopPropagation(); setSelected(new Set([edge.id])); };
  const onPortDown = (e: RPointerEvent, n: DNode, side: Side) => { setDrag({ kind: 'connect', from: n.id, side, now: toWorld(e.clientX, e.clientY) }); };
  const onResizeDown = (e: RPointerEvent, n: DNode) => setDrag({ kind: 'resize', id: n.id, start: toWorld(e.clientX, e.clientY), w: n.w, h: n.h, before: diagram });

  useEffect(() => {
    if (!drag) return;
    const move = (ev: PointerEvent) => {
      if (drag.kind === 'pan') {
        setVp(v => ({ ...v, x: drag.vp.x - (ev.clientX - drag.start.x) / v.zoom, y: drag.vp.y - (ev.clientY - drag.start.y) / v.zoom }));
        return;
      }
      const p = toWorld(ev.clientX, ev.clientY);
      if (drag.kind === 'move') {
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        if (!drag.moved && Math.hypot(dx, dy) < 3 / vp.zoom) return;
        drag.moved = true;
        setDiagram(d => ({ ...d, nodes: d.nodes.map(n => { const o = drag.origin.get(n.id); return o ? { ...n, x: snap(o.x + dx, snapOn), y: snap(o.y + dy, snapOn) } : n; }) }));
      } else if (drag.kind === 'resize') {
        const w = Math.max(CATALOG.limits.minSize, snap(drag.w + p.x - drag.start.x, snapOn)), h = Math.max(CATALOG.limits.minSize, snap(drag.h + p.y - drag.start.y, snapOn));
        setDiagram(d => ({ ...d, nodes: d.nodes.map(n => (n.id === drag.id ? { ...n, w, h } : n)) }));
      } else setDrag({ ...drag, now: p });
    };
    const up = (ev: PointerEvent) => {
      if (drag.kind === 'move' && drag.moved) { setPast(p => [...p.slice(-99), drag.before]); setFuture([]); editSeq.current++; setSaveState('dirty'); }
      if (drag.kind === 'resize') { setPast(p => [...p.slice(-99), drag.before]); setFuture([]); editSeq.current++; setSaveState('dirty'); }
      if (drag.kind === 'marquee') {
        const x1 = Math.min(drag.start.x, drag.now.x), x2 = Math.max(drag.start.x, drag.now.x), y1 = Math.min(drag.start.y, drag.now.y), y2 = Math.max(drag.start.y, drag.now.y);
        setSelected(new Set(diagram.nodes.filter(n => n.x >= x1 && n.x + n.w <= x2 && n.y >= y1 && n.y + n.h <= y2).map(n => n.id)));
      }
      if (drag.kind === 'connect') {
        const p = toWorld(ev.clientX, ev.clientY);
        const target = [...diagram.nodes].reverse().find(n => n.id !== drag.from && p.x >= n.x - 8 && p.x <= n.x + n.w + 8 && p.y >= n.y - 8 && p.y <= n.y + n.h + 8);
        if (target) {
          const sides: Side[] = ['top', 'right', 'bottom', 'left'];
          const toSide = sides.reduce((best, s) => { const a = anchor(target, s), b = anchor(target, best); return Math.hypot(a.x - p.x, a.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? s : best; }, 'left' as Side);
          const edge: DEdge = { id: uid('e'), from: drag.from, to: target.id, label: '', style: 'solid', arrow: 'end', routing: 'orthogonal', fromSide: drag.side, toSide };
          commit({ ...diagram, edges: [...diagram.edges, edge] });
          setSelected(new Set([edge.id]));
        }
      }
      setDrag(null);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [drag, toWorld, vp.zoom, snapOn, diagram, commit]);

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      const r = wrapRef.current!.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
    } else setVp(v => ({ ...v, x: v.x + e.deltaX / v.zoom, y: v.y + e.deltaY / v.zoom }));
  };
  // Block browser page-zoom while ctrl+wheel zooms the canvas.
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const block = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); };
    el.addEventListener('wheel', block, { passive: false }); return () => el.removeEventListener('wheel', block);
  }, [loaded]);

  const onDoubleClick = (e: React.MouseEvent) => {
    const p = toWorld(e.clientX, e.clientY);
    const hit = [...diagram.nodes].reverse().find(n => p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h);
    if (hit) { setSelected(new Set([hit.id])); setEditing({ id: hit.id, text: hit.label }); return; }
    const node = addNode('rounded', p);
    if (node) setEditing({ id: node.id, text: node.label });
  };
  const finishEdit = () => {
    if (!editing) return;
    const n = nodeMap.get(editing.id);
    if (n && n.label !== editing.text) updateNodes(new Set([editing.id]), { label: editing.text.slice(0, CATALOG.limits.label) });
    setEditing(null);
  };

  // ── Keyboard ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || editing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); }
      else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelected(new Set(diagram.nodes.map(n => n.id))); }
      else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
      else if (mod && e.key.toLowerCase() === 'c') { clipboard.current = { nodes: selNodes, edges: diagram.edges.filter(x => selected.has(x.from) && selected.has(x.to)) }; }
      else if (mod && e.key.toLowerCase() === 'v') { if (clipboard.current) duplicate(clipboard.current, 40); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); }
      else if (e.key === 'Escape') { setSelected(new Set()); setDrag(null); }
      else if (e.key === 'Enter' && selNode) { e.preventDefault(); setEditing({ id: selNode.id, text: selNode.label }); }
      else if (e.key.startsWith('Arrow') && selNodes.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        updateNodes(selected, n => ({ x: n.x + dx, y: n.y + dy }));
      } else if (!mod && (e.key === '+' || e.key === '=')) zoomAt(1.2);
      else if (!mod && e.key === '-') zoomAt(1 / 1.2);
      else if (!mod && e.key === '0') fit();
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });

  // ── Export / import / share ─────────────────────────────────────────────────
  const doExport = async (format: ExportFormat) => {
    setExportOpen(false); setBusy(format);
    try { await exportDiagram(format, diagram, title, watermark); } catch (e) { setSaveError(e instanceof Error ? e.message : 'Export failed'); }
    finally { setBusy(''); }
  };
  const importFile = async (file: File) => {
    try {
      const { data } = await readDiagramFile(file);
      commit(asDiagram(data)); setSelected(new Set()); setTimeout(() => fit(asDiagram(data)), 0);
    } catch (e) { setSaveError(e instanceof Error ? `Import failed: ${e.message}` : 'Import failed'); }
  };
  /** Optimistic share toggle: update immediately, roll back if the server refuses. */
  const updateShare = async (patch: Partial<Share>) => {
    const prev = share;
    const next = { ...share, ...patch };
    setShare(next);
    try {
      const r = await fetch(`/api/diagrams/${id}/share`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next.enabled, allowDownload: next.allowDownload }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not update sharing');
      setShare(d);
    } catch (e) { setShare(prev); setSaveError(e instanceof Error ? e.message : 'Could not update sharing'); }
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  if (loadError) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-muted-foreground">{loadError}</p>
      <Button asChild><Link to="/diagrams"><ArrowLeft size={14} /> Back to diagrams</Link></Button>
    </div>
  );
  if (!loaded) return <div className="flex min-h-screen items-center justify-center"><BrandLoader messages={["Opening your diagram…", "Placing shapes…", "Almost there…"]} /></div>;

  const q = query.trim().toLowerCase();
  const shapes = CATALOG.shapes.filter(s => !q || s.label.toLowerCase().includes(q));
  const icons = CATALOG.icons.filter(i => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
  const iconGroups = [...new Set(icons.map(i => i.group))];
  const marquee = drag?.kind === 'marquee' ? drag : null;
  const connecting = drag?.kind === 'connect' ? drag : null;
  const connectFrom = connecting ? nodeMap.get(connecting.from) : undefined;
  const editNode = editing ? nodeMap.get(editing.id) : undefined;

  const statusText = { saved: 'Saved', dirty: 'Unsaved', saving: 'Saving…', error: 'Not saved' }[saveState];
  const statusTone = { saved: 'bg-emerald-500', dirty: 'bg-amber-500', saving: 'bg-amber-500 animate-pulse', error: 'bg-destructive' }[saveState];

  return (
    <div className="flex h-[100svh] flex-col overflow-hidden bg-background">
      {/* ── Top bar ───────────────────────────────────────────── */}
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-background px-3 py-2">
        <Button asChild variant="ghost" size="sm"><Link to="/diagrams"><ArrowLeft size={15} /><span className="hidden sm:inline">Diagrams</span></Link></Button>
        <input aria-label="Diagram title" value={title} maxLength={200}
          onChange={e => { setTitle(e.target.value); editSeq.current++; setSaveState('dirty'); }}
          className="min-w-[8rem] max-w-[16rem] flex-1 rounded-md bg-transparent px-2 py-1 font-display text-base font-semibold outline-none hover:bg-secondary focus:bg-secondary" />
        <span role="status" aria-live="polite" className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex" title={saveError || undefined}>
          <span className={`size-1.5 rounded-full ${statusTone}`} />{statusText}
        </span>
        <div className="mx-1 hidden h-5 w-px bg-border md:block" />
        <span className="hidden sm:contents">
          <ToolButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!past.length}><Undo2 size={16} /></ToolButton>
          <ToolButton label="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!future.length}><Redo2 size={16} /></ToolButton>
        </span>
        <div className="flex items-center rounded-md border border-border">
          <ToolButton label="Zoom out (-)" onClick={() => zoomAt(1 / 1.2)}><Minus size={15} /></ToolButton>
          <button className="w-12 text-center text-xs tabular-nums" onClick={() => setVp(v => ({ ...v, zoom: 1 }))} title="Reset zoom">{Math.round(vp.zoom * 100)}%</button>
          <ToolButton label="Zoom in (+)" onClick={() => zoomAt(1.2)}><Plus size={15} /></ToolButton>
        </div>
        <ToolButton label="Fit to screen (0)" onClick={() => fit()}><Maximize size={16} /></ToolButton>
        <span className="hidden sm:contents">
          <ToolButton label="Grid" active={grid} onClick={() => setGrid(g => !g)}><Grid3x3 size={16} /></ToolButton>
          <ToolButton label="Snap to grid" active={snapOn} onClick={() => setSnapOn(s => !s)}><Magnet size={16} /></ToolButton>
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <ToolButton label="Templates" onClick={() => setTemplatesOpen(true)}><LayoutTemplate size={16} /></ToolButton>
          <label className="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground" title="Import JSON">
            <Upload size={16} /><input type="file" accept="application/json,.json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
          </label>
          <div className="relative">
            <Button size="sm" variant="outline" onClick={() => setExportOpen(o => !o)} aria-expanded={exportOpen} disabled={!!busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export
            </Button>
            {exportOpen && (
              <div className="absolute right-0 top-10 z-30 w-56 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-lg">
                {([['pdf', 'PDF document'], ['png', 'PNG image (2×)'], ['svg', 'SVG vector'], ['json', 'JSON (re-importable)']] as [ExportFormat, string][]).map(([f, label]) => (
                  <button key={f} onClick={() => void doExport(f)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">
                    {f === 'json' ? <FileJson size={15} /> : <Download size={15} />}{label}
                  </button>
                ))}
                {watermark && <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">Free plan exports include a “{watermark}” watermark. <Link to="/pricing" className="underline">Upgrade</Link> to remove it.</p>}
              </div>
            )}
          </div>
          <Button size="sm" onClick={() => setShareOpen(true)}><Share2 size={14} /> Share</Button>
        </div>
      </header>
      {saveError && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
          <span>{saveError}</span>
          <button className="underline" onClick={() => { setSaveError(''); if (saveState === 'error') void save(); }}>{saveState === 'error' ? 'Retry' : 'Dismiss'}</button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {/* ── Palette ─────────────────────────────────────────── */}
        {showPalette && (
          <aside className="absolute inset-y-0 left-0 z-20 flex w-64 flex-col border-r border-border bg-background/95 backdrop-blur md:static md:bg-background" aria-label="Shapes and icons">
            <div className="border-b border-border p-2">
              <label className="relative block">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search shapes & icons"
                  className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-2 text-sm outline-none focus:border-accent" />
              </label>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {shapes.length > 0 && <p className="px-1 pb-1 pt-1 font-mono text-[10px] text-muted-foreground">SHAPES</p>}
              <div className="grid grid-cols-4 gap-1">
                {shapes.filter(s => s.id !== 'icon').map(s => (
                  <button key={s.id} title={s.label} draggable onDragStart={e => e.dataTransfer.setData('application/x-biswa', JSON.stringify({ shape: s.id }))}
                    onClick={() => addNode(s.id as ShapeId)} className="flex aspect-square items-center justify-center rounded-lg border border-transparent hover:border-border hover:bg-secondary">
                    <ShapePreview shape={s.id as ShapeId} />
                  </button>
                ))}
              </div>
              {iconGroups.map(g => (
                <div key={g}>
                  <p className="px-1 pb-1 pt-3 font-mono text-[10px] uppercase text-muted-foreground">{g}</p>
                  <div className="grid grid-cols-4 gap-1">
                    {icons.filter(i => i.group === g).map(i => (
                      <button key={i.id} title={i.label} draggable onDragStart={e => e.dataTransfer.setData('application/x-biswa', JSON.stringify({ shape: 'icon', icon: i.id }))}
                        onClick={() => addNode('icon', undefined, i.id)}
                        className="flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border border-transparent hover:border-border hover:bg-secondary"
                        style={{ color: ICON_TINT[i.group] }}>
                        <DiagramIcon id={i.id} size={20} />
                        <span className="w-full truncate px-0.5 text-center text-[9px] leading-tight text-muted-foreground">{i.label.replace(/ \(.*\)$/, '')}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="border-t border-border p-2 text-[10px] leading-relaxed text-muted-foreground">
              Click or drag to add · drag the blue dots to connect · double-click to edit text · Shift+drag to select · Ctrl+wheel to zoom
            </p>
          </aside>
        )}

        {/* ── Canvas ──────────────────────────────────────────── */}
        <div ref={wrapRef} className="relative min-w-0 flex-1 touch-none select-none overflow-hidden bg-secondary/40"
          onWheel={onWheel} onDoubleClick={onDoubleClick}
          onDragOver={e => { if (e.dataTransfer.types.includes('application/x-biswa')) e.preventDefault(); }}
          onDrop={e => {
            const raw = e.dataTransfer.getData('application/x-biswa'); if (!raw) return;
            e.preventDefault();
            const { shape, icon } = JSON.parse(raw) as { shape: ShapeId; icon?: string };
            addNode(shape, toWorld(e.clientX, e.clientY), icon);
          }}
          style={{
            cursor: drag?.kind === 'pan' ? 'grabbing' : 'default',
            backgroundImage: grid ? 'radial-gradient(circle, color-mix(in oklab, var(--foreground) 18%, transparent) 1px, transparent 1px)' : undefined,
            backgroundSize: `${20 * vp.zoom}px ${20 * vp.zoom}px`,
            backgroundPosition: `${-vp.x * vp.zoom}px ${-vp.y * vp.zoom}px`,
          }}>
          <DiagramSvg diagram={diagram} viewBox={viewBox} width="100%" height="100%" className="absolute inset-0"
            background="transparent" watermark={watermark} selected={selected} hovered={hovered} editingId={editing?.id} showPorts
            onBackgroundDown={onBackgroundDown} onNodeDown={onNodeDown} onEdgeDown={onEdgeDown} onPortDown={onPortDown} onResizeDown={onResizeDown}
            onNodeEnter={n => setHovered(n.id)} onNodeLeave={() => setHovered(null)}
            overlay={<>
              {marquee && <rect x={Math.min(marquee.start.x, marquee.now.x)} y={Math.min(marquee.start.y, marquee.now.y)}
                width={Math.abs(marquee.now.x - marquee.start.x)} height={Math.abs(marquee.now.y - marquee.start.y)}
                fill="#3b82f6" fillOpacity={0.08} stroke="#3b82f6" strokeDasharray="4 3" pointerEvents="none" />}
              {connecting && connectFrom && (() => { const a = anchor(connectFrom, connecting.side); return (
                <path d={`M${a.x},${a.y} L${connecting.now.x},${connecting.now.y}`} stroke="#3b82f6" strokeWidth={2} strokeDasharray="6 4" fill="none" pointerEvents="none" />); })()}
            </>} />

          {editing && editNode && (
            <textarea autoFocus aria-label="Edit label" value={editing.text}
              onChange={e => setEditing({ ...editing, text: e.target.value })}
              onBlur={finishEdit}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishEdit(); } if (e.key === 'Escape') setEditing(null); }}
              className="absolute z-10 resize-none rounded-md border-2 border-accent bg-background p-1 text-center text-sm shadow-lg outline-none"
              style={{
                left: (editNode.x - vp.x) * vp.zoom, top: (editNode.y - vp.y) * vp.zoom + (editNode.shape === 'icon' ? editNode.h * vp.zoom * 0.55 : 0),
                width: editNode.w * vp.zoom, height: Math.max(36, (editNode.shape === 'icon' ? editNode.h * 0.45 : editNode.h) * vp.zoom),
                fontSize: Math.max(11, (editNode.fontSize ?? 14) * vp.zoom),
              }} />
          )}

          {diagram.nodes.length === 0 && !templatesOpen && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center text-sm text-muted-foreground">
              <p>Drag a shape from the left, or double-click anywhere to add a box.</p>
            </div>
          )}

          <div className="absolute bottom-3 left-3 flex items-center gap-1">
            <ToolButton label="Toggle shapes panel" active={showPalette} onClick={() => setShowPalette(s => !s)} framed><PanelLeft size={16} /></ToolButton>
            <ToolButton label="Toggle properties panel" active={showProps} onClick={() => setShowProps(s => !s)} framed><PanelRight size={16} /></ToolButton>
            <span className="pointer-events-none ml-1 rounded-md bg-background/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur">
              {diagram.nodes.length} nodes · {diagram.edges.length} links
            </span>
          </div>
        </div>

        {/* ── Properties ──────────────────────────────────────── */}
        {showProps && (
          <aside className="absolute inset-y-0 right-0 z-20 w-72 overflow-y-auto border-l border-border bg-background/95 p-4 text-sm backdrop-blur lg:static lg:bg-background" aria-label="Properties">
            {selNode ? (
              <NodeProps node={selNode} onChange={patch => updateNodes(new Set([selNode.id]), patch)} onDelete={removeSelected} onDuplicate={() => duplicate()} />
            ) : selEdge ? (
              <EdgeProps edge={selEdge} onChange={patch => updateEdge(selEdge.id, patch)} onDelete={removeSelected} />
            ) : selNodes.length > 1 ? (
              <div className="space-y-4">
                <h2 className="font-semibold">{selNodes.length} items selected</h2>
                <div className="grid grid-cols-4 gap-1">
                  <ToolButton label="Align left" onClick={() => align('left')} framed><AlignLeft size={16} /></ToolButton>
                  <ToolButton label="Align centers" onClick={() => align('center')} framed><AlignCenterVertical size={16} /></ToolButton>
                  <ToolButton label="Align top" onClick={() => align('top')} framed><AlignStartHorizontal size={16} /></ToolButton>
                  <ToolButton label="Align middles" onClick={() => align('middle')} framed><AlignHorizontalJustifyCenter size={16} /></ToolButton>
                </div>
                <ColorRow label="Fill" value={undefined} onChange={fill => updateNodes(selected, { fill })} />
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => duplicate()}><Copy size={14} /> Duplicate</Button>
                  <Button size="sm" variant="outline" className="text-destructive" onClick={removeSelected}><Trash2 size={14} /> Delete</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-muted-foreground">
                <h2 className="font-semibold text-foreground">Diagram</h2>
                <p>Select a shape or link to edit it. Drag from the blue dots on a shape to connect it to another.</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                  {[['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'], ['Ctrl+C / Ctrl+V', 'Copy / paste'], ['Ctrl+D', 'Duplicate'], ['Delete', 'Remove'],
                    ['Enter', 'Edit label'], ['Arrows', 'Nudge (Shift = 10px)'], ['Ctrl+A', 'Select all'], ['Shift+drag', 'Box select'],
                    ['Ctrl+wheel', 'Zoom'], ['0', 'Fit to screen']].map(([k, v]) => (
                    <Fragment key={k}><dt className="font-mono text-foreground">{k}</dt><dd>{v}</dd></Fragment>
                  ))}
                </dl>
                {watermark && <p className="rounded-lg border border-border p-3 text-xs">Free plan: exports and shared links show a “{watermark}” watermark. <Link to="/pricing" className="underline">Upgrade</Link> to remove it.</p>}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* ── Templates ─────────────────────────────────────────── */}
      <Dialog open={templatesOpen} onOpenChange={setTemplatesOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>Start from a template</DialogTitle>
          <DialogDescription>{diagram.nodes.length ? 'This replaces the current canvas (you can undo).' : 'Pick a starting point — you can change everything.'}</DialogDescription>
          <div className="grid gap-3 sm:grid-cols-2">
            {TEMPLATES.map(t => {
              const d = t.build();
              return (
                <button key={t.id} onClick={() => { if (t.id !== 'blank' || diagram.nodes.length) { commit(d); setSelected(new Set()); setTimeout(() => fit(d), 0); } setTemplatesOpen(false); }}
                  className="overflow-hidden rounded-xl border border-border text-left transition hover:border-accent hover:shadow-md">
                  <div className="h-32 bg-secondary/40">
                    {d.nodes.length ? <DiagramSvg diagram={d} viewBox={bounds(d, 30)} width="100%" height="100%" /> : <div className="flex h-full items-center justify-center text-3xl text-muted-foreground">+</div>}
                  </div>
                  <div className="p-3"><p className="font-medium">{t.name}</p><p className="text-xs text-muted-foreground">{t.description}</p></div>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Share ─────────────────────────────────────────────── */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-lg">
          <DialogTitle>Share “{title}”</DialogTitle>
          <DialogDescription>Anyone with the link can view the diagram. They can’t edit it or see your other work.</DialogDescription>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span><span className="block font-medium">Public view link</span><span className="text-xs text-muted-foreground">{share.enabled ? 'On — anyone with the link can view' : 'Off — only you can see this diagram'}</span></span>
            <input type="checkbox" className="size-5" checked={share.enabled} onChange={e => void updateShare({ enabled: e.target.checked })} />
          </label>
          {share.enabled && share.url && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 p-2 pl-3">
                <code className="min-w-0 flex-1 break-all text-xs">{share.url}</code><CopyButton value={share.url} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={share.allowDownload} onChange={e => void updateShare({ allowDownload: e.target.checked })} />
                Let viewers download PNG / PDF
              </label>
              <div>
                <p className="mb-1 text-xs font-medium">Embed on a website</p>
                <div className="flex items-start gap-2 rounded-lg border border-border bg-secondary/40 p-2 pl-3">
                  <code className="min-w-0 flex-1 break-all text-[11px]">{`<iframe src="${share.url}?embed=1" width="800" height="500" style="border:0" loading="lazy"></iframe>`}</code>
                  <CopyButton value={`<iframe src="${share.url}?embed=1" width="800" height="500" style="border:0" loading="lazy"></iframe>`} />
                </div>
              </div>
              <a href={share.url} target="_blank" rel="noreferrer" className="text-sm underline">Open the shared view</a>
            </div>
          )}
          {watermark && <p className="text-xs text-muted-foreground">Free plan: shared views show a “{watermark}” watermark.</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Small components ──────────────────────────────────────────────────────────

function ToolButton({ label, onClick, disabled, active, framed, children }: {
  label: string; onClick: () => void; disabled?: boolean; active?: boolean; framed?: boolean; children: React.ReactNode;
}) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} onClick={onClick} disabled={disabled}
      className={`flex size-8 items-center justify-center rounded-md transition-colors disabled:opacity-35 ${active ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'} ${framed ? 'border border-border bg-background' : ''}`}>
      {children}
    </button>
  );
}

function ShapePreview({ shape }: { shape: ShapeId }) {
  const node: DNode = { id: 'p', shape, label: '', x: 0, y: 0, w: shape === 'text' ? 60 : 60, h: shape === 'text' ? 24 : 40 };
  if (shape === 'text') return <span className="font-serif text-lg font-semibold text-muted-foreground">T</span>;
  return <DiagramSvg diagram={{ version: 2, nodes: [node], edges: [] }} viewBox={{ x: -4, y: -4, w: 68, h: 48 }} width={40} height={30} />;
}

const field = 'w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus:border-accent';

function ColorRow({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1">
        <button title="Default" onClick={() => onChange(undefined)} className={`size-6 rounded-md border text-[10px] ${!value ? 'ring-2 ring-accent' : ''}`}>∅</button>
        {CATALOG.colors.map(c => (
          <button key={c} title={c} onClick={() => onChange(c)} className={`size-6 rounded-md border border-border ${value === c ? 'ring-2 ring-accent ring-offset-1' : ''}`} style={{ background: c }} />
        ))}
      </div>
    </div>
  );
}

function NodeProps({ node, onChange, onDelete, onDuplicate }: { node: DNode; onChange: (p: Partial<DNode>) => void; onDelete: () => void; onDuplicate: () => void }) {
  const [label, setLabel] = useState(node.label);
  useEffect(() => setLabel(node.label), [node.id, node.label]);
  const meta = node.meta ?? {};
  const setMeta = (k: keyof NonNullable<DNode['meta']>, v: string) => onChange({ meta: { ...meta, [k]: v } });
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">{node.shape === 'icon' ? CATALOG.icons.find(i => i.id === node.icon)?.label : CATALOG.shapes.find(s => s.id === node.shape)?.label}</h2>
      <label className="block text-xs font-medium text-muted-foreground">Label
        <textarea rows={2} value={label} maxLength={CATALOG.limits.label} onChange={e => setLabel(e.target.value)} onBlur={() => label !== node.label && onChange({ label })} className={`${field} mt-1 resize-y`} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-medium text-muted-foreground">Shape
          <select value={node.shape} onChange={e => onChange({ shape: e.target.value as ShapeId, ...(e.target.value === 'icon' && !node.icon ? { icon: 'server' } : {}) })} className={`${field} mt-1`}>
            {CATALOG.shapes.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">Text size
          <input type="number" min={8} max={72} value={node.fontSize ?? 14} onChange={e => onChange({ fontSize: Math.min(72, Math.max(8, Number(e.target.value) || 14)) })} className={`${field} mt-1`} />
        </label>
      </div>
      {node.shape === 'icon' && (
        <label className="block text-xs font-medium text-muted-foreground">Icon
          <select value={node.icon} onChange={e => onChange({ icon: e.target.value })} className={`${field} mt-1`}>
            {CATALOG.icons.map(i => <option key={i.id} value={i.id}>{i.group} · {i.label}</option>)}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-medium text-muted-foreground">Width<input type="number" value={node.w} min={20} max={2000} onChange={e => onChange({ w: Math.max(20, Number(e.target.value) || node.w) })} className={`${field} mt-1`} /></label>
        <label className="text-xs font-medium text-muted-foreground">Height<input type="number" value={node.h} min={20} max={2000} onChange={e => onChange({ h: Math.max(20, Number(e.target.value) || node.h) })} className={`${field} mt-1`} /></label>
      </div>
      <ColorRow label={node.shape === 'icon' ? 'Tile' : 'Fill'} value={node.fill} onChange={fill => onChange({ fill })} />
      <ColorRow label={node.shape === 'icon' ? 'Icon colour' : 'Border'} value={node.stroke} onChange={stroke => onChange({ stroke })} />
      <ColorRow label="Text" value={node.textColor} onChange={textColor => onChange({ textColor })} />
      <details className="rounded-lg border border-border p-2" open={!!(meta.ip || meta.model || meta.url || meta.notes)}>
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Details (IP, model, link, notes)</summary>
        <div className="mt-2 space-y-2">
          <input placeholder="IP address" defaultValue={meta.ip} onBlur={e => e.target.value !== (meta.ip ?? '') && setMeta('ip', e.target.value)} className={field} />
          <input placeholder="Model" defaultValue={meta.model} onBlur={e => e.target.value !== (meta.model ?? '') && setMeta('model', e.target.value)} className={field} />
          <input placeholder="https://link" defaultValue={meta.url} onBlur={e => e.target.value !== (meta.url ?? '') && setMeta('url', e.target.value)} className={field} />
          <textarea placeholder="Notes" rows={3} defaultValue={meta.notes} onBlur={e => e.target.value !== (meta.notes ?? '') && setMeta('notes', e.target.value)} className={field} />
        </div>
      </details>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={onDuplicate}><Copy size={14} /> Duplicate</Button>
        <Button size="sm" variant="outline" className="text-destructive" onClick={onDelete}><Trash2 size={14} /> Delete</Button>
      </div>
    </div>
  );
}

function EdgeProps({ edge, onChange, onDelete }: { edge: DEdge; onChange: (p: Partial<DEdge>) => void; onDelete: () => void }) {
  const [label, setLabel] = useState(edge.label);
  useEffect(() => setLabel(edge.label), [edge.id, edge.label]);
  const opts = <T extends string>(values: readonly T[], value: T, key: keyof DEdge) => (
    <div className="flex rounded-md border border-border p-0.5">
      {values.map(v => <button key={v} onClick={() => onChange({ [key]: v } as Partial<DEdge>)} className={`flex-1 rounded px-1.5 py-1 text-xs capitalize ${value === v ? 'bg-secondary font-medium' : 'text-muted-foreground'}`}>{v}</button>)}
    </div>
  );
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Link</h2>
      <label className="block text-xs font-medium text-muted-foreground">Label
        <input value={label} maxLength={CATALOG.limits.label} onChange={e => setLabel(e.target.value)} onBlur={() => label !== edge.label && onChange({ label })}
          onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder="e.g. 1 Gbps, HTTPS, yes" className={`${field} mt-1`} />
      </label>
      <div><p className="mb-1 text-xs font-medium text-muted-foreground">Line</p>{opts(['solid', 'dashed', 'dotted'] as const, edge.style, 'style')}</div>
      <div><p className="mb-1 text-xs font-medium text-muted-foreground">Arrows</p>{opts(['end', 'start', 'both', 'none'] as const, edge.arrow, 'arrow')}</div>
      <div><p className="mb-1 text-xs font-medium text-muted-foreground">Routing</p>{opts(['orthogonal', 'straight', 'curved'] as const, edge.routing, 'routing')}</div>
      <ColorRow label="Colour" value={edge.color} onChange={color => onChange({ color })} />
      <Button size="sm" variant="outline" onClick={() => onChange({ from: edge.to, to: edge.from, fromSide: edge.toSide, toSide: edge.fromSide })}>Reverse direction</Button>
      <Button size="sm" variant="outline" className="ml-2 text-destructive" onClick={onDelete}><Trash2 size={14} /> Delete</Button>
    </div>
  );
}
