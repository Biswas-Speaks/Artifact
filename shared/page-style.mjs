/**
 * shared/page-style.mjs
 * Neronote page style: validation and CSS, shared by the notes editor
 * (frontend), the API (server) and public notebook pages (server).
 *
 * Style shape (always normalised before it is stored or rendered):
 *   { width: 'narrow'|'normal'|'wide'|'full',
 *     color: '#rrggbb' | null,            // page colour; null = follow the theme
 *     paper: 'plain'|'lined'|'grid'|'dots',
 *     image: null | { id, url, opacity: 0..100, fit: 'cover'|'contain'|'tile', blur: 0..20 },
 *     publish: boolean }                  // also use this style on the published page
 *
 * The server never trusts a client-sent image URL: it looks the image up by id
 * in the caller's own uploads and stores that URL.
 */

export const PAGE_WIDTHS = ['narrow', 'normal', 'wide', 'full'];
export const PAPERS = ['plain', 'lined', 'grid', 'dots'];
export const FITS = ['cover', 'contain', 'tile'];
export const WIDTH_PX = { narrow: 640, normal: 800, wide: 1040, full: null };
export const PAGE_COLORS = ['#ffffff', '#fbfaf7', '#fff8e7', '#fdecef', '#eaf4ff', '#e9f7ef', '#f1ecff', '#1d1b26', '#0f172a', '#14281d'];
export const DEFAULT_STYLE = Object.freeze({ width: 'normal', color: null, paper: 'plain', image: null, publish: true });

const HEX = /^#[0-9a-f]{6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Safe inside CSS url("…"): https only, no quotes, parentheses, backslashes or whitespace.
const SAFE_IMAGE_URL = /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?\/[A-Za-z0-9\-._~/%:@!$&+,;=?]*$/;

const intIn = (v, min, max, fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

/** True for an image URL that may be placed in CSS / <img src>. */
export function safeImageUrl(url) {
  return typeof url === 'string' && url.length <= 2000 && SAFE_IMAGE_URL.test(url);
}

/**
 * Validate a page style. Returns { ok: true, style } or { ok: false, error }.
 * Unknown keys are dropped; missing keys take the defaults.
 */
export function normalizePageStyle(input) {
  if (input == null) return { ok: true, style: { ...DEFAULT_STYLE } };
  if (typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Page style must be an object' };
  const style = { ...DEFAULT_STYLE };
  if (input.width !== undefined) {
    if (!PAGE_WIDTHS.includes(input.width)) return { ok: false, error: 'Page width must be narrow, normal, wide or full' };
    style.width = input.width;
  }
  if (input.color !== undefined && input.color !== null) {
    const color = typeof input.color === 'string' ? input.color.toLowerCase() : '';
    if (!HEX.test(color)) return { ok: false, error: 'Page colour must look like #a1b2c3' };
    style.color = color;
  }
  if (input.paper !== undefined) {
    if (!PAPERS.includes(input.paper)) return { ok: false, error: 'Paper must be plain, lined, grid or dots' };
    style.paper = input.paper;
  }
  if (input.publish !== undefined) {
    if (typeof input.publish !== 'boolean') return { ok: false, error: 'publish must be true or false' };
    style.publish = input.publish;
  }
  if (input.image !== undefined && input.image !== null) {
    const img = input.image;
    if (typeof img !== 'object' || Array.isArray(img) || typeof img.id !== 'string' || !UUID.test(img.id)) {
      return { ok: false, error: 'Background image must be one of your uploaded images' };
    }
    for (const [key, min, max] of [['opacity', 0, 100], ['blur', 0, 20]]) {
      if (img[key] !== undefined && (typeof img[key] !== 'number' || !Number.isFinite(img[key]) || img[key] < min || img[key] > max)) {
        return { ok: false, error: `Image ${key} must be between ${min} and ${max}` };
      }
    }
    if (img.fit !== undefined && !FITS.includes(img.fit)) return { ok: false, error: 'Image fit must be cover, contain or tile' };
    const url = typeof img.url === 'string' && safeImageUrl(img.url) ? img.url : '';
    style.image = { id: img.id, url, opacity: intIn(img.opacity, 0, 100, 35), fit: img.fit || 'cover', blur: intIn(img.blur, 0, 20, 0) };
  }
  return { ok: true, style };
}

/** Relative luminance of #rrggbb (WCAG). */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio of two #rrggbb colours. */
export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
export const DARK_TEXT = '#1d1b26';
export const LIGHT_TEXT = '#f7f6fb';
/** The readable text colour (dark or light) for a page colour. */
export function textColorFor(background) {
  if (!HEX.test(String(background).toLowerCase())) return DARK_TEXT;
  const bg = background.toLowerCase();
  const dark = contrastRatio(bg, DARK_TEXT) >= contrastRatio(bg, LIGHT_TEXT);
  const soft = dark ? DARK_TEXT : LIGHT_TEXT;
  // Mid-tone colours: fall back to pure black/white to reach WCAG AA (4.5:1).
  if (contrastRatio(bg, soft) >= 4.5) return soft;
  return contrastRatio(bg, '#000000') >= contrastRatio(bg, '#ffffff') ? '#000000' : '#ffffff';
}
/** 'dark' when the page colour needs light text. */
export function pageTone(style) {
  const ink = style?.color ? textColorFor(style.color) : DARK_TEXT;
  return ink === LIGHT_TEXT || ink === '#ffffff' ? 'dark' : 'light';
}

const rgba = (hex, alpha) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${alpha})`;

/**
 * CSS background for the paper pattern, drawn in `ink` (a #rrggbb text colour)
 * at low strength. Returns { image, size } or null for plain paper.
 */
export function paperPattern(paper, ink = DARK_TEXT) {
  const line = rgba(ink, 0.1);
  if (paper === 'lined') return { image: `repeating-linear-gradient(to bottom,transparent 0,transparent 31px,${line} 31px,${line} 32px)`, size: 'auto' };
  if (paper === 'grid') return { image: `linear-gradient(${line} 1px,transparent 1px),linear-gradient(90deg,${line} 1px,transparent 1px)`, size: '24px 24px' };
  if (paper === 'dots') return { image: `radial-gradient(${rgba(ink, 0.22)} 1.2px,transparent 1.6px)`, size: '20px 20px' };
  return null;
}

/** CSS for the background image layer (url already validated). */
export function imageLayer(image) {
  if (!image || !safeImageUrl(image.url)) return null;
  return {
    image: `url("${image.url}")`,
    size: image.fit === 'tile' ? 'auto' : image.fit,
    repeat: image.fit === 'tile' ? 'repeat' : 'no-repeat',
    opacity: String(image.opacity / 100),
    filter: image.blur ? `blur(${image.blur}px)` : 'none',
  };
}

/**
 * Stylesheet for a public notebook page. Scopes to `.paper` (the page box) and
 * `.paper-bg` (an empty element inside it for the image layer).
 */
export function pageStyleCss(input) {
  const { ok, style } = normalizePageStyle(input);
  if (!ok) return '';
  const rules = [];
  const width = WIDTH_PX[style.width];
  rules.push(`.wrap{max-width:${width ? `${width + 48}px` : 'none'}}`);
  const ink = style.color ? textColorFor(style.color) : null;
  const paper = [];
  if (style.color) paper.push(`background-color:${style.color}`, `color:${ink}`, `--fg:${ink}`, `--muted:${rgba(ink, 0.68)}`, `--line:${rgba(ink, 0.16)}`, `--code:${rgba(ink, 0.08)}`);
  const pattern = paperPattern(style.paper, ink || DARK_TEXT);
  if (pattern) paper.push(`background-image:${pattern.image}`, `background-size:${pattern.size}`);
  rules.push(`.paper{position:relative;isolation:isolate;border-radius:14px;padding:8px 28px 32px;${paper.join(';')}}`);
  if (style.color || pattern || style.image) rules.push('.paper{box-shadow:0 1px 3px rgba(0,0,0,.08),0 12px 40px rgba(0,0,0,.06)}');
  const layer = imageLayer(style.image);
  if (layer) {
    rules.push(`.paper-bg{position:absolute;inset:0;z-index:-1;border-radius:inherit;overflow:hidden;pointer-events:none}`);
    rules.push(`.paper-bg::before{content:"";position:absolute;inset:${style.image.blur ? `-${style.image.blur * 2}px` : '0'};background-image:${layer.image};background-size:${layer.size};background-repeat:${layer.repeat};background-position:center;opacity:${layer.opacity};filter:${layer.filter}}`);
  }
  if (style.color) rules.push(`body{background:${rgba(ink === LIGHT_TEXT ? '#000000' : '#ffffff', 0.04)}}`);
  return rules.join('\n');
}
