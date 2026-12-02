import { useEffect, useState } from 'react';

/** Three brand shapes orbiting a breathing core. Pure SVG + CSS. */
export function BrandSpinner({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" strokeOpacity=".1" strokeWidth="2" />
      <g className="bl-orbit">
        <circle className="bl-shape" cx="32" cy="6" r="5" fill="var(--shape-coral, #ff7a59)" />
      </g>
      <g className="bl-orbit bl-orbit-2">
        <rect className="bl-shape" x="52" y="27" width="10" height="10" rx="2" fill="var(--shape-blue, #4f8cff)" />
        <path className="bl-shape" d="M7 36 l5 -9 l5 9 z" fill="var(--shape-yellow, #f5c542)" />
      </g>
      <circle className="bl-core" cx="32" cy="32" r="9" fill="var(--accent)" />
    </svg>
  );
}

const DEFAULT_MESSAGES = ['Loading…', 'Getting things ready…', 'Almost there…'];

/**
 * Brand loader with gently rotating status text.
 * Announces politely to screen readers; messages advance every 2.2 s.
 */
export function BrandLoader({ messages = DEFAULT_MESSAGES, size = 56, className = '' }: { messages?: string[]; size?: number; className?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (messages.length < 2) return;
    const t = setInterval(() => setI(n => (n + 1) % messages.length), 2200);
    return () => clearInterval(t);
  }, [messages.length]);
  return (
    <div role="status" aria-live="polite" className={`flex flex-col items-center gap-3 text-muted-foreground ${className}`}>
      <BrandSpinner size={size} />
      <p key={i} className="bl-msg text-sm">{messages[i]}</p>
    </div>
  );
}

/** Full-area loader for pages waiting on sign-in or first data. */
export function PageLoader({ messages }: { messages?: string[] }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 pt-24">
      <BrandLoader messages={messages} />
    </div>
  );
}

/** Typing dots + sparkle for "AI is working". */
export function AiThinking({ steps }: { steps: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI(n => Math.min(n + 1, steps.length - 1)), 2600);
    return () => clearInterval(t);
  }, [steps.length]);
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path className="ai-spark" d="M12 2 l2.4 6.6 L21 11 l-6.6 2.4 L12 20 l-2.4 -6.6 L3 11 l6.6 -2.4z" fill="var(--accent)" />
      </svg>
      <span key={i} className="bl-msg">{steps[i]}</span>
      <span className="inline-flex gap-0.5" aria-hidden="true">
        <i className="ai-dot h-1 w-1 rounded-full bg-current" /><i className="ai-dot h-1 w-1 rounded-full bg-current" /><i className="ai-dot h-1 w-1 rounded-full bg-current" />
      </span>
    </div>
  );
}

/** Small rocket for "publishing…" buttons. */
export function LaunchIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <g className="launch-rocket">
        <path d="M12 2c3 2 5 6 5 10l-2 3H9l-2-3c0-4 2-8 5-10z" fill="currentColor" />
        <circle cx="12" cy="9" r="1.8" fill="var(--background, #fff)" />
        <path d="M7 12l-3 3 3 1zM17 12l3 3-3 1z" fill="currentColor" opacity=".7" />
      </g>
      <path className="launch-flame" d="M10 16h4l-2 5z" fill="#f59e0b" />
    </svg>
  );
}
