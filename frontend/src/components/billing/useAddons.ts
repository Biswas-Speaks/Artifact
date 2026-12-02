import { useEffect, useState } from 'react';

export interface Addon {
  id: string;
  name: string;
  description: string;
  kind: 'quota' | 'extension';
  price: number;
  priceDisplay: string;
  days: number;
  grants: Record<string, number>;
}

let cache: Promise<Addon[]> | null = null;
export function loadAddons(fresh = false): Promise<Addon[]> {
  if (fresh || !cache) {
    cache = fetch('/api/subscriptions/addons', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { addons: [] }))
      .then((d: { addons?: Addon[] }) => d.addons ?? [])
      .catch(() => { cache = null; return []; });
  }
  return cache;
}

/** The public add-on catalog (cached for the page session). */
export function useAddons(enabled = true) {
  const [addons, setAddons] = useState<Addon[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadAddons().then(a => { if (live) setAddons(a); });
    return () => { live = false; };
  }, [enabled]);
  return addons;
}
