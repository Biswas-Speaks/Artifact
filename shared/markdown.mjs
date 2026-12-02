/**
 * shared/markdown.mjs
 * Small, dependency-free, XSS-safe Markdown renderer shared by the notebook
 * editor preview (frontend) and public notebook pages (server).
 *
 * Safety model: every piece of user text is HTML-escaped before any markup is
 * added, raw HTML is never passed through, and link targets are restricted to
 * http(s), mailto, site-relative and in-page URLs.
 *
 * Supported: # headings, paragraphs, line breaks, **bold**, *italic*, _italic_,
 * ~~strike~~, `code`, fenced ``` code blocks, > quotes, - / * / + lists,
 * 1. ordered lists, - [ ] / - [x] task lists, --- rules, [text](url) links and
 * ![alt](https://…) images (https only).
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const SAFE_URL = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;
// Private-use sentinels delimit stashed code spans; they cannot be typed by accident.
const CODE_OPEN = '';
const CODE_CLOSE = '';
const IMG_OPEN = '';
const IMG_CLOSE = '';
// Image sources: https only, no characters that could leave the attribute.
const SAFE_IMG = /^https:\/\/[^\s"'<>\\]+$/i;

/** Render inline markup inside an already block-split line. */
function inline(text) {
  const codeSpans = [];
  let out = escapeHtml(text).replace(/`([^`]+)`/g, (_, code) => {
    codeSpans.push(code);
    return `${CODE_OPEN}${codeSpans.length - 1}${CODE_CLOSE}`;
  });
  const images = [];
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, url) => {
    if (!SAFE_IMG.test(url.replace(/&amp;/g, '&'))) return alt;
    images.push(`<img src="${url}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`);
    return `${IMG_OPEN}${images.length - 1}${IMG_CLOSE}`;
  });
  out = out
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      // url is already escaped; decode only &amp; to test the scheme.
      const raw = url.replace(/&amp;/g, '&');
      if (!SAFE_URL.test(raw)) return label;
      const external = /^https?:/i.test(raw);
      return `<a href="${url}"${external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}>${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return out
    .replace(new RegExp(`${CODE_OPEN}(\\d+)${CODE_CLOSE}`, 'g'), (_, i) => `<code>${codeSpans[Number(i)]}</code>`)
    .replace(new RegExp(`${IMG_OPEN}(\\d+)${IMG_CLOSE}`, 'g'), (_, i) => images[Number(i)]);
}

/**
 * Convert Markdown text to sanitised HTML.
 * @param {string} source
 * @returns {string}
 */
export function renderMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let paragraph = [];
  let list = null; // { tag: 'ul'|'ol', items: string[] }
  let quote = [];

  const flushParagraph = () => {
    if (paragraph.length) html.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list) html.push(`<${list.tag}>${list.items.join('')}</${list.tag}>`);
    list = null;
  };
  const flushQuote = () => {
    if (quote.length) html.push(`<blockquote>${quote.map(inline).join('<br>')}</blockquote>`);
    quote = [];
  };
  const flushAll = () => { flushParagraph(); flushList(); flushQuote(); };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const fence = line.match(/^```\s*([\w-]*)\s*$/);
    if (fence) {
      flushAll();
      const code = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i++]);
      const lang = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : '';
      html.push(`<pre><code${lang}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (!line.trim()) { flushAll(); continue; }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2].replace(/\s+#+\s*$/, ''))}</h${level}>`);
      continue;
    }
    if (/^(\*\s*){3,}$|^(-\s*){3,}$|^(_\s*){3,}$/.test(line.trim())) { flushAll(); html.push('<hr>'); continue; }

    const quoted = line.match(/^>\s?(.*)$/);
    if (quoted) { flushParagraph(); flushList(); quote.push(quoted[1]); continue; }

    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || ordered) {
      flushParagraph(); flushQuote();
      const tag = bullet ? 'ul' : 'ol';
      if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
      let item = (bullet || ordered)[1];
      const task = bullet && item.match(/^\[([ xX])\]\s+(.*)$/);
      if (task) {
        const checked = task[1] !== ' ';
        item = `<input type="checkbox" disabled${checked ? ' checked' : ''}> ${inline(task[2])}`;
        list.items.push(`<li class="task">${item}</li>`);
      } else {
        list.items.push(`<li>${inline(item)}</li>`);
      }
      continue;
    }

    flushList(); flushQuote();
    paragraph.push(line);
  }
  flushAll();
  return html.join('\n');
}

/** Plain-text excerpt (for list previews and meta descriptions). */
export function markdownExcerpt(source, max = 160) {
  const text = String(source ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/[#>*_`~\-[\]()!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
