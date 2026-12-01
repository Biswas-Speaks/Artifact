import { Link } from '@tanstack/react-router';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ClaudeMark, OpenAIMark } from '@/components/svg/brand-marks';

/**
 * Homepage hero: headline + an animated SVG of the actual product — the code
 * editor typing into a live preview, a diagram wiring itself up, and an AI
 * assistant asking for a change. Animations live in styles.css (.hero-*) and
 * stop under prefers-reduced-motion.
 */
export function ProductHero() {
  const { user } = useAuth();
  return (
    <section className="relative overflow-hidden px-6 pb-16 pt-32 md:pt-40">
      <div className="pointer-events-none absolute inset-0 -z-10 hero-glow" aria-hidden="true" />
      <div className="mx-auto max-w-6xl text-center">
        <p className="inline-flex items-center gap-2 rounded-full border border-border bg-background/70 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
          <Sparkles size={13} className="text-accent" /> Now works with
          <span className="inline-flex items-center gap-1 font-medium text-foreground"><ClaudeMark size={13} />Claude</span> &amp;
          <span className="inline-flex items-center gap-1 font-medium text-foreground"><OpenAIMark size={13} />ChatGPT</span>
        </p>
        <h1 className="mx-auto mt-6 max-w-4xl font-display text-5xl font-semibold leading-[1.02] tracking-tight md:text-7xl">
          Build it. Draw it. <span className="hero-gradient-text">Publish it.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
          Websites, notes and diagrams in one studio — live on your own address in a click, and editable by your AI assistant when you want help.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to={user ? '/artifacts' : '/login'} className="inline-flex items-center gap-2 rounded-full bg-foreground px-6 py-3 text-sm font-semibold text-background transition-opacity hover:opacity-85">
            {user ? 'Open your studio' : 'Start free'} <ArrowRight size={16} />
          </Link>
          <Link to="/explore" className="inline-flex items-center gap-2 rounded-full border border-border px-6 py-3 text-sm font-semibold transition-colors hover:bg-secondary">
            See what people make
          </Link>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Free plan · no card needed</p>
      </div>

      <div className="mx-auto mt-14 max-w-5xl">
        <StudioIllustration />
      </div>
    </section>
  );
}

function StudioIllustration() {
  const code = [
    ['<section', 'class="hero">', 'var(--shape-violet)', 'currentColor'],
    ['  <h1>', 'Hello, world', 'var(--shape-coral)', 'currentColor'],
    ['  <button>', 'Join now', 'var(--shape-coral)', 'currentColor'],
    ['</section>', '', 'var(--shape-violet)', 'currentColor'],
    ['.hero {', '', 'var(--shape-blue)', 'currentColor'],
    ['  color:', 'white;', 'var(--shape-blue)', 'var(--shape-mint)'],
  ];
  return (
    <svg viewBox="0 0 960 520" className="h-auto w-full text-foreground drop-shadow-2xl" role="img"
      aria-label="The Biswa studio: code on the left, a live preview on the right, a diagram and an AI assistant">
      <defs>
        <linearGradient id="hero-site" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--shape-violet)" /><stop offset="1" stopColor="var(--shape-blue)" />
        </linearGradient>
        <clipPath id="hero-clip"><rect x="20" y="20" width="920" height="460" rx="22" /></clipPath>
      </defs>

      {/* window */}
      <rect x="20" y="20" width="920" height="460" rx="22" fill="var(--card)" stroke="currentColor" strokeOpacity=".12" />
      <g clipPath="url(#hero-clip)">
        <rect x="20" y="20" width="920" height="44" fill="currentColor" opacity=".04" />
        <circle cx="46" cy="42" r="6" fill="var(--shape-coral)" /><circle cx="66" cy="42" r="6" fill="var(--shape-yellow)" /><circle cx="86" cy="42" r="6" fill="var(--shape-mint)" />
        <rect x="330" y="32" width="300" height="20" rx="10" fill="currentColor" opacity=".06" />
        <text x="480" y="46" textAnchor="middle" fontSize="11" fill="currentColor" opacity=".55" fontFamily="ui-monospace, monospace">my-launch.biswa.io</text>

        {/* code panel */}
        <rect x="20" y="64" width="360" height="416" fill="#0f172a" />
        {code.map(([a, b, ca, cb], i) => (
          <g key={i} className="hero-type" style={{ animationDelay: `${0.25 + i * 0.35}s` }}>
            <text x="40" y={104 + i * 30} fontSize="14" fontFamily="ui-monospace, monospace" fill="#64748b">{i + 1}</text>
            <text x="66" y={104 + i * 30} fontSize="14" fontFamily="ui-monospace, monospace">
              <tspan fill={ca}>{a}</tspan><tspan fill={cb === 'currentColor' ? '#e2e8f0' : cb}> {b}</tspan>
            </text>
          </g>
        ))}
        <rect className="hero-caret" x="66" y="270" width="8" height="16" fill="var(--shape-mint)" />

        {/* live preview */}
        <g className="hero-preview">
          <rect x="400" y="84" width="300" height="200" rx="14" fill="url(#hero-site)" />
          <text x="430" y="150" fontSize="30" fontWeight="700" fill="#fff" fontFamily="system-ui, sans-serif">Hello, world</text>
          <rect x="430" y="168" width="180" height="8" rx="4" fill="#fff" opacity=".5" />
          <rect x="430" y="184" width="130" height="8" rx="4" fill="#fff" opacity=".35" />
          <rect className="hero-pop" x="430" y="212" width="110" height="36" rx="18" fill="#fff" />
          <text x="485" y="235" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--shape-violet)" fontFamily="system-ui">Join now</text>
          <rect x="560" y="300" width="140" height="56" rx="12" fill="var(--secondary)" />
          <rect x="400" y="300" width="148" height="56" rx="12" fill="var(--secondary)" />
          <rect x="414" y="316" width="70" height="7" rx="3.5" fill="currentColor" opacity=".25" /><rect x="414" y="330" width="100" height="6" rx="3" fill="currentColor" opacity=".12" />
          <rect x="574" y="316" width="60" height="7" rx="3.5" fill="currentColor" opacity=".25" /><rect x="574" y="330" width="90" height="6" rx="3" fill="currentColor" opacity=".12" />
        </g>
        <g className="hero-live">
          <rect x="400" y="372" width="96" height="26" rx="13" fill="var(--shape-mint)" opacity=".18" />
          <circle className="hero-ping" cx="416" cy="385" r="5" fill="var(--shape-mint)" /><circle cx="416" cy="385" r="4" fill="var(--shape-mint)" />
          <text x="428" y="389" fontSize="11" fontWeight="700" fill="currentColor" fontFamily="system-ui">Published</text>
        </g>

        {/* diagram card */}
        <g transform="translate(720 84)">
          <rect width="200" height="200" rx="14" fill="var(--background)" stroke="currentColor" strokeOpacity=".1" />
          <text x="16" y="26" fontSize="11" fontWeight="700" fill="currentColor" opacity=".6" fontFamily="system-ui">HOME NETWORK</text>
          <path className="hero-wire" d="M58 70 V110 H142 V150" fill="none" stroke="var(--shape-blue)" strokeWidth="2.5" />
          <path className="hero-wire" style={{ animationDelay: '1.4s' }} d="M100 110 V150" fill="none" stroke="var(--shape-blue)" strokeWidth="2.5" />
          {[[58, 60, 'var(--shape-blue)'], [100, 160, 'var(--shape-coral)'], [142, 160, 'var(--shape-mint)'], [100, 110, 'var(--shape-violet)']].map(([x, y, c], i) => (
            <g key={i} className="hero-node" style={{ animationDelay: `${0.6 + i * 0.25}s` }}>
              <circle cx={x as number} cy={y as number} r="16" fill={c as string} opacity=".18" />
              <circle cx={x as number} cy={y as number} r="8" fill={c as string} />
            </g>
          ))}
        </g>

        {/* AI assistant bubble */}
        {/* Position on the outer group; the CSS animation transforms the inner one. */}
        <g transform="translate(720 300)"><g className="hero-chat">
          <rect width="200" height="156" rx="14" fill="var(--background)" stroke="currentColor" strokeOpacity=".1" />
          <circle cx="24" cy="26" r="10" fill="var(--shape-coral)" opacity=".9" />
          <text x="42" y="30" fontSize="11" fontWeight="700" fill="currentColor" fontFamily="system-ui">Your AI assistant</text>
          <rect x="14" y="46" width="172" height="34" rx="10" fill="currentColor" opacity=".06" />
          <text x="24" y="67" fontSize="11" fill="currentColor" fontFamily="system-ui">“Draw my home network”</text>
          <g className="hero-reply">
            <rect x="14" y="90" width="172" height="50" rx="10" fill="var(--shape-blue)" opacity=".14" />
            <text x="24" y="110" fontSize="11" fill="currentColor" fontFamily="system-ui">Done — 4 devices connected.</text>
            <text x="24" y="127" fontSize="11" fill="var(--shape-blue)" fontWeight="600" fontFamily="system-ui">Open diagram →</text>
          </g>
        </g></g>
      </g>
    </svg>
  );
}
