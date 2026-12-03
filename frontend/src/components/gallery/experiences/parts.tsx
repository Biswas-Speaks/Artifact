import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Small shared controls for the showcase artifacts (site tokens, light and dark). */
export function Btn({ on, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; children: ReactNode }) {
  return (
    <button type="button" {...rest}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-colors disabled:opacity-40 ${on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-foreground/40"} ${className}`}>
      {children}
    </button>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-display text-xl font-semibold" style={tone ? { color: tone } : undefined}>{value}</p>
    </div>
  );
}

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Seeded random numbers, so sample data looks the same on every visit. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
