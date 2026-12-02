/**
 * Every API limit error (code LIMIT_REACHED) opens the shared "Limit reached"
 * dialog, whichever page or helper made the request. Installed once at startup.
 */
export interface LimitInfo {
  key: string;
  label: string;
  used: number;
  max: number;
  unit: string;
  upgradeUrl: string;
  addons: string[];
  manageUrl: string | null;
}
export interface LimitEventDetail { message: string; limit: LimitInfo }

export const LIMIT_EVENT = 'biswa:limit-reached';

let installed = false;
export function installLimitInterceptor() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await original(...args);
    if (response.status === 402 || response.status === 413 || response.status === 429) {
      const type = response.headers.get('content-type') || '';
      if (type.includes('application/json')) {
        // Read a copy so the caller can still read the original body.
        response.clone().json().then((data: { error?: string; code?: string; limit?: LimitInfo }) => {
          if (data?.code === 'LIMIT_REACHED' && data.limit) {
            window.dispatchEvent(new CustomEvent<LimitEventDetail>(LIMIT_EVENT, { detail: { message: data.error || 'Limit reached', limit: data.limit } }));
          }
        }).catch(() => {});
      }
    }
    return response;
  };
}

/** Same-origin path for a URL the server built (keeps navigation in the app). */
export const appPath = (url: string | null) => {
  if (!url) return null;
  try { const u = new URL(url, window.location.origin); return u.pathname + u.search; } catch { return null; }
};
