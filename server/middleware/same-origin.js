'use strict';

/**
 * CSRF defence for cookie-authenticated API writes.
 *
 * Published artifacts run arbitrary user JavaScript on <name>.BASE_DOMAIN,
 * which is "same-site" with the main app, so SameSite=Lax cookies are still
 * sent on their requests. Browsers always attach an Origin header to
 * cross-origin fetch/XHR and form POSTs, so any unsafe request whose Origin is
 * present and is not the application's own origin is rejected.
 *
 * Exempt: Bearer-token requests (no ambient cookies) and the Razorpay webhook
 * (server-to-server, verified by HMAC signature).
 */

const C = require('../config');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT_PATHS = new Set(['/subscriptions/webhook']);

function allowedOrigins() {
  const origins = new Set([C.SITE_URL]);
  const port = C.PPORT ? `:${C.PPORT}` : '';
  origins.add(`${C.PROTO}://${C.BASE}${port}`);
  origins.add(`${C.PROTO}://www.${C.BASE}${port}`);
  return origins;
}
const ALLOWED = allowedOrigins();

function sameOriginOnly(req, res, next) {
  if (SAFE_METHODS.has(req.method) || EXEMPT_PATHS.has(req.path)) return next();
  if (/^Bearer\s/i.test(req.headers.authorization || '')) return next();
  const origin = req.headers.origin;
  if (!origin || ALLOWED.has(origin)) return next();
  // Same host as the request (e.g. accessed by IP or an alternate hostname).
  if (origin === `${req.protocol}://${req.get('host')}`) return next();
  res.status(403).json({ error: 'Cross-origin request blocked.' });
}

module.exports = { sameOriginOnly, allowedOrigins };
