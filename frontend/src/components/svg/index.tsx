/**
 * Custom SVG UI kit — brand mark, empty-state illustrations, usage gauge and
 * plan glyphs. Everything is drawn from the site's shape palette
 * (--shape-coral/blue/yellow/mint/violet) and currentColor, so it follows the
 * light/dark theme automatically. Decorative art is aria-hidden; meaningful
 * graphics (the gauge) carry an accessible label.
 */
import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const coral = 'var(--shape-coral)';
const blue = 'var(--shape-blue)';
const yellow = 'var(--shape-yellow)';
const mint = 'var(--shape-mint)';
const violet = 'var(--shape-violet)';

/* ── Brand ──────────────────────────────────────────────────────────────── */

/** Four-shape brand mark: square, circle, triangle, pill. */
export function BrandMark({ size = 32, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" {...props}>
      <rect x="3" y="3" width="12" height="12" rx="3" fill={coral} />
      <circle cx="23" cy="9" r="6" fill={blue} />
      <path d="M9 18l6 11H3z" fill={yellow} />
      <rect x="17" y="17" width="12" height="12" rx="6" fill={mint} />
    </svg>
  );
}

/* ── Empty states ───────────────────────────────────────────────────────── */

type Scene = 'artifacts' | 'notes' | 'files' | 'images' | 'secrets' | 'diagrams' | 'search';

/** Shared frame: soft ground shadow + subtle dotted backdrop. */
function SceneFrame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 240 160" className="h-auto w-full" aria-hidden="true">
      <defs>
        <pattern id="empty-dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1.1" fill="currentColor" opacity=".14" />
        </pattern>
      </defs>
      <rect x="10" y="6" width="220" height="132" rx="18" fill="url(#empty-dots)" />
      <ellipse cx="120" cy="146" rx="70" ry="6" fill="currentColor" opacity=".08" />
      {children}
    </svg>
  );
}

const SCENES: Record<Scene, ReactNode> = {
  artifacts: (
    <>
      {/* browser window with layout blocks */}
      <rect x="58" y="28" width="124" height="96" rx="10" fill="var(--card)" stroke="currentColor" strokeOpacity=".25" strokeWidth="2" />
      <path d="M58 46h124" stroke="currentColor" strokeOpacity=".2" strokeWidth="2" />
      <circle cx="70" cy="37" r="3" fill={coral} /><circle cx="80" cy="37" r="3" fill={yellow} /><circle cx="90" cy="37" r="3" fill={mint} />
      <rect x="70" y="56" width="58" height="8" rx="4" fill="currentColor" opacity=".25" />
      <rect x="70" y="70" width="40" height="6" rx="3" fill="currentColor" opacity=".14" />
      <rect x="70" y="88" width="48" height="26" rx="6" fill={blue} opacity=".9" />
      <rect x="124" y="88" width="46" height="26" rx="6" fill={violet} opacity=".75" />
      <circle cx="186" cy="34" r="14" fill={yellow} />
      <path d="M186 27v14M179 34h14" stroke="var(--background)" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  notes: (
    <>
      <rect x="74" y="24" width="92" height="108" rx="10" fill="var(--card)" stroke="currentColor" strokeOpacity=".25" strokeWidth="2" transform="rotate(-5 120 78)" />
      <rect x="82" y="30" width="92" height="108" rx="10" fill="var(--card)" stroke="currentColor" strokeOpacity=".3" strokeWidth="2" />
      {[50, 64, 78, 92].map((y, i) => (
        <rect key={y} x="96" y={y} width={[52, 64, 44, 58][i]} height="5" rx="2.5" fill="currentColor" opacity=".18" />
      ))}
      <rect x="96" y="108" width="30" height="14" rx="7" fill={mint} />
      <path d="M168 40l14-14 8 8-14 14-11 3z" fill={coral} />
      <path d="M182 26l8 8" stroke="var(--background)" strokeWidth="2" />
    </>
  ),
  files: (
    <>
      <path d="M66 52a8 8 0 0 1 8-8h26l10 10h56a8 8 0 0 1 8 8v58a8 8 0 0 1-8 8H74a8 8 0 0 1-8-8z" fill={blue} opacity=".9" />
      <rect x="84" y="36" width="56" height="70" rx="6" fill="var(--card)" stroke="currentColor" strokeOpacity=".25" strokeWidth="2" />
      <rect x="94" y="50" width="30" height="5" rx="2.5" fill="currentColor" opacity=".2" />
      <rect x="94" y="62" width="38" height="5" rx="2.5" fill="currentColor" opacity=".14" />
      <path d="M66 70h108v50a8 8 0 0 1-8 8H74a8 8 0 0 1-8-8z" fill={blue} />
      <circle cx="120" cy="98" r="12" fill="var(--background)" opacity=".9" />
      <path d="M120 104V92m-5 5l5-5 5 5" stroke={blue} strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  images: (
    <>
      <rect x="62" y="30" width="116" height="92" rx="12" fill="var(--card)" stroke="currentColor" strokeOpacity=".25" strokeWidth="2" />
      <circle cx="146" cy="56" r="10" fill={yellow} />
      <path d="M70 112l32-36 22 24 14-14 32 26z" fill={mint} />
      <path d="M70 112l32-36 22 24" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="2" />
      <rect x="156" y="96" width="34" height="34" rx="9" fill={coral} transform="rotate(12 173 113)" />
    </>
  ),
  secrets: (
    <>
      <rect x="78" y="62" width="84" height="64" rx="12" fill={violet} />
      <path d="M96 62V48a24 24 0 0 1 48 0v14" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="8" strokeLinecap="round" />
      <circle cx="120" cy="90" r="8" fill="var(--background)" />
      <rect x="117" y="94" width="6" height="16" rx="3" fill="var(--background)" />
      <circle cx="178" cy="44" r="5" fill={yellow} /><circle cx="62" cy="58" r="4" fill={mint} />
    </>
  ),
  diagrams: (
    <>
      <rect x="54" y="36" width="44" height="30" rx="8" fill={blue} />
      <rect x="142" y="36" width="44" height="30" rx="8" fill={coral} />
      <path d="M120 96l22 18-22 18-22-18z" fill={yellow} />
      <path d="M98 51h44M76 66v28h22M164 66v28h-22" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="2.5" strokeDasharray="5 5" />
    </>
  ),
  search: (
    <>
      <circle cx="110" cy="72" r="34" fill="var(--card)" stroke="currentColor" strokeOpacity=".3" strokeWidth="6" />
      <path d="M135 97l28 28" stroke="currentColor" strokeOpacity=".3" strokeWidth="10" strokeLinecap="round" />
      <path d="M98 64l24 16M122 64l-24 16" stroke={coral} strokeWidth="5" strokeLinecap="round" />
    </>
  ),
};

/** Illustrated empty state with title, description and an optional action. */
export function EmptyState({ scene, title, children, action }: {
  scene: Scene; title: string; children?: ReactNode; action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center py-14 text-center text-foreground">
      <div className="w-56 max-w-full">
        <SceneFrame>{SCENES[scene]}</SceneFrame>
      </div>
      <h2 className="mt-4 font-display text-xl font-semibold">{title}</h2>
      {children && <p className="mt-2 text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ── Usage gauge ────────────────────────────────────────────────────────── */

/** Radial usage meter; turns amber at 80 % and coral when full. */
export function UsageGauge({ used, max, label, display }: {
  used: number; max: number; label: string; display: string;
}) {
  const pct = max > 0 ? Math.min(1, used / max) : used > 0 ? 1 : 0;
  const r = 15;
  const circumference = 2 * Math.PI * r;
  const tone = pct >= 1 ? coral : pct >= 0.8 ? yellow : blue;
  return (
    <div className="flex items-center gap-3" role="img" aria-label={`${label}: ${display}`}>
      <svg width="38" height="38" viewBox="0 0 38 38" className="shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="19" cy="19" r={r} fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="4" />
        <circle cx="19" cy="19" r={r} fill="none" stroke={tone} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={`${pct * circumference} ${circumference}`} style={{ transition: 'stroke-dasharray .6s ease' }} />
      </svg>
      <div className="min-w-0 leading-tight">
        <p className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="truncate text-xs font-medium">{display}</p>
      </div>
    </div>
  );
}

/* ── Plan glyphs ────────────────────────────────────────────────────────── */

/** Tier glyph — more shapes as the plan grows (index 0 = free). */
export function PlanGlyph({ tier, size = 40 }: { tier: number; size?: number }) {
  const shapes = [
    <circle key="c" cx="14" cy="14" r="8" fill={mint} />,
    <rect key="r" x="22" y="6" width="14" height="14" rx="4" fill={blue} />,
    <path key="t" d="M14 24l9 14H5z" fill={yellow} />,
    <rect key="p" x="24" y="24" width="14" height="14" rx="7" fill={coral} />,
    <path key="s" d="M31 1l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill={violet} />,
  ];
  const count = Math.min(shapes.length, Math.max(1, Math.ceil((tier + 1) * shapes.length / 8)));
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <rect x="0.5" y="0.5" width="39" height="39" rx="10" fill="currentColor" opacity=".05" />
      {shapes.slice(0, count)}
    </svg>
  );
}
