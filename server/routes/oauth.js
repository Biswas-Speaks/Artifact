'use strict';

/**
 * OAuth 2.0 authorization server (authorization code + optional PKCE S256,
 * rotating refresh tokens) for hosted AI clients such as ChatGPT GPT Actions.
 *
 * Clients are registered by the operator in OAUTH_CLIENTS (JSON array):
 *   [{"id":"chatgpt","name":"ChatGPT","secret":"<random>",
 *     "redirect_uris":["https://chatgpt.com/aip/g-…/oauth/callback"]}]
 *
 * Access tokens are ordinary scoped API tokens (services/api-tokens.js), so
 * every existing scope, ownership, quota and verification rule applies. Each
 * user keeps at most one token per client; re-authorizing replaces it.
 *
 * Endpoints
 *   GET  /.well-known/oauth-authorization-server   metadata (RFC 8414)
 *   GET  /api/oauth/client                         consent-page lookup (session)
 *   POST /api/oauth/authorize                      approve → redirect URL (session)
 *   POST /oauth/token                              code / refresh exchange (client auth)
 */

const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const C = require('../config');
const { q, transaction, isReady } = require('../db');
const { scopes: SCOPES, hashToken } = require('../services/api-tokens');

const CODE_TTL_SECONDS = 300;
const ACCESS_TTL_DAYS = 30;
const REFRESH_TTL_DAYS = 180;
const DEFAULT_SCOPES = ['artifacts:read', 'notes:read'];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (prefix) => prefix + crypto.randomBytes(32).toString('hex');

/** Parse OAUTH_CLIENTS once; invalid entries are rejected loudly at startup. */
function loadClients(raw = process.env.OAUTH_CLIENTS) {
  if (!raw) return new Map();
  let list;
  try { list = JSON.parse(raw); } catch { throw new Error('OAUTH_CLIENTS must be a JSON array'); }
  if (!Array.isArray(list)) throw new Error('OAUTH_CLIENTS must be a JSON array');
  const clients = new Map();
  for (const c of list) {
    if (!c || typeof c.id !== 'string' || !/^[\w.-]{2,64}$/.test(c.id)) throw new Error('OAUTH_CLIENTS: each client needs an id');
    if (typeof c.secret !== 'string' || c.secret.length < 24) throw new Error(`OAUTH_CLIENTS: client ${c.id} needs a secret of 24+ characters`);
    if (!Array.isArray(c.redirect_uris) || !c.redirect_uris.length) throw new Error(`OAUTH_CLIENTS: client ${c.id} needs redirect_uris`);
    for (const uri of c.redirect_uris) {
      const u = new URL(uri);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) {
        throw new Error(`OAUTH_CLIENTS: ${uri} must use https`);
      }
    }
    clients.set(c.id, { id: c.id, name: String(c.name || c.id).slice(0, 80), secretHash: sha256(c.secret), redirectUris: c.redirect_uris });
  }
  return clients;
}
let clients = loadClients();

function parseScopes(scope) {
  const requested = typeof scope === 'string' && scope.trim() ? [...new Set(scope.trim().split(/[\s,]+/))] : DEFAULT_SCOPES;
  if (requested.some(s => !SCOPES.includes(s))) throw fail('invalid_scope');
  return requested;
}

/** Validate an authorization request; returns the client and normalized params. */
function validateAuthorizeParams(p) {
  const client = clients.get(String(p.client_id || ''));
  if (!client) throw fail('Unknown application', 400);
  if (!client.redirectUris.includes(p.redirect_uri)) throw fail('This redirect address is not registered for the application', 400);
  if ((p.response_type || 'code') !== 'code') throw fail('Only response_type=code is supported');
  if (p.code_challenge && (p.code_challenge_method || 'plain') !== 'S256') throw fail('Only S256 PKCE is supported');
  if (p.code_challenge && !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge)) throw fail('Invalid code_challenge');
  if (p.state !== undefined && (typeof p.state !== 'string' || p.state.length > 500)) throw fail('Invalid state');
  return { client, scopes: parseScopes(p.scope), redirectUri: p.redirect_uri, state: p.state, challenge: p.code_challenge || null };
}

function redirectWith(uri, params) {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  return url.toString();
}

/** Authenticate the client from HTTP Basic or body credentials (timing-safe). */
function authenticateClient(req) {
  let id = req.body?.client_id;
  let secret = req.body?.client_secret;
  const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization || '');
  if (basic) {
    const decoded = Buffer.from(basic[1], 'base64').toString('utf8');
    const i = decoded.indexOf(':');
    id = decodeURIComponent(decoded.slice(0, i)); secret = decodeURIComponent(decoded.slice(i + 1));
  }
  const client = clients.get(String(id || ''));
  if (!client || typeof secret !== 'string') return null;
  const a = Buffer.from(sha256(secret), 'hex');
  const b = Buffer.from(client.secretHash, 'hex');
  return crypto.timingSafeEqual(a, b) ? client : null;
}

/** Issue an access+refresh pair, replacing the user's previous token for this client. */
async function issueTokens(query, { userId, clientId, scopes }) {
  const access = randomToken('biswa_');
  const refresh = randomToken('biswar_');
  await query('UPDATE api_tokens SET revoked_at=now() WHERE user_id=$1 AND client_id=$2 AND revoked_at IS NULL', [userId, clientId]);
  await query(
    `INSERT INTO api_tokens (user_id,name,token_hash,scopes,expires_at,client_id,refresh_hash,refresh_expires_at)
     VALUES ($1,$2,$3,$4,now()+make_interval(days=>$5),$6,$7,now()+make_interval(days=>$8))`,
    [userId, `OAuth: ${clients.get(clientId)?.name || clientId}`, hashToken(access), scopes, ACCESS_TTL_DAYS, clientId, sha256(refresh), REFRESH_TTL_DAYS]);
  return {
    access_token: access, token_type: 'bearer', expires_in: ACCESS_TTL_DAYS * 86400,
    refresh_token: refresh, scope: scopes.join(' '),
  };
}

const tokenLimiter = rateLimit({
  windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, validate: false,
  keyGenerator: (req) => req.headers['cf-connecting-ip'] || req.ip,
  message: { error: 'temporarily_unavailable', error_description: 'Too many token requests' },
});

const oauthError = (res, error, description, status = 400) =>
  res.status(status).set('Cache-Control', 'no-store').json({ error, error_description: description });

/** Public endpoints mounted on the app (outside /api, before the CSRF guard). */
function publicRouter() {
  const router = express.Router();

  router.get('/.well-known/oauth-authorization-server', (_req, res) => {
    res.json({
      issuer: C.SITE_URL,
      authorization_endpoint: `${C.SITE_URL}/oauth/authorize`,
      token_endpoint: `${C.SITE_URL}/oauth/token`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      scopes_supported: SCOPES,
    });
  });

  router.post('/oauth/token', tokenLimiter, express.urlencoded({ extended: false, limit: '8kb' }), express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      if (!isReady()) return oauthError(res, 'temporarily_unavailable', 'Database not ready', 503);
      const client = authenticateClient(req);
      if (!client) return oauthError(res, 'invalid_client', 'Client authentication failed', 401);
      const grant = req.body?.grant_type;

      if (grant === 'authorization_code') {
        const { code, redirect_uri: redirectUri, code_verifier: verifier } = req.body;
        if (typeof code !== 'string') return oauthError(res, 'invalid_request', 'code is required');
        const result = await transaction(async query => {
          const { rows } = await query(
            `UPDATE oauth_codes SET used=TRUE WHERE code_hash=$1 AND used=FALSE AND expires_at>now() RETURNING *`, [sha256(code)]);
          const row = rows[0];
          if (!row || row.client_id !== client.id || row.redirect_uri !== redirectUri) return { error: 'invalid_grant' };
          if (row.code_challenge) {
            if (typeof verifier !== 'string' || b64url(crypto.createHash('sha256').update(verifier).digest()) !== row.code_challenge) {
              return { error: 'invalid_grant' };
            }
          }
          const { rows: users } = await query('SELECT id FROM users WHERE id=$1 AND active=TRUE AND banned=FALSE', [row.user_id]);
          if (!users[0]) return { error: 'invalid_grant' };
          return issueTokens(query, { userId: row.user_id, clientId: client.id, scopes: row.scopes });
        });
        if (result.error) return oauthError(res, result.error, 'The authorization code is invalid, expired or already used');
        return res.set('Cache-Control', 'no-store').json(result);
      }

      if (grant === 'refresh_token') {
        const refresh = req.body?.refresh_token;
        if (typeof refresh !== 'string' || !/^biswar_[a-f0-9]{64}$/.test(refresh)) return oauthError(res, 'invalid_grant', 'Invalid refresh token');
        const result = await transaction(async query => {
          const { rows } = await query(
            `SELECT t.id,t.user_id,t.scopes,t.client_id FROM api_tokens t JOIN users u ON u.id=t.user_id
             WHERE t.refresh_hash=$1 AND t.revoked_at IS NULL AND t.refresh_expires_at>now()
               AND u.active=TRUE AND u.banned=FALSE FOR UPDATE OF t`, [sha256(refresh)]);
          const row = rows[0];
          if (!row || row.client_id !== client.id) return { error: 'invalid_grant' };
          return issueTokens(query, { userId: row.user_id, clientId: client.id, scopes: row.scopes });
        });
        if (result.error) return oauthError(res, 'invalid_grant', 'The refresh token is invalid, expired or revoked');
        return res.set('Cache-Control', 'no-store').json(result);
      }

      return oauthError(res, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
    } catch (error) { next(error); }
  });

  return router;
}

/** Session-authenticated consent endpoints, registered on the /api router. */
function registerApi(router, { requireDB, requireAuth, requireVerified, wrap }) {
  router.get('/oauth/client', requireDB, requireAuth, wrap(async (req, res) => {
    const { client, scopes } = validateAuthorizeParams(req.query);
    res.set('Cache-Control', 'no-store').json({ client: { id: client.id, name: client.name }, scopes });
  }));

  router.post('/oauth/authorize', requireDB, requireAuth, requireVerified, wrap(async (req, res) => {
    const params = validateAuthorizeParams(req.body || {});
    if (req.body?.approve !== true) {
      return res.json({ redirect: redirectWith(params.redirectUri, { error: 'access_denied', state: params.state }) });
    }
    const code = crypto.randomBytes(32).toString('hex');
    await q(
      `INSERT INTO oauth_codes (code_hash,client_id,user_id,scopes,redirect_uri,code_challenge,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,now()+make_interval(secs=>$7))`,
      [sha256(code), params.client.id, req.uid, params.scopes, params.redirectUri, params.challenge, CODE_TTL_SECONDS]);
    await q(`DELETE FROM oauth_codes WHERE expires_at < now() - INTERVAL '1 day'`);
    res.set('Cache-Control', 'no-store').json({ redirect: redirectWith(params.redirectUri, { code, state: params.state }) });
  }));
}

/** Test hook: replace the registered clients. */
function setClients(raw) { clients = loadClients(raw); }
const hasClients = () => clients.size > 0;

module.exports = { publicRouter, registerApi, loadClients, setClients, hasClients, parseScopes };
