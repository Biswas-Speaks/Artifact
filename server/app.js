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
const { q, isReady }  = require('./db');
const C               = require('./config');
const { sessionUser } = require('./middleware/auth');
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

// Hosted MCP server for Claude / ChatGPT connectors (bearer-token only).
app.use(require('./routes/mcp').mcpRouter(app));

// Reject cross-site, cookie-authenticated writes (published artifacts are
// same-site subdomains, so SameSite=Lax alone does not cover them).
app.use('/api', sameOriginOnly);
app.use('/api/diagrams', express.json({ limit: '2mb' }), diagramsRouter);
app.use('/api/public/diagrams', diagramsRouter.publicRouter);
app.post('/api/subscriptions/webhook', express.raw({ type: 'application/json', limit: '1mb' }), require('./services/payments').webhook);
app.use('/api/subscriptions', express.json({ limit: '1mb' }), subsRouter);
app.use('/api', express.json({ limit: '2mb' }), api);

// ── Legacy diagram editor URL → new in-app editor ───────────────────────────
app.get('/diagrams/:id/editor', (req, res) => {
  const id = /^[0-9a-f-]{36}$/i.test(req.params.id) ? req.params.id : '';
  res.redirect(301, id ? `/diagram/${id}` : '/diagrams');
});

// ── Static assets (React SPA build) ─────────────────────────────────────────
const isDev = !C.PROD;
// ── App page views (document loads only: no API calls, assets or files) ──
const analytics = require('./services/analytics');
// Common misspellings of the developer docs URL.
app.get(['/developer', '/developer/*', '/docs', '/api-docs'], (req, res) => res.redirect(301, '/developers'));
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/') && !/\.[a-z0-9]{1,8}$/i.test(req.path)
      && /text\/html/.test(String(req.headers.accept || ''))) {
    res.on('finish', () => {
      if (res.statusCode < 400) analytics.track(req, { kind: 'app', host: C.BASE, path: req.path, status: res.statusCode });
    });
  }
  next();
});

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
  res.status(status).json(status < 500
    ? { error: err.message, ...require('./services/limits').errorExtras(err) }
    : { error: 'An unexpected server error occurred. Please try again.' });
});

module.exports = app;
