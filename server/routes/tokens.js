'use strict';
const crypto = require('crypto');
const { scopes, hashToken } = require('../services/api-tokens');
const { getEntitlements } = require('../entitlements');
const { limitError } = require('../services/limits');
module.exports = function register(router, { q, transaction, requireDB, requireAuth, requireUUID, wrap }) {
  router.get('/tokens', requireDB, requireAuth, wrap(async (req, res) => {
    const { rows } = await q('SELECT id,name,scopes,client_id,created_at,expires_at,last_used_at,revoked_at FROM api_tokens WHERE user_id=$1 ORDER BY created_at DESC', [req.uid]);
    res.set('Cache-Control', 'no-store').json({ tokens: rows, availableScopes: scopes });
  }));
  router.post('/tokens', requireDB, requireAuth, wrap(async (req, res) => {
    const { name, scopes: requested, expiresInDays = 90 } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || !Array.isArray(requested) || !requested.length || requested.some(s => !scopes.includes(s)) ||
        !Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365) return res.status(400).json({ error: 'Choose a name, valid scopes and expiry between 1 and 365 days' });
    const token = 'biswa_' + crypto.randomBytes(32).toString('hex');
    const record = await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
      const { rows: count } = await query('SELECT COUNT(*)::int AS n FROM api_tokens WHERE user_id=$1 AND client_id IS NULL AND revoked_at IS NULL AND expires_at>now()', [req.uid]);
      const { limits } = await getEntitlements(req.uid, query);
      if (count[0].n >= limits.apiTokens) throw limitError('apiTokens', count[0].n, limits.apiTokens, `Your plan allows ${limits.apiTokens} active API token${limits.apiTokens === 1 ? '' : 's'}. Revoke one or upgrade.`);
      const { rows } = await query('INSERT INTO api_tokens (user_id,name,token_hash,scopes,expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,scopes,expires_at', [req.uid, name.trim(), hashToken(token), [...new Set(requested)], new Date(Date.now() + expiresInDays * 86400000)]);
      return rows[0];
    });
    res.set('Cache-Control', 'no-store').status(201).json({ ...record, token });
  }));
  router.delete('/tokens/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await q('UPDATE api_tokens SET revoked_at=now() WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    res.json({ ok: true });
  }));
};
