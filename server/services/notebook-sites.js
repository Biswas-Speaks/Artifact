'use strict';

/**
 * Public notebook pages: https://<workspace>.BASE_DOMAIN/<notebook>
 *
 * Serves only the published snapshot (live_title/live_body), rendered with the
 * shared XSS-safe Markdown renderer under a script-free CSP. Private or unknown
 * notebook paths redirect to the main app, where the owner can sign in.
 * Requests for hosts that are not notebook workspaces fall through to the
 * artifact site handler.
 */

const path = require('path');
const { pathToFileURL } = require('url');
const { q, isReady } = require('../db');
const C = require('../config');
const { esc } = require('./html');

let markdown, pageStyle;
/** Lazy-load the ESM renderer shared with the frontend. */
const loadMarkdown = () => (markdown ??= import(pathToFileURL(path.join(__dirname, '../../shared/markdown.mjs')).href));
const loadPageStyle = () => (pageStyle ??= import(pathToFileURL(path.join(__dirname, '../../shared/page-style.mjs')).href));

const PAGE_CSS = `
:root{--bg:#fbfaf7;--fg:#1d1b26;--muted:#6b6880;--line:#e7e4dc;--accent:#6254d9;--code:#f1efe8}
@media (prefers-color-scheme:dark){:root{--bg:#0f0e16;--fg:#ecebf3;--muted:#9a97ad;--line:#25233a;--accent:#a99cff;--code:#1b1a28}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.7 ui-sans-serif,system-ui,sans-serif}
.wrap{max-width:760px;margin:0 auto;padding:40px 24px 80px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:20px;border-bottom:1px solid var(--line);font-size:14px}
.brand{display:flex;align-items:center;gap:10px;color:var(--fg);text-decoration:none;font-weight:600}
h1{font-size:2.3em;line-height:1.15;margin:40px 0 8px;letter-spacing:-.02em}
.meta{color:var(--muted);font-size:14px;margin:0 0 32px}
article h2,article h3{margin:1.8em 0 .5em;line-height:1.25}
a{color:var(--accent)}code{background:var(--code);padding:.1em .35em;border-radius:5px;font-size:.88em}
pre{background:var(--code);padding:16px;border-radius:10px;overflow:auto}pre code{background:none;padding:0}
blockquote{margin:1.2em 0;padding:.2em 1em;border-left:3px solid var(--accent);color:var(--muted)}
hr{border:0;border-top:1px solid var(--line);margin:2em 0}img{max-width:100%;height:auto;border-radius:8px}li.task{list-style:none;margin-left:-1.2em}
.list{list-style:none;padding:0;margin:0}.list li{border-bottom:1px solid var(--line)}
.list a{display:block;padding:18px 0;text-decoration:none;color:var(--fg);font-weight:600}
.list span{display:block;color:var(--muted);font-weight:400;font-size:14px}
.foot{margin-top:56px;padding-top:20px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}`;

const LOGO = `<svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="3" fill="#ff6b5b"/><circle cx="23" cy="9" r="6" fill="#4d7cff"/><path d="M9 18l6 11H3z" fill="#ffc83d"/><rect x="17" y="17" width="12" height="12" rx="6" fill="#3ddc97"/></svg>`;

function page({ title, workspace, body, loginUrl, extraCss = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${PAGE_CSS}${extraCss ? '\n' + extraCss.replace(/<\//g, '<\\/') : ''}</style></head>
<body><div class="wrap">
<header class="top"><a class="brand" href="/">${LOGO}${esc(workspace.name)}</a><a href="${esc(loginUrl)}">Open in workspace</a></header>
${body}
<footer class="foot">Published with Biswa Artifacts</footer>
</div></body></html>`;
}

module.exports = async function notebookSites(req, res, next) {
  try {
    const host = req.hostname.toLowerCase();
    if (!host.endsWith('.' + C.BASE) || !isReady()) return next();
    const slug = host.slice(0, -(C.BASE.length + 1));
    if (!/^[a-z0-9-]{1,63}$/.test(slug)) return next();
    const { rows } = await q(
      `SELECT w.id,w.name,w.slug FROM note_workspaces w JOIN users u ON u.id=w.user_id
       WHERE w.slug=$1 AND u.active=TRUE AND u.banned=FALSE`, [slug]);
    const ws = rows[0];
    if (!ws) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).send('Read-only notebook URL');

    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");

    const notebookSlug = req.path.replace(/^\/+|\/+$/g, '');
    const loginUrl = `${C.SITE_URL}/notes?workspace=${encodeURIComponent(ws.slug)}${notebookSlug ? `&notebook=${encodeURIComponent(notebookSlug)}` : ''}`;
    const { rows: notebooks } = await q(
      `SELECT slug,live_title,live_body,live_style,updated_at FROM notebooks
       WHERE workspace_id=$1 AND published=TRUE AND ($2='' OR slug=$2) ORDER BY updated_at DESC`,
      [ws.id, notebookSlug]);
    if (notebookSlug && !notebooks[0]) return res.redirect(loginUrl);

    const { renderMarkdown, markdownExcerpt } = await loadMarkdown();
    let title, body, extraCss = '';
    if (notebookSlug) {
      const nb = notebooks[0];
      title = nb.live_title;
      const updated = new Date(nb.updated_at).toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric' });
      body = `<div class="paper"><div class="paper-bg" aria-hidden="true"></div><h1>${esc(title)}</h1><p class="meta">Updated ${esc(updated)}</p><article>${renderMarkdown(nb.live_body || '')}</article></div>`;
      if (nb.live_style) extraCss = (await loadPageStyle()).pageStyleCss(nb.live_style);
    } else {
      title = ws.name;
      const items = notebooks.map(n =>
        `<li><a href="/${esc(n.slug)}">${esc(n.live_title)}<span>${esc(markdownExcerpt(n.live_body, 140))}</span></a></li>`).join('');
      body = `<h1>${esc(title)}</h1><p class="meta">${notebooks.length} published notebook${notebooks.length === 1 ? '' : 's'}</p>
        ${items ? `<ul class="list">${items}</ul>` : '<p class="meta">Nothing has been published here yet.</p>'}`;
    }
    res.type('html').send(page({ title, workspace: ws, body, loginUrl, extraCss }));
    require('./analytics').track(req, { kind: 'notebook', host, path: '/' + notebookSlug });
  } catch (error) { next(error); }
};
