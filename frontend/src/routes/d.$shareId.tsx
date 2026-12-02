import { createFileRoute, Link } from '@tanstack/react-router';
import { BrandLoader } from "@/components/loading/BrandLoader";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Maximize, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DiagramSvg } from '@/components/diagram/DiagramSvg';
import { BrandMark } from '@/components/svg';
import { asDiagram, bounds, type Diagram } from '@/lib/diagram/model';
import { exportDiagram } from '@/lib/diagram/export';

export const Route = createFileRoute('/d/$shareId')({ component: SharedDiagram });

type Shared = { title: string; data: Diagram; updatedAt: string; allowDownload: boolean; watermark: boolean; watermarkText: string };

/** Public, read-only view of a shared diagram (pan/zoom, optional downloads, embeddable with ?embed=1). */
function SharedDiagram() {
  const { shareId } = Route.useParams();
  const embed = new URLSearchParams(window.location.search).has('embed');
  const [d, setD] = useState<Shared | null>(null);
  const [error, setError] = useState('');
  const [vp, setVp] = useState({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ w: 800, h: 500 });
  const [busy, setBusy] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  useEffect(() => {
    fetch(`/api/public/diagrams/${encodeURIComponent(shareId)}`)
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'This link is not available'); return j; })
      .then(j => { setD({ ...j, data: asDiagram(j.data) }); document.title = `${j.title} — Biswa Diagram`; })
      .catch(e => setError(e.message));
  }, [shareId]);

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el); return () => ro.disconnect();
  }, [d]);

  const fit = useCallback(() => {
    if (!d) return;
    const b = bounds(d.data, 40);
    const zoom = Math.min(2, Math.max(0.2, Math.min(size.w / b.w, size.h / b.h)));
    setVp({ zoom, x: b.x - (size.w / zoom - b.w) / 2, y: b.y - (size.h / zoom - b.h) / 2 });
  }, [d, size]);
  useEffect(() => { fit(); }, [fit]);

  const zoom = (f: number) => setVp(v => {
    const z = Math.min(3, Math.max(0.2, v.zoom * f)), cx = size.w / 2, cy = size.h / 2;
    return { zoom: z, x: v.x + cx / v.zoom - cx / z, y: v.y + cy / v.zoom - cy / z };
  });
  const download = async (format: 'png' | 'pdf') => {
    if (!d) return;
    setBusy(format);
    try { await exportDiagram(format, d.data, d.title, d.watermark ? d.watermarkText : null); } finally { setBusy(''); }
  };

  if (error) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <BrandMark size={40} />
      <h1 className="font-display text-xl font-semibold">This diagram isn’t available</h1>
      <p className="text-sm text-muted-foreground">The link may have been turned off by its owner.</p>
      {!embed && <Button asChild variant="outline"><Link to="/">Go to Biswa Artifacts</Link></Button>}
    </div>
  );
  if (!d) return <div className="flex min-h-screen items-center justify-center"><BrandLoader messages={["Loading diagram…", "Almost there…"]} /></div>;

  return (
    <div className={`flex flex-col bg-background ${embed ? 'h-[100svh]' : 'h-[100svh]'}`}>
      {!embed && (
        <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-2.5">
          <Link to="/" aria-label="Biswa Artifacts"><BrandMark size={26} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-display text-base font-semibold">{d.title}</h1>
            <p className="text-[11px] text-muted-foreground">View only · updated {new Date(d.updatedAt).toLocaleDateString()}</p>
          </div>
          {d.allowDownload && (
            <div className="flex gap-1.5">
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void download('png')}>{busy === 'png' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} PNG</Button>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void download('pdf')}>{busy === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} PDF</Button>
            </div>
          )}
        </header>
      )}
      <div ref={wrap} className="relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-secondary/40"
        style={{ cursor: pan.current ? 'grabbing' : 'grab' }}
        onPointerDown={e => { pan.current = { x: e.clientX, y: e.clientY, vx: vp.x, vy: vp.y }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
        onPointerMove={e => { const p = pan.current; if (p) setVp(v => ({ ...v, x: p.vx - (e.clientX - p.x) / v.zoom, y: p.vy - (e.clientY - p.y) / v.zoom })); }}
        onPointerUp={() => { pan.current = null; }}
        onWheel={e => zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1)}>
        <DiagramSvg diagram={d.data} viewBox={{ x: vp.x, y: vp.y, w: size.w / vp.zoom, h: size.h / vp.zoom }} width="100%" height="100%"
          className="absolute inset-0" watermark={d.watermark ? d.watermarkText : null} />
        <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-lg border border-border bg-background p-1 shadow-sm">
          <button aria-label="Zoom out" className="flex size-7 items-center justify-center rounded hover:bg-secondary" onClick={() => zoom(1 / 1.2)}><Minus size={14} /></button>
          <span className="w-11 text-center text-xs tabular-nums">{Math.round(vp.zoom * 100)}%</span>
          <button aria-label="Zoom in" className="flex size-7 items-center justify-center rounded hover:bg-secondary" onClick={() => zoom(1.2)}><Plus size={14} /></button>
          <button aria-label="Fit to screen" className="flex size-7 items-center justify-center rounded hover:bg-secondary" onClick={fit}><Maximize size={14} /></button>
        </div>
        {embed && (
          <a href={window.location.pathname} target="_blank" rel="noreferrer" className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-xs shadow-sm">
            <BrandMark size={14} /> Open in Biswa
          </a>
        )}
      </div>
    </div>
  );
}
