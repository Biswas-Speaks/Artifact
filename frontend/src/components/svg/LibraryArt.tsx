/**
 * Category banners for Library posts without an uploaded image (custom SVG,
 * site shape palette, theme-aware). Seeded by slug so each post looks distinct.
 */
const PALETTE = ['var(--shape-coral)', 'var(--shape-blue)', 'var(--shape-yellow)', 'var(--shape-mint)', 'var(--shape-violet)'];
export const LIBRARY_CATEGORIES: Record<string, { label: string; color: string }> = {
  guide: { label: 'Guide', color: 'var(--shape-blue)' },
  tutorial: { label: 'Tutorial', color: 'var(--shape-coral)' },
  integration: { label: 'Integration', color: 'var(--shape-violet)' },
  ideas: { label: 'Ideas', color: 'var(--shape-yellow)' },
  news: { label: 'News', color: 'var(--shape-mint)' },
};

const seed = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function LibraryArt({ category, slug, className }: { category: string; slug: string; className?: string }) {
  const h = seed(slug);
  const main = LIBRARY_CATEGORIES[category]?.color ?? PALETTE[h % 5];
  const alt = PALETTE[(h >> 4) % 5];
  const scene = {
    // Tutorial: code window with steps
    tutorial: <g>
      <rect x="70" y="40" width="180" height="120" rx="12" fill="var(--card)" stroke="currentColor" strokeOpacity=".15" />
      <circle cx="84" cy="54" r="3" fill="var(--shape-coral)" /><circle cx="94" cy="54" r="3" fill="var(--shape-yellow)" /><circle cx="104" cy="54" r="3" fill="var(--shape-mint)" />
      {[0, 1, 2, 3].map(i => <rect key={i} x={86 + (i % 2) * 12} y={72 + i * 18} width={[90, 70, 110, 60][i]} height="7" rx="3.5" fill={i % 2 ? alt : main} opacity={0.85} />)}
      <circle cx="262" cy="150" r="22" fill={main} /><path d="M252 150l7 7 14-15" stroke="var(--background)" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>,
    // Ideas: light bulb + sparks
    ideas: <g>
      <circle cx="160" cy="92" r="42" fill={main} />
      <rect x="146" y="132" width="28" height="18" rx="5" fill="currentColor" opacity=".35" />
      <path d="M150 96l10 10 10-10" stroke="var(--background)" strokeWidth="4" fill="none" strokeLinecap="round" />
      {[[90, 50], [232, 56], [96, 140], [226, 138]].map(([x, y], i) => <path key={i} d={`M${x} ${y - 9}l3 6 6 3-6 3-3 6-3-6-6-3 6-3z`} fill={i % 2 ? alt : 'var(--shape-yellow)'} />)}
    </g>,
    // Integration: two apps linked
    integration: <g>
      <rect x="56" y="62" width="76" height="76" rx="18" fill={main} />
      <rect x="188" y="62" width="76" height="76" rx="38" fill={alt} />
      <path d="M132 100h56" stroke="currentColor" strokeOpacity=".35" strokeWidth="4" strokeDasharray="6 6" />
      <circle cx="160" cy="100" r="12" fill="var(--card)" stroke="currentColor" strokeOpacity=".25" strokeWidth="2" />
      <path d="M78 100h32M94 84v32" stroke="var(--background)" strokeWidth="6" strokeLinecap="round" />
    </g>,
    // Guide: book + compass
    guide: <g>
      <path d="M80 50h70a10 10 0 0 1 10 10v100H90a10 10 0 0 1-10-10z" fill={main} />
      <path d="M240 50h-70a10 10 0 0 0-10 10v100h70a10 10 0 0 0 10-10z" fill={alt} opacity=".85" />
      {[0, 1, 2].map(i => <rect key={i} x="96" y={74 + i * 16} width="46" height="5" rx="2.5" fill="var(--background)" opacity=".8" />)}
      <circle cx="200" cy="104" r="22" fill="var(--card)" /><path d="M200 88l7 16-7 16-7-16z" fill={main} />
    </g>,
    news: <g>
      <rect x="70" y="44" width="180" height="112" rx="12" fill="var(--card)" stroke="currentColor" strokeOpacity=".15" />
      <rect x="86" y="60" width="80" height="50" rx="6" fill={main} />
      {[0, 1, 2].map(i => <rect key={i} x="178" y={62 + i * 16} width="56" height="6" rx="3" fill="currentColor" opacity=".2" />)}
      <rect x="86" y="122" width="148" height="6" rx="3" fill="currentColor" opacity=".2" /><rect x="86" y="136" width="110" height="6" rx="3" fill="currentColor" opacity=".2" />
    </g>,
  }[category] ?? null;

  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" className={`text-foreground ${className ?? ''}`} aria-hidden="true">
      <rect width="320" height="200" fill="var(--secondary)" />
      <circle cx={(h % 280) + 20} cy="20" r="60" fill={alt} opacity=".14" />
      <circle cx={300 - (h % 200)} cy="190" r="70" fill={main} opacity=".12" />
      {scene}
    </svg>
  );
}
