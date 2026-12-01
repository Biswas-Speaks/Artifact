import { useEffect, useState } from 'react';

/** Public-site settings from GET /api/config (domain, protocol, port). */
export interface SiteConfig { base: string; proto: string; port: string }

const FALLBACK: SiteConfig = { base: 'biswa.io', proto: 'https', port: '' };
let cached: SiteConfig | null = null;
let pending: Promise<SiteConfig> | null = null;

export function loadSiteConfig(): Promise<SiteConfig> {
  if (cached) return Promise.resolve(cached);
  pending ??= fetch('/api/config')
    .then(r => r.json())
    .then((c: Partial<SiteConfig>) => (cached = { base: c.base || FALLBACK.base, proto: c.proto || FALLBACK.proto, port: c.port || '' }))
    .catch(() => FALLBACK);
  return pending;
}

/** Host name of a published subdomain, e.g. "demo.biswa.io" (plus port if any). */
export const siteHost = (sub: string, c: SiteConfig) => `${sub}.${c.base}${c.port ? `:${c.port}` : ''}`;
/** Full URL of a published subdomain. */
export const siteUrl = (sub: string, c: SiteConfig) => `${c.proto}://${siteHost(sub, c)}`;

/** React hook: site config (fallback until loaded). */
export function useSiteConfig(): SiteConfig {
  const [config, setConfig] = useState<SiteConfig>(cached ?? FALLBACK);
  useEffect(() => { void loadSiteConfig().then(setConfig); }, []);
  return config;
}
