import { useEffect, useRef, useState, type RefObject } from 'react';
import { request } from '@/lib/api';
declare global { interface Window { turnstile?: {
  render: (element: HTMLElement, options: { sitekey: string }) => string;
  remove: (id: string) => void; reset: (id: string) => void; getResponse: (id: string) => string;
}; } }
/** Render explicit widgets and remove them on tab changes/unmount (including StrictMode). */
export function useTurnstile(container: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const widget = useRef<string | null>(null);
  useEffect(() => { let active = true;
    request<{ turnstileSiteKey: string }>('/api/config').then(c => { if (active) setSiteKey(c.turnstileSiteKey); })
      .catch(() => { if (active) setError('Unable to load signup configuration. Reload to retry.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!enabled || !siteKey) return;
    if (!document.getElementById('turnstile-script')) {
      const script = document.createElement('script'); script.id = 'turnstile-script';
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; script.async = true;
      document.head.appendChild(script);
    }
    const timer = window.setInterval(() => {
      if (window.turnstile && container.current && widget.current === null) {
        widget.current = window.turnstile.render(container.current, { sitekey: siteKey });
      }
    }, 100);
    const timeout = window.setTimeout(() => { if (widget.current === null) setError('Verification could not load. Check your connection and reload.'); }, 15000);
    return () => { clearInterval(timer); clearTimeout(timeout); if (widget.current !== null) window.turnstile?.remove(widget.current); widget.current = null; };
  }, [enabled, siteKey, container]);
  return { ready: siteKey !== null && !error, error, required: !!siteKey,
    getToken: () => widget.current !== null ? window.turnstile?.getResponse(widget.current) || '' : '',
    reset: () => { if (widget.current !== null) window.turnstile?.reset(widget.current); },
  };
}
