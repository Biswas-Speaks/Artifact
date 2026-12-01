/**
 * Neutral assistant glyphs for the connection UI. These are original drawings
 * (not the vendors' trademarked logos); the visible text names the product.
 */
type Props = { size?: number };

/** Warm speech bubble with a spark — used next to "Claude". */
export function ClaudeMark({ size = 16 }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="var(--shape-coral)" />
      <path d="M12 6.2l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" fill="var(--background)" />
    </svg>
  );
}

/** Cool speech bubble with three dots — used next to "ChatGPT". */
export function OpenAIMark({ size = 16 }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3h-11A2.5 2.5 0 0 0 4 5.5v8A2.5 2.5 0 0 0 6.5 16H14l4.2 3.6c.5.4 1.3.1 1.3-.6V16a2.5 2.5 0 0 0 .5-2.5z" fill="var(--shape-mint)" />
      <circle cx="8.5" cy="9.5" r="1.3" fill="var(--background)" />
      <circle cx="12" cy="9.5" r="1.3" fill="var(--background)" />
      <circle cx="15.5" cy="9.5" r="1.3" fill="var(--background)" />
    </svg>
  );
}
