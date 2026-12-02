/**
 * server/sites.js
 * Subdomain middleware — serves published artifacts on <subdomain>.BASE_DOMAIN.
 *
 * Changes from original:
 *  - Serves live_pages / live_css / live_js (not the draft copy)
 *  - Shows "pending review" page for review_status = 'pending'
 *  - Shows "removed" page for status = 'suspended'
 *  - Injects a small unobtrusive "Report" link before </body>
 *  - Adds security headers (X-Content-Type-Options, Referrer-Policy, CSP)
 *  - POST /__report forwards to the /api/report handler
 */

'use strict';

const express  = require('express');
const jwt      = require('jsonwebtoken');
const bcrypt   = require('bcryptjs');
const { q }    = require('./db');
const C        = require('./config');

// ── HTML helpers ────────────────────────────────────────────────────────────

const { esc } = require('./services/html');
const { submitReport } = require('./services/reports');
const analytics = require('./services/analytics');
const { handleProxy } = require('./routes/proxy');

/** Minimal "info page" wrapper. */
const infoPage = (title, body) => `<!doctype html><html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;
       background:#0a0c14;color:#eef0f8;font-family:system-ui;text-align:center}
  .box{max-width:400px;padding:40px 24px}
  .icon{font-size:40px;margin-bottom:12px}
  h1{font-size:22px;margin:0 0 8px}
  p{color:#97a0b8;font-size:14px;margin:0}
</style>
</head><body><div class="box">${body}</div></body></html>`;

const { PAGES } = require('./services/status-pages');
const pendingPage = (name) => PAGES.review(name);
const suspendedPage = () => PAGES.removed();

/** Password gate HTML. */
const gate = (name, err) => `<!doctype html><html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Protected — ${esc(name)}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;
       background:#0a0c14;color:#eef0f8;font-family:system-ui}
  form{background:#141826;border:1px solid #242a3d;border-radius:20px;
       padding:30px;width:min(340px,90vw);text-align:center}
  input,button{width:100%;padding:11px;border-radius:10px;border:1px solid #242a3d;
               font:inherit;margin-top:12px;box-sizing:border-box}
  input{background:#0a0c14;color:#fff}
  button{background:linear-gradient(135deg,#6d5df6,#e84fb0);color:#fff;
         border:0;font-weight:600;cursor:pointer}
  .e{color:#fb7185;font-size:13px;margin:8px 0 0}
</style></head><body>
<form method="post" action="/__unlock">
  <div style="font-size:36px">🔒</div>
  <h3 style="margin:6px 0 0">${esc(name)}</h3>
  <p style="color:#97a0b8;margin:4px 0 0;font-size:14px">This page is password protected</p>
  ${err ? `<p class="e">${esc(err)}</p>` : ''}
  <input type="password" name="password" placeholder="Enter password" autofocus required>
  <button type="submit">Open</button>
</form></body></html>`;

/** Report page HTML. */
const reportPage = (artifactName, siteKey, err, success) => `<!doctype html><html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Report — ${esc(artifactName)}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;
       background:#0a0c14;color:#eef0f8;font-family:system-ui;padding:20px;box-sizing:border-box}
  form{background:#141826;border:1px solid #242a3d;border-radius:20px;
       padding:30px;width:min(400px,100%)}
  h2{margin:0 0 4px;font-size:18px}
  p{color:#97a0b8;font-size:13px;margin:0 0 20px}
  label{display:block;font-size:13px;margin-bottom:6px;color:#97a0b8}
  select,textarea,button{width:100%;padding:10px 12px;border-radius:10px;
    border:1px solid #242a3d;background:#0a0c14;color:#eef0f8;font:inherit;
    margin-bottom:14px;box-sizing:border-box}
  textarea{resize:vertical;min-height:80px}
  button{background:linear-gradient(135deg,#6d5df6,#e84fb0);border:0;
         font-weight:600;cursor:pointer;color:#fff}
  .e{color:#fb7185;font-size:13px;margin:-8px 0 10px}
  .ok{color:#4ade80;font-size:14px;margin:0}
  a{color:#a5b4fc}
</style>
${siteKey ? `<script src="https://challenges.cloudflare.com/turnstile/v1/api.js" async defer></script>` : ''}
</head><body>
<form method="post" action="/__report">
  <h2>Report this page</h2>
  <p>Reporting <b>${esc(artifactName)}</b>. This will be reviewed by our team.</p>
  ${success ? `<p class="ok">✓ Report submitted. Thank you.</p>` : ''}
  ${err     ? `<p class="e">${esc(err)}</p>` : ''}
  ${!success ? `
  <label for="reason">Reason</label>
  <select id="reason" name="reason" required>
    <option value="">Select a reason…</option>
    <option value="spam">Spam</option>
    <option value="phishing">Phishing / scam</option>
    <option value="malware">Malware / harmful links</option>
    <option value="misinformation">Misinformation</option>
    <option value="illegal">Illegal content</option>
    <option value="harassment">Harassment / abuse</option>
    <option value="other">Other</option>
  </select>
  <label for="msg">Additional details <span style="font-size:11px">(optional)</span></label>
  <textarea id="msg" name="message" maxlength="500" placeholder="Describe the issue…"></textarea>
  ${siteKey ? `<div class="cf-turnstile" data-sitekey="${esc(siteKey)}"></div><br>` : ''}
  <button type="submit">Submit report</button>` : ''}
  <p style="margin-top:10px"><a href="/">← Back to page</a></p>
</form></body></html>`;

// ── Brute-force limiter for password unlock ─────────────────────────────────

const hits = new Map();
const tooMany = (k) => {
  const n = (hits.get(k) || 0) + 1;
  hits.set(k, n);
  setTimeout(() => hits.delete(k), 15 * 60 * 1000).unref();
  return n > 10;
};

// ── Security headers for served artifact pages ─────────────────────────────

function setArtifactHeaders(res) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Allow the artifact to frame external sites, but not the main biswa.io app.
  // The main app sets its own frame-ancestors 'self' separately.
  res.set(
    'Content-Security-Policy',
    "frame-ancestors *; default-src * 'unsafe-inline' 'unsafe-eval' data: blob:;"
  );
}

// ── Main serve function ─────────────────────────────────────────────────────

async function serve(req, res) {
  const sub = req.sub;
  if (!/^[a-z0-9-]{1,40}$/.test(sub)) return res.status(404).type('html').send(PAGES.notFound());

  const { rows } = await q(
    `SELECT id, name, live_pages, live_css, live_js, pw_hash, status, review_status, lifecycle_unpublished_at
     FROM   artifacts
     WHERE  subdomain = $1`,
    [sub]
  );
  const a = rows[0];

  // No published artifact at this subdomain
  if (!a) {
    // Archived after a plan ended, or simply free.
    const { rows: arch } = await q('SELECT name FROM archived_artifacts WHERE subdomain=$1 LIMIT 1', [sub]);
    res.set('Cache-Control', 'no-store');
    return res.status(404).type('html').send(arch[0] ? PAGES.archived(arch[0].name) : PAGES.notFound());
  }

  // Pending review
  if (a.review_status === 'pending') {
    return res.status(200).send(pendingPage(a.name));
  }

  // Suspended
  if (a.status === 'suspended') {
    return res.status(200).send(suspendedPage());
  }

  // Not live (unpublished or draft)
  if (a.status !== 'published' || !a.live_pages) {
    res.set('Cache-Control', 'no-store');
    return res.status(404).type('html').send(a.lifecycle_unpublished_at ? PAGES.offline(a.name) : PAGES.notPublished(a.name));
  }

  // ── Password gate ─────────────────────────────────────────────────────────
  if (a.pw_hash) {
    let unlocked = false;
    try { unlocked = jwt.verify(req.cookies.ap, C.SECRET).aid === a.id; } catch { /* not unlocked */ }

    if (!unlocked && req.method === 'POST' && req.path === '/__unlock') {
      const ip = req.headers['cf-connecting-ip'] || req.ip;
      if (tooMany(ip + sub)) {
        return res.status(429).send(gate(a.name, 'Too many attempts. Try later.'));
      }
      if (await bcrypt.compare(String((req.body || {}).password || ''), a.pw_hash)) {
        res.cookie(
          'ap',
          jwt.sign({ aid: a.id }, C.SECRET, { expiresIn: '12h' }),
          { httpOnly: true, sameSite: 'lax', secure: C.COOKIE_SECURE, maxAge: 12 * 3600e3 }
        );
        return res.redirect('/');
      }
      return res.status(401).send(gate(a.name, 'Wrong password'));
    }

    if (!unlocked) return res.status(401).send(gate(a.name));
  }

  // ── Report form ────────────────────────────────────────────────────────────
  if (req.path === '/__report') {
    if (req.method === 'GET') {
      return res.send(reportPage(a.name, C.TURNSTILE_SITE_KEY, null, false));
    }
    if (req.method === 'POST') {
      const ip = req.headers['cf-connecting-ip'] || req.ip || '';
      if (tooMany('report:' + ip)) return res.status(429).send(reportPage(a.name, C.TURNSTILE_SITE_KEY, 'Too many reports. Try later.', false));
      const { reason = '', message = '', 'cf-turnstile-response': turnstileToken = '' } = req.body || {};
      const result = await submitReport({ artifactId: a.id, reason, message, turnstileToken, ip });
      return res.status(result.ok ? 200 : result.status)
        .send(reportPage(a.name, C.TURNSTILE_SITE_KEY, result.ok ? null : result.error, result.ok));
    }
  }

  // ── Secret Proxy: /__proxy/<name>/<path> (secret added server-side) ────────
  if (req.path.startsWith('/__proxy/')) return handleProxy(req, res, a);

  // ── Static assets ──────────────────────────────────────────────────────────
  setArtifactHeaders(res);
  res.set('Cache-Control', 'no-cache');

  let p;
  try { p = decodeURIComponent(req.path); } catch { return res.status(400).send('Bad request'); }

  if (p === '/style.css') return res.type('css').send(a.live_css || '');
  if (p === '/script.js') return res.type('js').send(a.live_js || '');

  // ── HTML pages ─────────────────────────────────────────────────────────────
  let name = p === '/' ? 'index.html' : p.slice(1);
  if (!name.endsWith('.html')) name += '.html';

  const page = a.live_pages.find((x) => x.n === name);
  if (!page) return res.status(404).send('Page not found');

  // Inject report link just before </body>
  const reportLink = `<div style="position:fixed;bottom:8px;right:10px;font-size:11px;opacity:.45;z-index:9999;font-family:system-ui">
<a href="/__report" style="color:inherit;text-decoration:none" rel="nofollow">Report this page</a>
</div>`;

  const html = `<!doctype html><html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(a.name)}</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
${page.h}
<script src="/script.js"></script>
${reportLink}
</body></html>`;

  res.type('html').send(html);
  analytics.track(req, { kind: 'artifact', host: req.hostname, path: '/' + (name === 'index.html' ? '' : name), artifactId: a.id });
}

// ── Middleware export ───────────────────────────────────────────────────────

const { isReady } = require('./db');

module.exports = (req, res, next) => {
  const host = req.hostname.toLowerCase();
  if (host === C.BASE || host === 'www.' + C.BASE || !host.endsWith('.' + C.BASE)) return next();

  req.sub = host.slice(0, -(C.BASE.length + 1));

  // Return a friendly page if the DB hasn't connected yet
  if (!isReady()) {
    return res.status(503).send(infoPage('Starting up',
      `<div class="icon">⏳</div><h1>Starting up</h1><p>The server is connecting to the database. Please try again in a moment.</p>`
    ));
  }

  // Parse URL-encoded body for password unlock and report form submissions.
  // Proxy calls keep their raw body for forwarding.
  const parse = req.path.startsWith('/__proxy/') ? (_q, _s, next) => next() : express.urlencoded({ extended: false, limit: '4kb' });
  parse(req, res, () =>
    serve(req, res).catch((e) => {
      console.error('[sites] error:', e);
      res.status(500).send('Server error');
    })
  );
};
