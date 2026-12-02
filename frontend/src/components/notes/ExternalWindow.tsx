import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type DocumentPiP = { requestWindow(options?: { width?: number; height?: number; disallowReturnToOpener?: boolean }): Promise<Window>; window: Window | null };
const pip = (): DocumentPiP | undefined => (window as unknown as { documentPictureInPicture?: DocumentPiP }).documentPictureInPicture;

/** Document Picture-in-Picture (Chrome/Edge 116+): a window that floats above other apps. */
export const canFloatAboveApps = () => typeof window !== 'undefined' && !!pip();

/** Copy the app's stylesheets and theme into another window's document. */
function adoptStyles(target: Window) {
  const doc = target.document;
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules).map(r => r.cssText).join('\n');
      const style = doc.createElement('style');
      style.textContent = css;
      doc.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = doc.createElement('link');
        link.rel = 'stylesheet'; link.href = sheet.href;
        doc.head.appendChild(link);
      }
    }
  }
  doc.documentElement.className = document.documentElement.className;
  doc.body.className = 'bg-background text-foreground antialiased';
  doc.body.style.margin = '0';
}

/**
 * Open a separate window (a normal popup, or a Picture-in-Picture window) and
 * return its body to render into with a portal. Must be called from a click.
 */
export async function openExternalWindow(kind: 'popup' | 'pip', { title, width, height }: { title: string; width: number; height: number }): Promise<Window | null> {
  let win: Window | null = null;
  if (kind === 'pip' && pip()) {
    win = await pip()!.requestWindow({ width, height });
  } else {
    const left = Math.max(0, (window.screen.availWidth - width) / 2);
    const top = Math.max(0, (window.screen.availHeight - height) / 2);
    win = window.open('', `neronote-${kind}-${Date.now()}`, `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
  }
  if (!win) return null;
  win.document.title = title;
  if (!win.document.head.querySelector('meta[name=viewport]')) {
    const meta = win.document.createElement('meta');
    meta.name = 'viewport'; meta.content = 'width=device-width,initial-scale=1';
    win.document.head.appendChild(meta);
  }
  adoptStyles(win);
  return win;
}

/**
 * Render children into an already opened window. Calls `onClose` when the
 * person closes that window, and closes it when this component unmounts.
 */
export function ExternalWindow({ win, onClose, children }: { win: Window; onClose: () => void; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = win.document.createElement('div');
    el.id = 'neronote-external';
    el.style.height = '100%';
    win.document.body.replaceChildren(el);
    win.document.documentElement.style.height = '100%';
    win.document.body.style.height = '100%';
    setHost(el);
    const closed = () => onClose();
    win.addEventListener('pagehide', closed);
    // Some browsers skip pagehide for popups; watch for the window closing too.
    const poll = setInterval(() => { if (win.closed) { clearInterval(poll); onClose(); } }, 700);
    // Keep the theme in step with the main window.
    const observer = new MutationObserver(() => { win.document.documentElement.className = document.documentElement.className; });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { clearInterval(poll); observer.disconnect(); win.removeEventListener('pagehide', closed); try { win.close(); } catch { /* already closed */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win]);
  return host ? createPortal(children, host) : null;
}
