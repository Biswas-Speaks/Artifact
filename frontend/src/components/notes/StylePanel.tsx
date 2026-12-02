import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, ImagePlus, Loader2, X } from 'lucide-react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { FITS, PAGE_COLORS, PAGE_WIDTHS, PAPERS, paperStyles, textColorFor, type PageStyle } from '@/lib/note-style';

type Img = { id: string; name: string; url: string; bytes: number };
const WIDTH_LABEL = { narrow: 'Narrow', normal: 'Normal', wide: 'Wide', full: 'Full' } as const;
const PAPER_LABEL = { plain: 'Plain', lined: 'Lined', grid: 'Grid', dots: 'Dots' } as const;
const FIT_LABEL = { cover: 'Cover', contain: 'Fit', tile: 'Tile' } as const;

/** Upload an image file to the person's image library (counts toward the plan's image quota). */
export async function uploadImage(file: Blob, name: string): Promise<Img> {
  const form = new FormData();
  form.append('file', file, name);
  const res = await fetch('/api/images', { method: 'POST', credentials: 'include', body: form });
  const data = await res.json().catch(() => ({})) as Img & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

function Segmented<T extends string>({ label, value, options, labels, onChange, disabled }: {
  label: string; value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1.5 text-xs font-medium">{label}</legend>
      <div className="grid gap-1 rounded-lg bg-secondary p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(o => (
          <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}
            className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
            {labels[o]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Page design for a notebook: width, colour (text colour picked for
 * contrast), background image with opacity / fit / blur, paper, and whether
 * the published page uses it. Owners and editors change it; others only see.
 */
export function StylePanel({ style, canEdit, saving, onChange, onSaveTemplate, onClose }: {
  style: PageStyle; canEdit: boolean; saving: boolean;
  onChange: (next: PageStyle) => void;
  onSaveTemplate?: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [images, setImages] = useState<Img[] | null>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateState, setTemplateState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!canEdit) return;
    request<{ items: Img[] }>('/api/images').then(r => setImages(r.items)).catch(e => { setImages([]); setError(errorMessage(e)); });
  }, [canEdit]);

  const set = (patch: Partial<PageStyle>) => onChange({ ...style, ...patch });
  const setImage = (patch: Partial<NonNullable<PageStyle['image']>>) => style.image && set({ image: { ...style.image, ...patch } });
  const preview = paperStyles(style);
  const custom = style.color && !PAGE_COLORS.includes(style.color) ? style.color : null;

  return (
    <aside aria-label="Page style" className="h-fit space-y-5 rounded-xl border border-border bg-background p-4 xl:sticky xl:top-20">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Page style</h2>
        <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
          {saving ? <><Loader2 size={12} className="animate-spin" /> Saving</> : canEdit ? <><Check size={12} /> Saved</> : 'View only'}
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-secondary" aria-label="Close page style"><X size={14} /></button>
        </span>
      </div>
      {!canEdit && <p className="text-xs text-muted-foreground">Only the owner and editors can change the page style.</p>}

      <Segmented label="Page width" value={style.width} options={PAGE_WIDTHS} labels={WIDTH_LABEL} onChange={width => set({ width })} disabled={!canEdit} />

      <fieldset disabled={!canEdit}>
        <legend className="mb-1.5 text-xs font-medium">Page colour</legend>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!style.color} onClick={() => set({ color: null })} title="Follow light/dark theme"
            className="relative size-7 overflow-hidden rounded-full border border-border ring-accent ring-offset-2 ring-offset-background aria-pressed:ring-2"
            style={{ background: 'linear-gradient(135deg,#ffffff 50%,#1d1b26 50%)' }}>
            <span className="sr-only">Theme</span>
          </button>
          {PAGE_COLORS.map(c => (
            <button key={c} type="button" aria-pressed={style.color === c} onClick={() => set({ color: c })} title={c}
              className="size-7 rounded-full border border-border ring-accent ring-offset-2 ring-offset-background aria-pressed:ring-2" style={{ background: c }}>
              <span className="sr-only">{c}</span>
            </button>
          ))}
          <label title="Custom colour" className={`relative flex size-7 cursor-pointer items-center justify-center rounded-full border border-dashed border-border text-[10px] ring-accent ring-offset-2 ring-offset-background ${custom ? 'ring-2' : ''}`}
            style={custom ? { background: custom, color: textColorFor(custom) } : undefined}>
            +
            <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={style.color ?? '#ffffff'} onChange={e => set({ color: e.target.value })} aria-label="Custom page colour" />
          </label>
        </div>
        {style.color && <p className="mt-1.5 text-[11px] text-muted-foreground">Text colour is set automatically so it stays readable.</p>}
      </fieldset>

      <Segmented label="Paper" value={style.paper} options={PAPERS} labels={PAPER_LABEL} onChange={paper => set({ paper })} disabled={!canEdit} />

      <fieldset disabled={!canEdit} className="space-y-2">
        <legend className="mb-1.5 text-xs font-medium">Background image</legend>
        {canEdit && (
          <div className="grid max-h-40 grid-cols-4 gap-1.5 overflow-y-auto">
            <button type="button" onClick={() => set({ image: null })} aria-pressed={!style.image}
              className="flex aspect-square items-center justify-center rounded-md border border-border text-[10px] text-muted-foreground ring-accent aria-pressed:ring-2">None</button>
            {images === null && <span className="col-span-3 flex items-center gap-1 text-xs text-muted-foreground"><Loader2 size={12} className="animate-spin" /> Loading images</span>}
            {images?.map(img => (
              <button key={img.id} type="button" title={img.name} aria-pressed={style.image?.id === img.id}
                onClick={() => set({ image: { id: img.id, url: img.url, opacity: style.image?.opacity ?? 35, fit: style.image?.fit ?? 'cover', blur: style.image?.blur ?? 0 } })}
                className="aspect-square overflow-hidden rounded-md border border-border ring-accent aria-pressed:ring-2">
                <img src={img.url} alt={img.name} loading="lazy" className="size-full object-cover" />
              </button>
            ))}
            <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading}
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-[10px] text-muted-foreground hover:text-foreground">
              {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} Upload
            </button>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setUploading(true); setError('');
                uploadImage(file, file.name)
                  .then(img => { setImages(list => [img, ...(list ?? [])]); set({ image: { id: img.id, url: img.url, opacity: 35, fit: 'cover', blur: 0 } }); })
                  .catch(err => setError(errorMessage(err)))
                  .finally(() => setUploading(false));
              }} />
          </div>
        )}
        {canEdit && <p className="text-[11px] text-muted-foreground">Uses your image library; uploads count toward your plan's image storage.</p>}
        {style.image && (
          <div className="space-y-3 pt-1">
            <label className="block text-xs">
              <span className="flex justify-between"><span>Opacity</span><span className="font-mono text-muted-foreground">{style.image.opacity}%</span></span>
              <input type="range" min={0} max={100} value={style.image.opacity} onChange={e => setImage({ opacity: Number(e.target.value) })} className="mt-1 w-full accent-[var(--accent)]" />
            </label>
            <Segmented label="Fit" value={style.image.fit} options={FITS} labels={FIT_LABEL} onChange={fit => setImage({ fit })} disabled={!canEdit} />
            <label className="block text-xs">
              <span className="flex justify-between"><span>Blur</span><span className="font-mono text-muted-foreground">{style.image.blur}px</span></span>
              <input type="range" min={0} max={20} value={style.image.blur} onChange={e => setImage({ blur: Number(e.target.value) })} className="mt-1 w-full accent-[var(--accent)]" />
            </label>
          </div>
        )}
      </fieldset>

      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" className="mt-0.5" checked={style.publish} disabled={!canEdit} onChange={e => set({ publish: e.target.checked })} />
        <span>Use this style on the published page<span className="block text-muted-foreground">Takes effect the next time you publish.</span></span>
      </label>

      <div className="relative h-20 overflow-hidden rounded-lg border border-border" aria-hidden="true" style={preview.paper}>
        {preview.bg && <div style={preview.bg} />}
        <div className="relative p-3 text-xs"><b className="block">Preview</b>The quick brown fox jumps over the lazy dog.</div>
      </div>

      {onSaveTemplate && (
        <form className="space-y-1.5 border-t border-border pt-4" onSubmit={e => {
          e.preventDefault();
          if (!templateName.trim()) return;
          setTemplateState('saving'); setError('');
          onSaveTemplate(templateName.trim())
            .then(() => { setTemplateState('saved'); setTemplateName(''); })
            .catch(err => { setTemplateState('idle'); setError(errorMessage(err)); });
        }}>
          <label className="text-xs font-medium" htmlFor="tpl-name">Save as template</label>
          <p className="text-[11px] text-muted-foreground">Keeps this notebook's text and page style for new notebooks.</p>
          <div className="flex gap-1.5">
            <input id="tpl-name" maxLength={80} value={templateName} onChange={e => { setTemplateName(e.target.value); setTemplateState('idle'); }} placeholder="Template name"
              className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-base outline-none focus:border-accent sm:text-xs" />
            <Button size="sm" variant="outline" disabled={!templateName.trim() || templateState === 'saving'}>
              {templateState === 'saving' ? <Loader2 size={14} className="animate-spin" /> : templateState === 'saved' ? <Check size={14} /> : <BookmarkPlus size={14} />}
              {templateState === 'saved' ? 'Saved' : 'Save'}
            </Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </aside>
  );
}
