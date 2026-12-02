/**
 * Counts same-origin API requests in flight so the top progress bar can show
 * that something is happening. Background polls can opt out by sending the
 * header `x-biswa-quiet: 1`.
 */
type Listener = (inFlight: number) => void;
const listeners = new Set<Listener>();
let inFlight = 0;
const emit = () => listeners.forEach(l => l(inFlight));

export function subscribeActivity(listener: Listener) {
  listeners.add(listener);
  listener(inFlight);
  return () => { listeners.delete(listener); };
}

function isTracked(input: RequestInfo | URL, init?: RequestInit) {
  try {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return false;
  } catch { return false; }
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  return headers.get('x-biswa-quiet') !== '1';
}

let installed = false;
export function installActivityTracker() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isTracked(input, init)) return original(input, init);
    inFlight++; emit();
    try { return await original(input, init); }
    finally { inFlight = Math.max(0, inFlight - 1); emit(); }
  };
}
