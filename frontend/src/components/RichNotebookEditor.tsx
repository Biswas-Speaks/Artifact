import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { RichEditorHandle } from '@/lib/affine';

/**
 * Rich editor for a notebook (open-source BlockSuite engine, credited on About). Mount it with a `key` that changes when a
 * different notebook (or a reloaded version) is shown: the editor imports
 * `markdown` once on mount and then reports edits through `onChange`.
 */
export function RichNotebookEditor({ markdown, onChange, readOnly, onUnavailable, tone }: {
  markdown: string;
  /** Force light/dark editor colours (a coloured page); default follows the app theme. */
  tone?: 'light' | 'dark';
  onChange: (markdown: string) => void;
  readOnly?: boolean;
  /** Called when the editor bundle fails to load, so the page can fall back. */
  onUnavailable?: (message: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<RichEditorHandle | null>(null);
  const changeRef = useRef(onChange);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => { changeRef.current = onChange; }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { mountRichEditor } = await import('@/lib/affine');
        if (cancelled || !host.current) return;
        const editor = await mountRichEditor(host.current, markdown, md => changeRef.current(md));
        if (cancelled) { editor.destroy(); return; }
        handle.current = editor;
        setStatus('ready');
      } catch (error) {
        if (cancelled) return;
        setStatus('error');
        onUnavailable?.(error instanceof Error ? error.message : 'The rich editor could not be loaded');
      }
    })();
    return () => { cancelled = true; handle.current?.destroy(); handle.current = null; };
    // Mount once per key; later prop changes are ignored on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { handle.current?.setReadonly(!!readOnly); }, [readOnly, status]);

  // AFFiNE themes key off data-theme; follow the app's light/dark toggle.
  const [theme, setTheme] = useState(() => tone ?? (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
  useEffect(() => {
    const root = document.documentElement;
    // BlockSuite's ThemeService reads <html data-theme>, so mirror it there too.
    const sync = () => {
      const next = tone ?? (root.classList.contains('dark') ? 'dark' : 'light');
      if (root.dataset.theme !== next) root.dataset.theme = next;
      setTheme(next);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => { observer.disconnect(); delete root.dataset.theme; };
  }, [tone]);

  return (
    <div className="relative min-h-[55vh]" data-theme={theme}>
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> Loading the editor…
        </div>
      )}
      {status === 'error' && (
        <p className="p-6 text-sm text-destructive">The rich editor could not be loaded. Use the Markdown tab instead — your notebook is unchanged.</p>
      )}
      <div ref={host} className={`affine-host px-2 ${status === 'ready' ? '' : 'invisible'}`} />
    </div>
  );
}
