'use strict';

/**
 * OAuth 2.1-style authorization server for AI clients (Claude, ChatGPT, …).
 *
 * - Authorization code + PKCE (S256). PKCE is mandatory for public clients.
 * - Clients come from two places:
 *     1. OAUTH_CLIENTS env (operator-registered, confidential, e.g. a GPT Action)
 *     2. Dynamic Client Registration (RFC 7591, POST /oauth/register) — used by
 *        Claude / ChatGPT connectors when the user pastes the MCP URL.
 * - The user picks the permissions on the consent screen.
 * - Access tokens are ordinary scoped API tokens (services/api-tokens.js), so
 *   they reach only the documented tools and only the user's own data.
 *   One active token per user per client; re-authorizing replaces it.
 *
 * Endpoints
 *   GET  /.well-known/oauth-authorization-server          RFC 8414 metadata
 *   GET  /.well-known/oauth-protected-resource[/mcp]       RFC 9728 metadata
 *   POST /oauth/register                                   RFC 7591 registration
 *   POST /oauth/token                                      code / refresh exchange
 *   GET  /api/oauth/client       (session)                 consent-screen lookup
 *   POST /api/oauth/authorize    (session)                 approve/deny → redirect URL
 *   GET  /api/connections        (session)                 connected apps
 *   DELETE /api/connections/:clientId (session)            disconnect an app
 */

const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const C = require('../config');
const { q, transaction, isReady } = require('../db');
const { hashToken } = require('../services/api-tokens');
const { SCOPES } = require('../services/integration-schema');

const ALL_SCOPES = Object.keys(SCOPES);
const CODE_TTL_SECONDS = 300;
const ACCESS_TTL_DAYS = 30;
const REFRESH_TTL_DAYS = 180;
/** Granted when a client requests no scope: read/write, never publish. */
const DEFAULT_SCOPES = ALL_SCOPES.filter(s => !s.endsWith(':publish'));

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (prefix) => prefix + crypto.randomBytes(32).toString('hex');
const MCP_RESOURCE = () => `${C.SITE_URL}/mcp`;
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const DEVICE_TTL_SECONDS = 600;
const DEVICE_INTERVAL = 5;
// Unambiguous characters for codes people type (no 0/O, 1/I/L, 5/S, 8/B).
const USER_CODE_CHARS = 'ACDEFGHJKMNPQRTUVWXYZ2345679';
function userCode() {
  const pick = () => USER_CODE_CHARS[crypto.randomInt(USER_CODE_CHARS.length)];
  return `${Array.from({ length: 4 }, pick).join('')}-${Array.from({ length: 4 }, pick).join('')}`;
}
const normalizeUserCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');

// ── Client registry ──────────────────────────────────────────────────────────

function validRedirectUri(uri) {
  let u;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash || uri.length > 500) return false;
  return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
}

/** Parse OAUTH_CLIENTS (operator-registered confidential clients). */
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
    for (const uri of c.redirect_uris) if (!validRedirectUri(uri)) throw new Error(`OAUTH_CLIENTS: ${uri} must use https`);
    clients.set(c.id, { id: c.id, name: String(c.name || c.id).slice(0, 80), secretHash: sha256(c.secret), redirectUris: c.redirect_uris, dynamic: false });
  }
  return clients;
}
let staticClients = loadClients();

/**
 * Built-in public client for the device sign-in flow (RFC 8628): the local MCP
 * adapter and other tools without a browser redirect. It can only use the
 * device grant (no redirect URIs, no secret).
 */
const BUILTIN_CLIENTS = new Map([
  ['biswa-cli', { id: 'biswa-cli', name: 'Biswa MCP connector', redirectUris: [], secretHash: null, dynamic: false, deviceOnly: true }],
]);

/** Look up a client by id: operator-registered first, then dynamically registered. */
async function getClient(id, query = q) {
  if (typeof id !== 'string' || id.length > 100) return null;
  if (staticClients.has(id)) return staticClients.get(id);
  if (BUILTIN_CLIENTS.has(id)) return BUILTIN_CLIENTS.get(id);
  if (!/^mcp_[a-f0-9]{32}$/.test(id) || !isReady()) return null;
  const { rows } = await query('SELECT id,name,redirect_uris,secret_hash FROM oauth_clients WHERE id=$1', [id]);
  const row = rows[0];
  return row && { id: row.id, name: row.name, redirectUris: row.redirect_uris, secretHash: row.secret_hash, dynamic: true };
}

// ── Authorization ────────────────────────────────────────────────────────────

function parseScopes(scope) {
  const requested = typeof scope === 'string' && scope.trim() ? [...new Set(scope.trim().split(/[\s,]+/))] : DEFAULT_SCOPES;
  if (requested.some(s => !ALL_SCOPES.includes(s))) throw fail('invalid_scope');
  return requested;
}

/** Validate an authorization request; returns the client and normalized params. */
async function validateAuthorizeParams(p) {
  const client = await getClient(String(p.client_id || ''));
  if (!client) throw fail('Unknown application. Remove the connector and add it again.', 400);
  if (client.deviceOnly) throw fail('This application signs in with a device code at /device', 400);
  if (!client.redirectUris.includes(p.redirect_uri)) throw fail('This redirect address is not registered for the application', 400);
  if ((p.response_type || 'code') !== 'code') throw fail('Only response_type=code is supported');
  if (p.code_challenge && (p.code_challenge_method || 'plain') !== 'S256') throw fail('Only S256 PKCE is supported');
  if (p.code_challenge && !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge)) throw fail('Invalid code_challenge');
  if (!client.secretHash && !p.code_challenge) throw fail('PKCE (code_challenge) is required for this application');
  if (p.state !== undefined && (typeof p.state !== 'string' || p.state.length > 500)) throw fail('Invalid state');
  return { client, scopes: parseScopes(p.scope), redirectUri: p.redirect_uri, state: p.state, challenge: p.code_challenge || null };
}

function redirectWith(uri, params) {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  return url.toString();
}

/**
 * Authenticate the client at the token endpoint (timing-safe). Public
 * (dynamically registered, no secret) clients identify by client_id only;
 * PKCE then proves possession.
 */
async function authenticateClient(req) {
  let id = req.body?.client_id;
  let secret = req.body?.client_secret;
  const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization || '');
  if (basic) {
    const decoded = Buffer.from(basic[1], 'base64').toString('utf8');
    const i = decoded.indexOf(':');
    id = decodeURIComponent(decoded.slice(0, i)); secret = decodeURIComponent(decoded.slice(i + 1));
  }
  const client = await getClient(String(id || ''));
  if (!client) return null;
  if (!client.secretHash) return client; // public client
  if (typeof secret !== 'string') return null;
  const ok = crypto.timingSafeEqual(Buffer.from(sha256(secret), 'hex'), Buffer.from(client.secretHash, 'hex'));
  return ok ? client : null;
}

/** Issue an access+refresh pair, replacing the user's previous token for this client. */
async function issueTokens(query, { userId, client, scopes }) {
  const access = randomToken('biswa_');
  const refresh = randomToken('biswar_');
  await query('UPDATE api_tokens SET revoked_at=now() WHERE user_id=$1 AND client_id=$2 AND revoked_at IS NULL', [userId, client.id]);
  await query(
    `INSERT INTO api_tokens (user_id,name,token_hash,scopes,expires_at,client_id,refresh_hash,refresh_expires_at)
     VALUES ($1,$2,$3,$4,now()+make_interval(days=>$5),$6,$7,now()+make_interval(days=>$8))`,
    [userId, `Connected app: ${client.name}`, hashToken(access), scopes, ACCESS_TTL_DAYS, client.id, sha256(refresh), REFRESH_TTL_DAYS]);
  if (client.dynamic) await query('UPDATE oauth_clients SET last_used_at=now() WHERE id=$1', [client.id]);
  return { access_token: access, token_type: 'bearer', expires_in: ACCESS_TTL_DAYS * 86400, refresh_token: refresh, scope: scopes.join(' ') };
}

// ── Public router (outside /api) ─────────────────────────────────────────────

const ipKey = (req) => req.headers['cf-connecting-ip'] || req.ip;
const tokenLimiter = rateLimit({
  windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, validate: false, keyGenerator: ipKey,
  message: { error: 'temporarily_unavailable', error_description: 'Too many token requests' },
});
const registerLimiter = rateLimit({
  windowMs: 60 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, validate: false, keyGenerator: ipKey,
  message: { error: 'temporarily_unavailable', error_description: 'Too many registrations' },
});

const oauthError = (res, error, description, status = 400) =>
  res.status(status).set('Cache-Control', 'no-store').json({ error, error_description: description });

/** Bearer-only endpoints are safe to call cross-origin (no cookies involved). */
function openCors(req, res, next) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}

function authServerMetadata() {
  return {
    issuer: C.SITE_URL,
    authorization_endpoint: `${C.SITE_URL}/oauth/authorize`,
    token_endpoint: `${C.SITE_URL}/oauth/token`,
    registration_endpoint: `${C.SITE_URL}/oauth/register`,
    device_authorization_endpoint: `${C.SITE_URL}/oauth/device_authorization`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token', DEVICE_GRANT],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    scopes_supported: ALL_SCOPES,
    service_documentation: `${C.SITE_URL}/developers`,
  };
}

function protectedResourceMetadata() {
  return {
    resource: MCP_RESOURCE(),
    authorization_servers: [C.SITE_URL],
    scopes_supported: ALL_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'Biswa Artifacts',
    resource_documentation: `${C.SITE_URL}/developers`,
  };
}

function publicRouter() {
  const router = express.Router();
  for (const p of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server/mcp', '/oauth/register', '/oauth/token',
    '/oauth/device_authorization']) {
    router.use(p, openCors);
  }
  router.get(['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp'], (_req, res) => res.json(authServerMetadata()));
  router.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (_req, res) => res.json(protectedResourceMetadata()));

  // RFC 7591 Dynamic Client Registration (public or confidential clients).
  router.post('/oauth/register', registerLimiter, express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      if (!isReady()) return oauthError(res, 'temporarily_unavailable', 'Database not ready', 503);
      const b = req.body || {};
      const uris = b.redirect_uris;
      if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(u => typeof u === 'string' && validRedirectUri(u))) {
        return oauthError(res, 'invalid_redirect_uri', 'redirect_uris must be 1–5 https (or http://localhost) URLs');
      }
      const grants = b.grant_types || ['authorization_code', 'refresh_token'];
      if (!Array.isArray(grants) || grants.some(g => !['authorization_code', 'refresh_token'].includes(g))) {
        return oauthError(res, 'invalid_client_metadata', 'Only authorization_code and refresh_token grants are supported');
      }
      const method = b.token_endpoint_auth_method || 'none';
      if (!['none', 'client_secret_basic', 'client_secret_post'].includes(method)) {
        return oauthError(res, 'invalid_client_metadata', 'Unsupported token_endpoint_auth_method');
      }
      const name = String(b.client_name || new URL(uris[0]).hostname).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || 'AI application';
      const clientId = 'mcp_' + crypto.randomBytes(16).toString('hex');
      const secret = method === 'none' ? null : crypto.randomBytes(32).toString('hex');
      await q('INSERT INTO oauth_clients (id,name,redirect_uris,secret_hash) VALUES ($1,$2,$3,$4)', [clientId, name, uris, secret && sha256(secret)]);
      res.status(201).set('Cache-Control', 'no-store').json({
        client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1000),
        ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
        client_name: name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'], token_endpoint_auth_method: method,
      });
    } catch (error) { next(error); }
  });

  // RFC 8628: start a device sign-in. Returns a short code and a link to approve it.
  router.post('/oauth/device_authorization', registerLimiter, express.urlencoded({ extended: false, limit: '8kb' }), express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      if (!isReady()) return oauthError(res, 'temporarily_unavailable', 'Database not ready', 503);
      const client = await getClient(String(req.body?.client_id || 'biswa-cli'));
      if (!client) return oauthError(res, 'invalid_client', 'Unknown client', 401);
      let scopes;
      try { scopes = parseScopes(req.body?.scope); } catch { return oauthError(res, 'invalid_scope', 'Unknown scope'); }
      const deviceCode = randomToken('biswad_');
      let code;
      for (let i = 0; i < 5 && !code; i++) {
        const candidate = userCode();
        const { rowCount } = await q(
          `INSERT INTO oauth_device_codes (device_hash,user_code,client_id,scopes,expires_at)
           VALUES ($1,$2,$3,$4,now()+make_interval(secs=>$5)) ON CONFLICT (user_code) DO NOTHING`,
          [sha256(deviceCode), candidate, client.id, scopes, DEVICE_TTL_SECONDS]);
        if (rowCount) code = candidate;
      }
      if (!code) return oauthError(res, 'temporarily_unavailable', 'Try again', 503);
      await q(`DELETE FROM oauth_device_codes WHERE expires_at < now() - INTERVAL '1 day'`);
      res.set('Cache-Control', 'no-store').json({
        device_code: deviceCode, user_code: code,
        verification_uri: `${C.SITE_URL}/device`,
        verification_uri_complete: `${C.SITE_URL}/device?code=${encodeURIComponent(code)}`,
        expires_in: DEVICE_TTL_SECONDS, interval: DEVICE_INTERVAL,
      });
    } catch (error) { next(error); }
  });

  router.post('/oauth/token', tokenLimiter, express.urlencoded({ extended: false, limit: '8kb' }), express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      if (!isReady()) return oauthError(res, 'temporarily_unavailable', 'Database not ready', 503);
      const client = await authenticateClient(req);
      if (!client) return oauthError(res, 'invalid_client', 'Client authentication failed', 401);
      const grant = req.body?.grant_type;

      if (grant === 'authorization_code') {
        const { code, redirect_uri: redirectUri, code_verifier: verifier } = req.body;
        if (typeof code !== 'string') return oauthError(res, 'invalid_request', 'code is required');
        const result = await transaction(async query => {
          const { rows } = await query(
            `UPDATE oauth_codes SET used=TRUE WHERE code_hash=$1 AND used=FALSE AND expires_at>now() RETURNING *`, [sha256(code)]);
          const row = rows[0];
          if (!row || row.client_id !== client.id || row.redirect_uri !== redirectUri) return { error: true };
          if (row.code_challenge) {
            if (typeof verifier !== 'string' || b64url(crypto.createHash('sha256').update(verifier).digest()) !== row.code_challenge) return { error: true };
          } else if (!client.secretHash) return { error: true }; // public clients must use PKCE
          const { rows: users } = await query('SELECT id FROM users WHERE id=$1 AND active=TRUE AND banned=FALSE', [row.user_id]);
          if (!users[0]) return { error: true };
          return issueTokens(query, { userId: row.user_id, client, scopes: row.scopes });
        });
        if (result.error) return oauthError(res, 'invalid_grant', 'The authorization code is invalid, expired or already used');
        return res.set('Cache-Control', 'no-store').json(result);
      }

      if (grant === DEVICE_GRANT) {
        const deviceCode = req.body?.device_code;
        if (typeof deviceCode !== 'string' || !/^biswad_[a-f0-9]{64}$/.test(deviceCode)) return oauthError(res, 'invalid_grant', 'Invalid device_code');
        const result = await transaction(async query => {
          const { rows } = await query('SELECT * FROM oauth_device_codes WHERE device_hash=$1 FOR UPDATE', [sha256(deviceCode)]);
          const row = rows[0];
          if (!row || row.client_id !== client.id) return { error: 'invalid_grant', text: 'Unknown device code' };
          if (new Date(row.expires_at) <= new Date()) { await query('DELETE FROM oauth_device_codes WHERE device_hash=$1', [row.device_hash]); return { error: 'expired_token', text: 'The sign-in link expired; start again' }; }
          if (row.status === 'denied') { await query('DELETE FROM oauth_device_codes WHERE device_hash=$1', [row.device_hash]); return { error: 'access_denied', text: 'Sign-in was denied' }; }
          if (row.status !== 'approved') {
            const tooFast = row.last_poll_at && Date.now() - new Date(row.last_poll_at).getTime() < (DEVICE_INTERVAL - 1) * 1000;
            await query('UPDATE oauth_device_codes SET last_poll_at=now() WHERE device_hash=$1', [row.device_hash]);
            return tooFast ? { error: 'slow_down', text: 'Polling too fast' } : { error: 'authorization_pending', text: 'Waiting for the user to approve' };
          }
          const { rows: users } = await query('SELECT id FROM users WHERE id=$1 AND active=TRUE AND banned=FALSE', [row.user_id]);
          await query('DELETE FROM oauth_device_codes WHERE device_hash=$1', [row.device_hash]); // single use
          if (!users[0]) return { error: 'access_denied', text: 'Account unavailable' };
          return issueTokens(query, { userId: row.user_id, client, scopes: row.scopes });
        });
        if (result.error) return oauthError(res, result.error, result.text);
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
          if (!row || row.client_id !== client.id) return { error: true };
          return issueTokens(query, { userId: row.user_id, client, scopes: row.scopes });
        });
        if (result.error) return oauthError(res, 'invalid_grant', 'The refresh token is invalid, expired or revoked');
        return res.set('Cache-Control', 'no-store').json(result);
      }

      return oauthError(res, 'unsupported_grant_type', 'Use authorization_code, refresh_token or device_code');
    } catch (error) { next(error); }
  });

  return router;
}

// ── Session-authenticated endpoints (on the /api router) ────────────────────

function registerApi(router, { requireDB, requireAuth, requireVerified, wrap }) {
  router.get('/oauth/client', requireDB, requireAuth, wrap(async (req, res) => {
    const { client, scopes } = await validateAuthorizeParams(req.query);
    res.set('Cache-Control', 'no-store').json({
      client: { id: client.id, name: client.name, dynamic: client.dynamic, redirectHost: new URL(req.query.redirect_uri).host },
      scopes, allScopes: SCOPES,
    });
  }));

  router.post('/oauth/authorize', requireDB, requireAuth, requireVerified, wrap(async (req, res) => {
    const params = await validateAuthorizeParams(req.body || {});
    if (req.body?.approve !== true) {
      return res.json({ redirect: redirectWith(params.redirectUri, { error: 'access_denied', state: params.state }) });
    }
    // The user may narrow or widen the requested permissions on the consent screen.
    let granted = params.scopes;
    if (req.body.scopes !== undefined) {
      if (!Array.isArray(req.body.scopes) || !req.body.scopes.length || req.body.scopes.some(s => !ALL_SCOPES.includes(s))) {
        throw fail('Choose at least one valid permission');
      }
      granted = [...new Set(req.body.scopes)];
    }
    const code = crypto.randomBytes(32).toString('hex');
    await q(
      `INSERT INTO oauth_codes (code_hash,client_id,user_id,scopes,redirect_uri,code_challenge,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,now()+make_interval(secs=>$7))`,
      [sha256(code), params.client.id, req.uid, granted, params.redirectUri, params.challenge, CODE_TTL_SECONDS]);
    await q(`DELETE FROM oauth_codes WHERE expires_at < now() - INTERVAL '1 day'`);
    res.set('Cache-Control', 'no-store').json({ redirect: redirectWith(params.redirectUri, { code, state: params.state }) });
  }));

  /** Device sign-in page: look up a pending code. */
  router.get('/oauth/device', requireDB, requireAuth, wrap(async (req, res) => {
    const code = normalizeUserCode(req.query.code);
    const { rows } = await q(`SELECT client_id, scopes, status FROM oauth_device_codes WHERE user_code=$1 AND expires_at>now()`, [code]);
    if (!rows[0]) throw fail('This code is invalid or has expired. Start the sign-in again in your app.', 404);
    if (rows[0].status !== 'pending') throw fail('This code has already been used.', 409);
    const client = await getClient(rows[0].client_id);
    res.set('Cache-Control', 'no-store').json({ code, client: { id: client?.id, name: client?.name ?? 'Application' }, scopes: rows[0].scopes, allScopes: SCOPES });
  }));

  /** Approve or deny a device sign-in for the signed-in user. */
  router.post('/oauth/device', requireDB, requireAuth, requireVerified, wrap(async (req, res) => {
    const code = normalizeUserCode(req.body?.code);
    const approve = req.body?.approve === true;
    let scopes = null;
    if (approve && req.body.scopes !== undefined) {
      if (!Array.isArray(req.body.scopes) || !req.body.scopes.length || req.body.scopes.some(s => !ALL_SCOPES.includes(s))) throw fail('Choose at least one valid permission');
      scopes = [...new Set(req.body.scopes)];
    }
    const { rowCount } = await q(
      `UPDATE oauth_device_codes SET status=$2, user_id=$3, scopes=COALESCE($4, scopes)
       WHERE user_code=$1 AND status='pending' AND expires_at>now()`,
      [code, approve ? 'approved' : 'denied', req.uid, scopes]);
    if (!rowCount) throw fail('This code is invalid, expired or already used.', 404);
    res.json({ ok: true, approved: approve });
  }));

  /** Apps connected to the signed-in user's account (never other users'). */
  router.get('/connections', requireDB, requireAuth, wrap(async (req, res) => {
    if (req.apiToken) throw fail('Not available to API tokens', 403);
    const { rows } = await q(
      `SELECT t.client_id, t.name, t.scopes, t.created_at, t.last_used_at, t.expires_at, c.name AS client_name
       FROM api_tokens t LEFT JOIN oauth_clients c ON c.id=t.client_id
       WHERE t.user_id=$1 AND t.client_id IS NOT NULL AND t.revoked_at IS NULL AND t.refresh_expires_at>now()
       ORDER BY t.created_at DESC`, [req.uid]);
    res.set('Cache-Control', 'no-store').json({
      connections: rows.map(r => ({
        clientId: r.client_id, name: r.client_name || staticClients.get(r.client_id)?.name || BUILTIN_CLIENTS.get(r.client_id)?.name || r.name.replace(/^Connected app: /, ''),
        scopes: r.scopes, connectedAt: r.created_at, lastUsedAt: r.last_used_at,
      })),
      mcpUrl: MCP_RESOURCE(),
    });
  }));

  router.delete('/connections/:clientId', requireDB, requireAuth, wrap(async (req, res) => {
    if (req.apiToken) throw fail('Not available to API tokens', 403);
    if (!/^[\w.-]{2,100}$/.test(req.params.clientId)) throw fail('Invalid application id');
    const { rowCount } = await q('UPDATE api_tokens SET revoked_at=now() WHERE user_id=$1 AND client_id=$2 AND revoked_at IS NULL',
      [req.uid, req.params.clientId]);
    res.json({ ok: true, revoked: rowCount });
  }));
}

/** Test hook: replace operator-registered clients. */
function setClients(raw) { staticClients = loadClients(raw); }

module.exports = {
  publicRouter, registerApi, loadClients, setClients, parseScopes, validRedirectUri,
  protectedResourceMetadata, MCP_RESOURCE, DEFAULT_SCOPES,
};
