import { useEffect, useRef, useState } from "react";
import "./ideas/ideas.css";

const LINE = "Ideas are meant to be experienced, not just explained!";
const TOKENS = LINE.match(/\S+\s*/g) ?? [LINE];

/**
 * Streams a line token by token, like a server-sent-events reply, next to a custom
 * SVG: data packets travel down a wire from a light bulb into a play button.
 */
export function StreamLine({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setCount(TOKENS.length); return; }
    let started = false;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !started) { started = true; setRun((r) => r + 1); } }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!run) return;
    setCount(0);
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      i += 1;
      setCount(i);
      if (i < TOKENS.length) timer = setTimeout(tick, 90 + Math.random() * 140);
    };
    timer = setTimeout(tick, 350);
    return () => clearTimeout(timer);
  }, [run]);

  const done = count >= TOKENS.length;
  return (
    <div ref={ref} className={`flex items-center gap-4 sm:gap-6 ${className}`}>
      <svg viewBox="0 0 120 72" className="h-14 w-24 shrink-0 sm:h-16 sm:w-28" aria-hidden="true">
        {/* bulb */}
        <g>
          {[[-1, -1], [0, -1.3], [1, -1], [-1.3, 0], [1.3, 0]].map(([dx, dy], i) => <line key={i} x1={22 + dx * 15} y1={28 + dy * 15} x2={22 + dx * 19} y2={28 + dy * 19} stroke="var(--shape-yellow)" strokeWidth="2.5" strokeLinecap="round" className="sl-ray" style={{ animationDelay: `${i * .15}s` }} />)}
          <circle cx="22" cy="28" r="12" fill="var(--shape-yellow)" />
          <rect x="16" y="40" width="12" height="9" rx="2.5" fill="var(--foreground)" opacity=".55" />
          <path d="M18 29l4 4 4-4" stroke="var(--foreground)" strokeOpacity=".55" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </g>
        {/* wire with streaming packets */}
        <path d="M36 30 C58 30 58 46 82 46" stroke="var(--border)" strokeWidth="3" fill="none" strokeLinecap="round" />
        {[0, 1, 2].map((i) => <rect key={i} x="-4" y="-2.5" width="8" height="5" rx="2.5" fill="var(--accent)" className="sl-packet" style={{ offsetPath: 'path("M36 30 C58 30 58 46 82 46")' }} />)}
        {/* play button = the experience */}
        <circle cx="98" cy="46" r="16" fill="var(--accent)" />
        <circle cx="98" cy="46" r="16" fill="none" stroke="var(--accent)" className="ia-pulse" />
        <path d="M93 38.5v15l12-7.5z" fill="var(--accent-foreground)" />
      </svg>
      <p className="font-display text-xl font-semibold leading-snug tracking-tight sm:text-2xl md:text-3xl" aria-label={LINE}>
        <span aria-hidden="true">
          {TOKENS.slice(0, count).map((t, i) => <span key={`${run}-${i}`} className="sl-token whitespace-pre">{/experienced|explained/.test(t) ? <span className="text-accent">{t}</span> : t}</span>)}
          {!done && <span className="sl-caret" />}
          {/* keep the line's height while it streams */}
          {count === 0 && <span className="invisible">I</span>}
        </span>
      </p>
    </div>
  );
}
