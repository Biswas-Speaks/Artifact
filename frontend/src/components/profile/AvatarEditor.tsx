import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2, X, ZoomIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar } from './Avatar';
import type { User } from '@/lib/auth';

const OUT = 256;               // stored size (px, square)
const VIEW = 240;              // crop window on screen
const MAX_BYTES = 300 * 1024;  // server limit
const MAX_INPUT = 15 * 1024 * 1024;

/** Draw the visible square into a 256×256 canvas and encode it under the size limit. */
async function renderCrop(img: HTMLImageElement, zoom: number, offset: { x: number; y: number }): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = OUT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser cannot edit pictures');
  const base = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight);
  const scale = base * zoom * (OUT / VIEW);
  const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUT, OUT);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (OUT - w) / 2 + offset.x * (OUT / VIEW), (OUT - h) / 2 + offset.y * (OUT / VIEW), w, h);
  for (const [type, q] of [['image/webp', 0.88], ['image/webp', 0.7], ['image/jpeg', 0.85], ['image/jpeg', 0.6]] as const) {
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, type, q));
    // Some browsers silently return PNG for an unsupported type; the server checks bytes anyway.
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('That picture could not be made small enough. Try another one.');
}

export function AvatarEditor({ user, onChanged }: { user: User; onChanged: () => void | Promise<void> }) {
  const [src, setSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);

  const pick = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif|heic|heif|avif)$/i.test(file.type)) { setError('Choose a PNG, JPEG or WebP picture.'); return; }
    if (file.size > MAX_INPUT) { setError('That file is over 15 MB. Choose a smaller picture.'); return; }
    setZoom(1); setOffset({ x: 0, y: 0 });
    setSrc(URL.createObjectURL(file));
  };

  /** Keep the picture covering the whole crop window. */
  const clamp = useCallback((o: { x: number; y: number }, z = zoom) => {
    const img = imgRef.current;
    if (!img?.naturalWidth) return o;
    const base = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight);
    const mx = Math.max(0, (img.naturalWidth * base * z - VIEW) / 2);
    const my = Math.max(0, (img.naturalHeight * base * z - VIEW) / 2);
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) };
  }, [zoom]);

  const save = async () => {
    if (!imgRef.current) return;
    setBusy(true); setError(null);
    try {
      const blob = await renderCrop(imgRef.current, zoom, offset);
      const res = await fetch('/api/settings/avatar', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(json.error || `Upload failed (${res.status})`);
      setSrc(null);
      await onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true); setError(null);
    const res = await fetch('/api/settings/avatar', { method: 'DELETE', credentials: 'include' });
    setBusy(false);
    if (!res.ok) { setError('Could not remove the picture. Try again.'); return; }
    await onChanged();
  };

  const base = imgRef.current?.naturalWidth ? Math.max(VIEW / imgRef.current.naturalWidth, VIEW / imgRef.current.naturalHeight) : 1;

  return (
    <div>
      <div className="flex items-center gap-4">
        <Avatar user={user} size={72} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Camera size={14} /> {user.avatar_version ? 'Change picture' : 'Add picture'}
          </Button>
          {user.avatar_version > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => void remove()} disabled={busy}>
              <Trash2 size={14} /> Remove
            </Button>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
          onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">PNG, JPEG or WebP. Shown as a circle; you can zoom and move it before saving.</p>
      {error && !src && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}

      {src && (
        <div role="dialog" aria-modal="true" aria-label="Adjust profile picture"
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onKeyDown={e => { if (e.key === 'Escape') setSrc(null); }}>
          <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Adjust picture</h3>
              <button type="button" aria-label="Close" onClick={() => setSrc(null)} className="rounded p-1 text-muted-foreground hover:bg-secondary"><X size={16} /></button>
            </div>
            <div
              className="relative mx-auto touch-none overflow-hidden rounded-full bg-secondary ring-2 ring-accent/40"
              style={{ width: VIEW, height: VIEW, cursor: 'grab' }}
              onPointerDown={e => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }; }}
              onPointerMove={e => { const d = drag.current; if (d) setOffset(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y })); }}
              onPointerUp={() => { drag.current = null; }}
              onPointerCancel={() => { drag.current = null; }}>
              <img ref={imgRef} src={src} alt="" draggable={false}
                onLoad={() => setOffset({ x: 0, y: 0 })}
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none select-none"
                style={imgRef.current?.naturalWidth ? {
                  width: imgRef.current.naturalWidth * base * zoom,
                  height: imgRef.current.naturalHeight * base * zoom,
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                } : { opacity: 0 }} />
            </div>
            <label className="mt-4 flex items-center gap-3 text-sm">
              <ZoomIn size={16} className="text-muted-foreground" />
              <span className="sr-only">Zoom</span>
              <input type="range" min={1} max={3} step={0.01} value={zoom} className="w-full accent-[var(--accent)]"
                onChange={e => { const z = Number(e.target.value); setZoom(z); setOffset(o => clamp(o, z)); }} />
            </label>
            <p className="mt-1 text-center text-xs text-muted-foreground">Drag to move · slide to zoom</p>
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
            <div className="mt-5 flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setSrc(null)} disabled={busy}>Cancel</Button>
              <Button type="button" className="flex-1" onClick={() => void save()} disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} {busy ? 'Saving…' : 'Save picture'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
