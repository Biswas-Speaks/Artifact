'use strict';

/**
 * server/middleware/auth.js
 * Shared authentication for browser sessions (HttpOnly `sid` JWT cookie) and
 * scoped API tokens (`Authorization: Bearer biswa_…`).
 */

const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { q } = require('../db');
const C = require('../config');
const { authenticateToken } = require('../services/api-tokens');

const UUID_RE = /^[0-9a-f-]{36}$/i;
const SESSION_DAYS = 7;

const tokenLimit = rateLimit({
  windowMs: 60_000, limit: 120, keyGenerator: req => req.uid,
  validate: false, standardHeaders: true, legacyHeaders: false,
  message: { error: 'API token rate limit reached (120 requests per minute).' },
});

/** Sign a session cookie. `sv` ties it to the user's current session_version. */
function setSessionCookie(res, userId, sessionVersion = 0) {
  res.cookie('sid', jwt.sign({ uid: userId, sv: sessionVersion }, C.SECRET, { expiresIn: `${SESSION_DAYS}d` }), {
    httpOnly: true, sameSite: 'lax', secure: C.COOKIE_SECURE, maxAge: SESSION_DAYS * 864e5,
  });
}

/**
 * Resolve the account behind a session cookie. Account state is re-checked on
 * every request so a ban, deactivation or password change takes effect
 * immediately for existing cookies.
 */
async function sessionUser(cookie) {
  let claims;
  try { claims = jwt.verify(cookie, C.SECRET); } catch { return null; }
  if (typeof claims.uid !== 'string' || !UUID_RE.test(claims.uid)) return null;
  const { rows } = await q('SELECT id,active,banned,session_version FROM users WHERE id=$1', [claims.uid]);
  const user = rows[0];
  if (!user || user.active !== true || user.banned !== false) return null;
  if ((claims.sv ?? 0) !== (user.session_version ?? 0)) return null;
  return user;
}

async function requireAuth(req, res, next) {
  try {
    const bearer = req.headers.authorization;
    const user = bearer
      ? await authenticateToken(bearer.replace(/^Bearer\s+/i, ''), req.method, req.originalUrl)
      : await sessionUser(req.cookies?.sid);
    if (!user) {
      if (!bearer) res.clearCookie('sid');
      return res.status(401).json({ error: 'Sign in with an active account to continue.' });
    }
    req.uid = user.id;
    if (bearer) { req.apiToken = true; return tokenLimit(req, res, next); }
    next();
  } catch (error) { next(error); }
}

module.exports = { requireAuth, sessionUser, setSessionCookie };
