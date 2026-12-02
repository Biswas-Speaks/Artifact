import { useEffect, useRef } from 'react';

export type DrawTool = 'none' | 'pen' | 'highlighter' | 'laser' | 'eraser';
/** Points are stored as fractions of the slide (0..1) so drawings survive resizing. */
export type Stroke = { tool: 'pen' | 'highlighter'; color: string; size: number; points: [number, number][] };

export const DRAW_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#111827', '#ffffff'];

function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, w: number, h: number) {
  const pts = stroke.points;
  if (!pts.length) return;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.color;
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.35 : 1;
  ctx.lineWidth = stroke.size * (w / 1000);
  ctx.beginPath();
  ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
  if (pts.length === 1) ctx.lineTo(pts[0][0] * w + 0.1, pts[0][1] * h + 0.1);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, mx * w, my * h);
  }
  if (pts.length > 1) ctx.lineTo(pts[pts.length - 1][0] * w, pts[pts.length - 1][1] * h);
  ctx.stroke();
  ctx.restore();
}

/** Draw strokes onto a fresh canvas (for saving a drawing as an image). */
export function strokesToPng(strokes: Stroke[], width: number, height: number, background: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background; ctx.fillRect(0, 0, width, height);
  for (const s of strokes) paint(ctx, s, width, height);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

/**
 * Transparent canvas over a slide. With a tool selected it captures mouse,
 * touch and stylus input (pressure-aware); with 'none' clicks pass through.
 */
export function DrawingLayer({ strokes, onChange, tool, color }: {
  strokes: Stroke[]; onChange: (strokes: Stroke[]) => void; tool: DrawTool; color: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<Stroke | null>(null);
  const laser = useRef<{ x: number; y: number; t: number }[]>([]);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const frame = useRef(0);

  const redraw = () => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    for (const s of strokesRef.current) paint(ctx, s, w, h);
    if (live.current) paint(ctx, live.current, w, h);
    const now = performance.now();
    laser.current = laser.current.filter(p => now - p.t < 700);
    if (laser.current.length) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 1; i < laser.current.length; i++) {
        const a = laser.current[i - 1], b = laser.current[i];
        ctx.globalAlpha = Math.max(0, 1 - (now - b.t) / 700);
        ctx.strokeStyle = '#ff2d2d'; ctx.lineWidth = 6 * (w / 1000);
        ctx.shadowColor = '#ff2d2d'; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke();
      }
      const last = laser.current[laser.current.length - 1];
      ctx.globalAlpha = 1; ctx.fillStyle = '#ff2d2d';
      ctx.beginPath(); ctx.arc(last.x * w, last.y * h, 7 * (w / 1000) + 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(redraw);
    }
  };

  // Match the canvas to its box (and the screen's pixel density).
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const view = c.ownerDocument.defaultView || window;
    const fit = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(view.devicePixelRatio || 1, 2);
      c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr));
      redraw();
    };
    const observer = new (view as typeof window).ResizeObserver(fit);
    observer.observe(c);
    fit();
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(redraw, [strokes]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const erase = (p: [number, number]) => {
    const near = (s: Stroke) => s.points.some(q => Math.hypot(q[0] - p[0], (q[1] - p[1]) * 0.5625) < 0.015);
    const kept = strokesRef.current.filter(s => !near(s));
    if (kept.length !== strokesRef.current.length) onChange(kept);
  };

  return (
    <canvas ref={canvas} aria-hidden="true"
      className="absolute inset-0 z-10 h-full w-full"
      style={{ pointerEvents: tool === 'none' ? 'none' : 'auto', touchAction: tool === 'none' ? 'auto' : 'none',
        cursor: tool === 'eraser' ? 'cell' : tool === 'laser' ? 'none' : tool === 'none' ? 'default' : 'crosshair' }}
      onPointerDown={e => {
        if (tool === 'none') return;
        e.preventDefault();
        (e.target as Element).setPointerCapture(e.pointerId);
        const p = at(e);
        if (tool === 'eraser') { erase(p); return; }
        if (tool === 'laser') { laser.current.push({ x: p[0], y: p[1], t: performance.now() }); redraw(); return; }
        const pressure = e.pointerType === 'pen' && e.pressure ? 0.6 + e.pressure : 1;
        live.current = { tool, color, size: (tool === 'highlighter' ? 22 : 4) * pressure, points: [p] };
        redraw();
      }}
      onPointerMove={e => {
        if (tool === 'laser') { const p = at(e); laser.current.push({ x: p[0], y: p[1], t: performance.now() }); redraw(); return; }
        if (!e.buttons) return;
        const p = at(e);
        if (tool === 'eraser') { erase(p); return; }
        if (live.current) { live.current.points.push(p); redraw(); }
      }}
      onPointerUp={() => {
        if (live.current) { const s = live.current; live.current = null; onChange([...strokesRef.current, s]); }
      }}
      onPointerCancel={() => { live.current = null; redraw(); }}
    />
  );
}
