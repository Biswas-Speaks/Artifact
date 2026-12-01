/**
 * Animated SVG thumbnail for artifact cards.
 *
 * Each artifact gets a stable look from its id: one of four page layouts and a
 * colour pair from the site's shape palette. The page lines "draw in", shapes
 * float, a cursor blinks, and the status shows as a badge (pulsing LIVE ring,
 * amber "edited" dot for unpublished changes). Shapes drift further apart on
 * card hover (CSS: .artifact-thumb in styles.css). All motion stops under
 * prefers-reduced-motion.
 */
import { useId } from 'react';

const PALETTE = ['var(--shape-coral)', 'var(--shape-blue)', 'var(--shape-yellow)', 'var(--shape-mint)', 'var(--shape-violet)'];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

type Status = 'published' | 'draft' | 'suspended' | 'pending';

export function ArtifactThumb({ id, name, status, hasChanges }: { id: string; name: string; status: Status; hasChanges?: boolean }) {
  const h = hash(id || name);
  const a = PALETTE[h % 5];
  const b = PALETTE[(h >> 3) % 5 === h % 5 ? (h % 5 + 2) % 5 : (h >> 3) % 5];
  const layout = (h >> 7) % 4;
  const uid = useId().replace(/:/g, '');
  const live = status === 'published';

  const body = [
    // 0 · landing page: hero block + CTA + two cards
    <g key="0">
      <rect className="thumb-draw" x="58" y="42" width="96" height="10" rx="5" fill={a} style={{ animationDelay: '.05s' }} />
      <rect className="thumb-draw" x="58" y="58" width="70" height="6" rx="3" fill="currentColor" opacity=".25" style={{ animationDelay: '.15s' }} />
      <rect className="thumb-draw" x="58" y="72" width="34" height="12" rx="6" fill={b} style={{ animationDelay: '.25s' }} />
      <rect className="thumb-draw" x="58" y="92" width="58" height="22" rx="5" fill="currentColor" opacity=".1" style={{ animationDelay: '.35s' }} />
      <rect className="thumb-draw" x="122" y="92" width="58" height="22" rx="5" fill="currentColor" opacity=".1" style={{ animationDelay: '.45s' }} />
    </g>,
    // 1 · gallery grid
    <g key="1">
      {[0, 1, 2].flatMap(col => [0, 1].map(row => (
        <rect key={`${col}${row}`} className="thumb-draw" x={58 + col * 42} y={42 + row * 36} width="36" height="30" rx="5"
          fill={(col + row) % 2 ? a : b} opacity={(col + row) % 3 ? 0.9 : 0.55} style={{ animationDelay: `${(col + row * 3) * 0.07}s` }} />
      )))}
    </g>,
    // 2 · dashboard: chart line + bars
    <g key="2">
      <polyline className="thumb-line" points="60,96 82,78 104,86 126,60 148,70 176,48" fill="none" stroke={a} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {[0, 1, 2, 3, 4].map(i => (
        <rect key={i} className="thumb-bar" x={62 + i * 24} y={104 - (i % 3 + 1) * 4} width="14" height={(i % 3 + 1) * 4 + 6} rx="2" fill={b}
          style={{ animationDelay: `${i * 0.12}s` }} />
      ))}
    </g>,
    // 3 · article: heading, image, text lines
    <g key="3">
      <rect className="thumb-draw" x="58" y="40" width="80" height="9" rx="4.5" fill="currentColor" opacity=".4" />
      <rect className="thumb-draw" x="58" y="56" width="122" height="30" rx="5" fill={a} opacity=".85" style={{ animationDelay: '.1s' }} />
      {[0, 1, 2].map(i => (
        <rect key={i} className="thumb-draw" x="58" y={94 + i * 8} width={[116, 98, 72][i]} height="4" rx="2" fill="currentColor" opacity=".2" style={{ animationDelay: `${0.2 + i * 0.1}s` }} />
      ))}
    </g>,
  ][layout];

  return (
    <svg viewBox="0 0 240 140" preserveAspectRatio="xMidYMid slice" className="artifact-thumb absolute inset-0 h-full w-full text-foreground" role="img"
      aria-label={`${name} — ${live ? 'live' : status}`}>
      <defs>
        <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} stopOpacity=".28" />
          <stop offset="1" stopColor={b} stopOpacity=".22" />
        </linearGradient>
        <pattern id={`dots${uid}`} width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="1" fill="currentColor" opacity=".12" />
        </pattern>
      </defs>
      <rect width="240" height="140" fill="var(--card)" />
      <rect width="240" height="140" fill={`url(#bg${uid})`} />
      <rect width="240" height="140" fill={`url(#dots${uid})`} />

      {/* floating shapes (parallax on hover) */}
      <circle className="thumb-float thumb-far" cx="208" cy="30" r="16" fill={b} opacity=".75" />
      <rect className="thumb-float thumb-near" x="16" y="96" width="24" height="24" rx="6" fill={a} opacity=".7" style={{ animationDelay: '-1.4s' }} />
      <path className="thumb-float thumb-far" d="M206 108l12 20h-24z" fill="var(--shape-yellow)" opacity=".7" style={{ animationDelay: '-2.2s' }} />

      {/* browser window */}
      <g className="thumb-window">
        <rect x="46" y="20" width="148" height="104" rx="10" fill="var(--background)" stroke="currentColor" strokeOpacity=".15" strokeWidth="1.5"
          strokeDasharray={status === 'draft' && !hasChanges ? '5 4' : undefined} />
        <path d="M46 32h148" stroke="currentColor" strokeOpacity=".12" />
        <circle cx="55" cy="26" r="2.2" fill="var(--shape-coral)" /><circle cx="62" cy="26" r="2.2" fill="var(--shape-yellow)" /><circle cx="69" cy="26" r="2.2" fill="var(--shape-mint)" />
        {body}
        <rect className="thumb-caret" x="160" y="44" width="2" height="12" rx="1" fill={a} />
      </g>

      {/* status pill (top-left, clear of the floating shapes) */}
      {live && (
        <g transform="translate(10 10)">
          <rect width={hasChanges ? 74 : 44} height="18" rx="9" fill="var(--background)" opacity=".92" />
          <circle className="thumb-ping" cx="11" cy="9" r="4" fill="var(--shape-mint)" />
          <circle cx="11" cy="9" r="3.5" fill="var(--shape-mint)" />
          <text x="19" y="12.5" fontSize="9" fontWeight="700" fill="currentColor" fontFamily="system-ui">LIVE</text>
          {hasChanges && <>
            <circle cx="49" cy="9" r="3" fill="var(--shape-yellow)" />
            <text x="54" y="12.5" fontSize="8" fill="currentColor" opacity=".7" fontFamily="system-ui">edit</text>
          </>}
        </g>
      )}
    </svg>
  );
}
