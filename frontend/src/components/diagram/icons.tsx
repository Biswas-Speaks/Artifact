/**
 * Custom diagram icon set — original 24×24 line drawings (stroke = currentColor).
 * Used inside diagram SVGs (editor, export, share view) and in the palette.
 * Ids match shared/diagram-catalog.json.
 */
import type { ReactElement } from 'react';

const P = (d: string) => <path d={d} />;

export const ICON_PATHS: Record<string, ReactElement> = {
  internet: <>{P('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')}{P('M3 12h18')}{P('M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z')}</>,
  router: <>{P('M3 14h18v5H3z')}{P('M7 16.5h.01M10.5 16.5h.01')}{P('M8 10a6 6 0 0 1 8 0')}{P('M5.5 7.5a9.5 9.5 0 0 1 13 0')}{P('M12 14v-2')}</>,
  switch: <>{P('M2 8h20v8H2z')}{P('M5 11h2M9 11h2M13 11h2M17 11h2')}{P('M5 13.5h14')}</>,
  firewall: <>{P('M3 5h18v14H3z')}{P('M3 9.7h18M3 14.3h18')}{P('M9 5v4.7M15 9.7v4.6M9 14.3V19')}</>,
  wifi: <>{P('M2.5 9a14 14 0 0 1 19 0')}{P('M5.5 12.3a9.5 9.5 0 0 1 13 0')}{P('M8.6 15.5a5 5 0 0 1 6.8 0')}<circle cx="12" cy="19" r="1.2" /></>,
  'load-balancer': <>{P('M12 3v6')}{P('M5 15V12h14v3')}{P('M12 9v3')}<circle cx="12" cy="3.5" r="1.5" /><circle cx="5" cy="18" r="2.5" /><circle cx="12" cy="18" r="2.5" /><circle cx="19" cy="18" r="2.5" /></>,
  server: <>{P('M4 3h16v6H4zM4 9h16v6H4zM4 15h16v6H4z')}{P('M7 6h.01M7 12h.01M7 18h.01')}{P('M11 6h6M11 12h6M11 18h6')}</>,
  database: <>{P('M4 5c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z')}{P('M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5')}{P('M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3')}</>,
  storage: <>{P('M3 4h18v7H3zM3 13h18v7H3z')}{P('M6.5 7.5h.01M6.5 16.5h.01')}{P('M14 7.5h4M14 16.5h4')}</>,
  cloud: <>{P('M7 19a5 5 0 0 1-.6-10A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9.5z')}</>,
  container: <>{P('M12 2 21 7v10l-9 5-9-5V7z')}{P('M3 7l9 5 9-5')}{P('M12 12v10')}</>,
  function: <>{P('M14 4h-1.5A2.5 2.5 0 0 0 10 6.5V18a2.5 2.5 0 0 1-2.5 2.5H6')}{P('M7 11h7')}{P('M15 14l5 5M20 14l-5 5')}</>,
  queue: <>{P('M3 7h4v10H3zM10 7h4v10h-4zM17 7h4v10h-4z')}{P('M7 12h3M14 12h3')}</>,
  api: <>{P('M8 7 3 12l5 5')}{P('M16 7l5 5-5 5')}{P('M14 4l-4 16')}</>,
  laptop: <>{P('M5 5h14v10H5z')}{P('M2 18h20l-1.5 2h-17z')}</>,
  desktop: <>{P('M3 4h18v12H3z')}{P('M9 20h6M12 16v4')}</>,
  phone: <>{P('M7 2h10v20H7z')}{P('M11 18.5h2')}</>,
  tablet: <>{P('M4 3h16v18H4z')}{P('M11 18h2')}</>,
  printer: <>{P('M7 3h10v5H7z')}{P('M4 8h16v8H4z')}{P('M7 13h10v8H7z')}{P('M17 11h.01')}</>,
  camera: <>{P('M3 7h12v8H3z')}{P('M15 9.5 21 7v8l-6-2.5')}{P('M7 15v3h4')}{P('M6 10h.01')}</>,
  recorder: <>{P('M2 7h20v10H2z')}{P('M5 10h8M5 13.5h5')}<circle cx="17.5" cy="12" r="2" />{P('M5 17v2M19 17v2')}</>,
  iot: <>{P('M8 8h8v8H8z')}{P('M10 3v5M14 3v5M10 16v5M14 16v5M3 10h5M3 14h5M16 10h5M16 14h5')}</>,
  user: <><circle cx="12" cy="8" r="4" />{P('M4 21a8 8 0 0 1 16 0')}</>,
  users: <><circle cx="9" cy="8" r="3.5" />{P('M2 20a7 7 0 0 1 14 0')}<circle cx="17" cy="9" r="2.8" />{P('M17.5 14.2a5.5 5.5 0 0 1 4.5 5.3')}</>,
  mail: <>{P('M3 5h18v14H3z')}{P('M3 6l9 7 9-7')}</>,
  lock: <>{P('M5 11h14v10H5z')}{P('M8 11V7a4 4 0 0 1 8 0v4')}{P('M12 15v2')}</>,
  code: <>{P('M4 4h16v16H4z')}{P('M9 10l-2 2 2 2M15 10l2 2-2 2M13 9l-2 6')}</>,
  globe: <>{P('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z')}{P('M3.6 9h16.8M3.6 15h16.8')}{P('M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18')}</>,
  chart: <>{P('M4 20V4')}{P('M4 20h16')}{P('M8 16v-4M12 16V8M16 16v-6')}</>,
  gear: <><circle cx="12" cy="12" r="3" />{P('M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1')}</>,
};

/** Accent colour per icon group (used for the icon tile). */
export const ICON_TINT: Record<string, string> = {
  Network: '#3b82f6', Infrastructure: '#8b5cf6', Devices: '#f97316', People: '#22c55e', General: '#ec4899',
};

/** Standalone icon (palette buttons, menus). */
export function DiagramIcon({ id, size = 20, className }: { id: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {ICON_PATHS[id] ?? ICON_PATHS.server}
    </svg>
  );
}
