/**
 * server/app.js
 * Express application factory.
 *
 * Routing order:
 *   1. Subdomain middleware  – serves published artifacts on <sub>.biswa.io
 *   2. GET /verify           – email verification (redirect to SPA with result)
 *   3. /api/*                – REST API (JSON)
 *   4. Static files          – /public/dist  (React SPA assets)
 *   5. SPA fallback          – everything else → dist/index.html
 */

'use strict';

const express      = require('express');
const cookieParser = require('cookie-parser');
const path         = require('path');
const sites           = require('./sites');
const api             = require('./api');
const diagramsRouter  = require('./diagrams');
const subsRouter      = require('./subscriptions');
const { diagramEditorHTML } = require('./diagramTemplate');
const { q, isReady }  = require('./db');
const C               = require('./config');
const { sessionUser } = require('./middleware/auth');
const { getWatermark } = require('./entitlements');
const { consumeEmailToken } = require('./services/email-tokens');
const { sameOriginOnly } = require('./middleware/same-origin');

const DIST_DIR = path.join(__dirname, '../public/dist');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

// ── Security headers for the main app ──────────────────────────────────────
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Prevent the main app from being framed by other origins
  res.set('Content-Security-Policy', "frame-ancestors 'self'");
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (C.PROD && C.PROTO === 'https') res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// ── Health check (load balancers / uptime monitors) ─────────────────────────
app.get('/healthz', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(isReady() ? 200 : 503).json({ ok: isReady(), db: isReady() ? 'ready' : 'starting' });
});

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(cookieParser());

// ── Subdomain sites (must come before static/API) ───────────────────────────
app.use(require('./services/notebook-sites'));
app.use(sites);

// ── Email verification redirect ─────────────────────────────────────────────
// The user clicks the link in their email → this route verifies the token
// and redirects them to the SPA with a success/failure flag.
app.get('/verify', async (req, res) => {
  if (!isReady()) return res.redirect('/?verified=fail');
  try {
    res.redirect((await consumeEmailToken(String(req.query.token || ''))) ? '/?verified=ok' : '/?verified=fail');
  } catch (err) {
    console.error('[verify] error:', err.message);
    res.redirect('/?verified=fail');
  }
});

// ── REST API ────────────────────────────────────────────────────────────────


// ── Diagrams + Subscriptions API ────────────────────────────────────────────
// OAuth 2.0 metadata and token endpoint (server-to-server; client-authenticated).
app.use(require('./routes/oauth').publicRouter());

// Reject cross-site, cookie-authenticated writes (published artifacts are
// same-site subdomains, so SameSite=Lax alone does not cover them).
app.use('/api', sameOriginOnly);
app.use('/api/diagrams', express.json({ limit: '2mb' }), diagramsRouter);
app.post('/api/subscriptions/webhook', express.raw({ type: 'application/json', limit: '1mb' }), require('./services/payments').webhook);
app.use('/api/subscriptions', express.json({ limit: '1mb' }), subsRouter);
app.use('/api', express.json({ limit: '2mb' }), api);

// ── Diagram editor (served at /diagrams/:id/editor) ─────────────────────────
// Auth is checked via JWT cookie; the editor HTML is generated server-side
// with watermark info injected.
app.get('/diagrams/:id/editor', (req, res, next) => (async () => {
  const UUID_RE = /^[0-9a-f-]{36}$/i;
  if (!UUID_RE.test(req.params.id)) return res.status(404).send('Not found');

  if (!isReady()) return res.status(503).send('Database not ready yet.');
  const user = await sessionUser(req.cookies.sid);
  if (!user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  const uid = user.id;

  // Verify the diagram belongs to this user
  const { rows } = await q(
    `SELECT d.id, d.title, u.watermark_exempt, u.plan_id, u.subscription_expires
     FROM diagrams d
     JOIN users u ON u.id = d.user_id
     WHERE d.id = $1 AND d.user_id = $2`,
    [req.params.id, uid]
  );
  if (!rows[0]) return res.status(404).send('Diagram not found.');

  const wm = await getWatermark(uid);
  const html = diagramEditorHTML({
    diagramId: req.params.id,
    watermark: wm.watermark,
    watermarkText: wm.text,
  });
  res.type('html').send(html);
})().catch(next));

// ── Static assets (React SPA build) ─────────────────────────────────────────
const isDev = !C.PROD;
app.use(express.static(DIST_DIR, {
  index: false,
  maxAge: isDev ? 0 : '1d',
  immutable: false,
  etag: true,
  lastModified: true,
  setHeaders(res) {
    if (isDev) {
      // Dev: never cache anything — always fetch fresh
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else {
      // Production: HTML no-cache, assets revalidate via ETag
      res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
    }
  },
}));

// ── SPA fallback ─────────────────────────────────────────────────────────────
app.get('*', (_req, res) =>
  res.sendFile(path.join(DIST_DIR, 'index.html')));

// ── Global JSON error handler ─────────────────────────────────────────────
// Must have 4 parameters so Express treats it as an error handler.
// Ensures unhandled errors return JSON (not an HTML 500 page) so the
// frontend fetch() can always parse the response.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  // Expected client errors (validation, quota, permissions) are not logged as failures.
  if (status >= 500) console.error('[server] unhandled error:', err.stack || err.message || err);
  if (res.headersSent) return;
  res.status(status).json({ error: status < 500 ? err.message : 'An unexpected server error occurred. Please try again.' });
});

module.exports = app;
