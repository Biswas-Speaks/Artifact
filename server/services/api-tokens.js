'use strict';
const crypto = require('crypto');
const { q } = require('../db');
const scopes = ['artifacts:read', 'artifacts:write', 'artifacts:publish', 'notes:read', 'notes:write', 'notes:publish'];
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

/** Explicit allowlist: tokens cannot access credentials, account/admin/billing or AI keys. */
function requiredScope(method, path) {
  path = path.split('?')[0].replace(/\/$/, '');
  if (/^\/api\/artifacts(?:\/[0-9a-f-]{36})?$/i.test(path)) {
    if (method === 'GET') return 'artifacts:read';
    if (['POST', 'PUT', 'DELETE'].includes(method)) return 'artifacts:write';
  }
  if (method === 'POST' && /^\/api\/artifacts\/[0-9a-f-]{36}\/(publish|unpublish)$/i.test(path)) return 'artifacts:publish';
  if (/^\/api\/notes\/(workspace|notebooks(?:\/[0-9a-f-]{36})?)$/i.test(path)) {
    if (method === 'GET') return 'notes:read';
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return 'notes:write';
  }
  if (method === 'POST' && /^\/api\/notes\/notebooks\/[0-9a-f-]{36}\/(publish|unpublish)$/i.test(path)) return 'notes:publish';
  return null;
}
async function authenticateToken(token, method, path) {
  if (!/^biswa_[a-f0-9]{64}$/.test(token)) return null;
  const { rows } = await q(`SELECT t.id AS token_id,t.scopes,u.id,u.active,u.banned FROM api_tokens t JOIN users u ON u.id=t.user_id
    WHERE t.token_hash=$1 AND t.revoked_at IS NULL AND t.expires_at>now()`, [hashToken(token)]);
  const user = rows[0];
  if (!user?.active || user.banned) return null;
  const needed = requiredScope(method, path);
  if (!needed || !user.scopes.includes(needed)) throw Object.assign(new Error('API token does not allow this operation'), { status: 403 });
  await q('UPDATE api_tokens SET last_used_at=now() WHERE id=$1', [user.token_id]);
  return user;
}
module.exports = { scopes, hashToken, requiredScope, authenticateToken };
