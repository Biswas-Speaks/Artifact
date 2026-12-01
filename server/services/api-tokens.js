'use strict';

/**
 * Scoped API tokens (personal tokens and OAuth-issued tokens).
 *
 * A token can call ONLY the endpoints listed as tools in
 * services/integration-schema.js, and only with the matching scope. Account
 * settings, billing, admin, secrets, AI keys and token management are never
 * reachable with a token. Every endpoint then filters by the token's user.
 */

const crypto = require('crypto');
const { q } = require('../db');
const { SCOPES, scopeFor } = require('./integration-schema');

const scopes = Object.keys(SCOPES);
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

/** Scope needed for a request, or null when tokens may not call it at all. */
function requiredScope(method, path) {
  const clean = path.split('?')[0].replace(/\/+$/, '') || '/';
  return scopeFor(method, clean);
}

async function authenticateToken(token, method, path) {
  if (!/^biswa_[a-f0-9]{64}$/.test(token)) return null;
  const { rows } = await q(`SELECT t.id AS token_id,t.scopes,u.id,u.active,u.banned FROM api_tokens t JOIN users u ON u.id=t.user_id
    WHERE t.token_hash=$1 AND t.revoked_at IS NULL AND t.expires_at>now()`, [hashToken(token)]);
  const user = rows[0];
  if (!user?.active || user.banned) return null;
  const needed = requiredScope(method, path);
  if (!needed || !user.scopes.includes(needed)) {
    throw Object.assign(new Error(needed ? `This connection lacks the "${needed}" permission` : 'API tokens cannot access this endpoint'), { status: 403 });
  }
  await q('UPDATE api_tokens SET last_used_at=now() WHERE id=$1', [user.token_id]);
  return user;
}

module.exports = { scopes, hashToken, requiredScope, authenticateToken };
