import type { CSSProperties } from 'react';
import {
  DARK_TEXT, WIDTH_PX, imageLayer, normalizePageStyle, pageTone, paperPattern, textColorFor,
  type PageStyle,
} from '@shared/page-style.mjs';

export type { PageStyle, PageWidth, Paper, ImageFit, PageImage } from '@shared/page-style.mjs';
export { splitSlides } from '@shared/slides.mjs';
export { DEFAULT_STYLE, PAGE_COLORS, PAGE_WIDTHS, PAPERS, FITS, normalizePageStyle, textColorFor, pageTone } from '@shared/page-style.mjs';

/** A stored style (or null) as a complete, valid style. */
export function readStyle(input: unknown): PageStyle {
  const r = normalizePageStyle(input);
  return r.ok ? r.style : (normalizePageStyle(null) as { style: PageStyle }).style;
}

const hexToRgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ');

/**
 * Inline styles for the paper element and its background-image layer.
 * With no page colour the paper follows the app theme.
 */
export function paperStyles(style: PageStyle, { fill = false }: { fill?: boolean } = {}) {
  const width = WIDTH_PX[style.width];
  const ink = style.color ? textColorFor(style.color) : null;
  const paper: CSSProperties & Record<string, string | number | undefined> = {
    maxWidth: fill || !width ? undefined : width,
  };
  if (style.color && ink) {
    paper.backgroundColor = style.color;
    paper.color = ink;
    // Make Tailwind tokens inside the paper (muted text, borders, inputs) readable on it.
    paper['--foreground'] = ink;
    paper['--muted-foreground'] = `rgb(${hexToRgb(ink)} / 0.66)`;
    paper['--border'] = `rgb(${hexToRgb(ink)} / 0.16)`;
    paper['--input'] = `rgb(${hexToRgb(ink)} / 0.2)`;
    paper['--secondary'] = `rgb(${hexToRgb(ink)} / 0.08)`;
    paper['--background'] = style.color;
    // AFFiNE editor tokens.
    paper['--affine-text-primary-color'] = ink;
    paper['--affine-background-primary-color'] = 'transparent';
  }
  const pattern = paperPattern(style.paper, ink || (document.documentElement.classList.contains('dark') && !style.color ? '#f7f6fb' : DARK_TEXT));
  if (pattern) { paper.backgroundImage = pattern.image; paper.backgroundSize = pattern.size; }
  const layer = imageLayer(style.image);
  const bg: CSSProperties | null = layer && style.image ? {
    position: 'absolute', inset: style.image.blur ? -style.image.blur * 2 : 0, pointerEvents: 'none',
    backgroundImage: layer.image, backgroundSize: layer.size, backgroundRepeat: layer.repeat, backgroundPosition: 'center',
    opacity: Number(layer.opacity), filter: layer.filter,
  } : null;
  return { paper, bg, tone: pageTone(style) as 'dark' | 'light', styled: !!(style.color || pattern || layer) };
}

/** True when a key event comes from a place where the person is typing. */
export function isTyping(event: KeyboardEvent): boolean {
  const path = event.composedPath() as HTMLElement[];
  // Duck-typed: elements in a pop-up window aren't instances of this window's HTMLElement.
  return path.some(el => !!el && typeof el.tagName === 'string' && (
    el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
    || el.classList?.contains('affine-host')));
}
