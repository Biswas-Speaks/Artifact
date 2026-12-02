'use strict';
/**
 * server/routes/proxy.js
 * Owner management of Secret Proxy routes (signed in, artifact owner only):
 *   GET    /artifacts/:id/proxies        list (never the secret value) + usage + plan limits
 *   POST   /artifacts/:id/proxies        create
 *   PATCH  /proxies/:id                  change
 *   DELETE /proxies/:id                  remove
 *   POST   /proxies/:id/test             try a call as the owner and see the answer
 *
 * Serving (on the published site itself, see handleProxy):
 *   ANY    https://<sub>.<BASE>/__proxy/<name>/<path>?<query>
 */
const C = require('../config');
const P = require('../services/secret-proxy');
const { limitError } = require('../services/limits');
const { artifactAccess } = require('../services/artifact-access');

const ROUTE_COLS = `r.id, r.artifact_id, r.name, r.upstream, r.secret_id, s.name AS secret_name, r.inject_type, r.inject_name,
  r.inject_template, r.methods, r.per_minute, r.per_day, r.allowed_origins, r.enabled, r.created_at, r.updated_at`;

const db = require('../db');
const { getEntitlements } = require('../entitlements');
const { decryptKey } = require('../ai/encrypt');

/** Secrets are stored as JSON text {cipher, iv, tag} (see routes/secrets.js). */
const readSecret = stored => decryptKey(typeof stored === 'string' ? JSON.parse(stored) : stored);

// Plan limits per owner, cached for a minute so serving stays cheap.
const planCache = new Map();
async function ownerLimits(userId) {
  const hit = planCache.get(userId);
  if (hit && hit.at > Date.now() - 60_000) return hit.limits;
  const { planId } = await getEntitlements(userId);
  const limits = C.proxyLimits(planId);
  planCache.set(userId, { at: Date.now(), limits });
  return limits;
}

/** Usage counters live in memory and are written every 10 s. */
function count(routeId, field) {
  const key = `${routeId}|${P.today()}`;
  const row = P.pendingUsage.get(key) || { calls: 0, errors: 0, blocked: 0 };
  row[field]++;
  P.pendingUsage.set(key, row);
}
async function flushUsage() {
  if (!P.pendingUsage.size || !db.isReady()) return;
  const entries = [...P.pendingUsage.entries()];
  P.pendingUsage.clear();
  for (const [key, v] of entries) {
    const [routeId, day] = key.split('|');
    await db.q(
      `INSERT INTO secret_proxy_usage (route_id, day, calls, errors, blocked) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (route_id, day) DO UPDATE SET calls=secret_proxy_usage.calls+EXCLUDED.calls,
         errors=secret_proxy_usage.errors+EXCLUDED.errors, blocked=secret_proxy_usage.blocked+EXCLUDED.blocked`,
      [routeId, day, v.calls, v.errors, v.blocked]).catch(err => console.error('[proxy] usage flush:', err.message));
  }
}
setInterval(() => { void flushUsage(); }, 10_000).unref();

/** Calls made today, seeded from the database once per route per day. */
async function callsToday(routeId) {
  const key = `${routeId}|${P.today()}`;
  if (!P.dayCounts.has(key)) {
    const { rows } = await db.q('SELECT calls FROM secret_proxy_usage WHERE route_id=$1 AND day=$2', [routeId, P.today()]);
    if (!P.dayCounts.has(key)) P.dayCounts.set(key, rows[0]?.calls || 0);
  }
  return key;
}

const readBody = (req, limit) => new Promise((resolve, reject) => {
  if (req.method === 'GET' || req.method === 'HEAD') return resolve(null);
  const chunks = []; let size = 0;
  req.on('data', c => {
    size += c.length;
    if (size > limit) { reject(P.fail('Request body too large (max 1 MB)', 413)); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const sendError = (res, status, error, code) =>
  res.status(status).set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).json({ error, code });

/**
 * Serve /__proxy/<name>/<path> on a published artifact site.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {{id:string}} artifact  the live artifact being served
 */
async function handleProxy(req, res, artifact) {
  const m = req.path.match(/^\/__proxy\/([a-z0-9][a-z0-9-]{0,39})(?:\/(.*))?$/);
  if (!m) return sendError(res, 404, 'Unknown proxy. Use /__proxy/<name>/<path>', 'NOT_FOUND');
  const [, name, rest = ''] = m;

  const { rows } = await db.q(
    `SELECT r.*, s.encrypted_value,
            (SELECT COUNT(*) FROM secret_proxy_routes o WHERE o.user_id=r.user_id AND o.created_at <= r.created_at)::int AS rank
     FROM secret_proxy_routes r LEFT JOIN user_secrets s ON s.id=r.secret_id AND s.user_id=r.user_id
     WHERE r.artifact_id=$1 AND r.name=$2`, [artifact.id, name]);
  const route = rows[0];
  if (!route || !route.enabled) return sendError(res, 404, `No proxy named "${name}" on this site`, 'NOT_FOUND');

  // Only this site (and origins the owner listed) may call it from a browser.
  const siteOrigin = `${req.protocol}://${req.get('host')}`;
  const origin = req.headers.origin;
  const extra = origin && route.allowed_origins.includes(origin);
  if (origin && origin !== siteOrigin && !extra) { count(route.id, 'blocked'); return sendError(res, 403, 'This proxy can only be called from its own site', 'ORIGIN'); }
  if (!origin && req.headers['sec-fetch-site'] === 'cross-site') { count(route.id, 'blocked'); return sendError(res, 403, 'This proxy can only be called from its own site', 'ORIGIN'); }
  if (extra) { res.set('Access-Control-Allow-Origin', origin); res.set('Vary', 'Origin'); }
  if (req.method === 'OPTIONS') {
    if (!extra) return res.status(204).end();
    return res.status(204).set({
      'Access-Control-Allow-Methods': route.methods.join(', '),
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
      'Access-Control-Max-Age': '600',
    }).end();
  }

  const limits = await ownerLimits(route.user_id);
  if (route.rank > limits.routes) { count(route.id, 'blocked'); return sendError(res, 403, "This proxy is paused: the owner's plan allows fewer proxies", 'PLAN'); }
  if (!route.encrypted_value) return sendError(res, 503, 'This proxy has no secret set', 'NO_SECRET');

  const ip = String(req.headers['cf-connecting-ip'] || req.ip || '');
  if (!P.hitMinute(route.id, ip, route.per_minute)) {
    count(route.id, 'blocked');
    res.set('Retry-After', '60');
    return sendError(res, 429, 'Too many calls from your network. Wait a minute.', 'RATE_MINUTE');
  }
  const dayKey = await callsToday(route.id);
  const cap = Math.min(route.per_day, limits.callsPerDay);
  if (P.dayCounts.get(dayKey) >= cap) {
    count(route.id, 'blocked');
    return sendError(res, 429, 'This proxy reached its daily limit. Try again tomorrow.', 'RATE_DAY');
  }
  P.dayCounts.set(dayKey, P.dayCounts.get(dayKey) + 1);

  let secret;
  try { secret = readSecret(route.encrypted_value); } catch { return sendError(res, 500, 'Could not read the secret', 'SECRET'); }
  try {
    const body = await readBody(req, P.MAX_REQUEST_BYTES);
    const search = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?') + 1) : '';
    const out = await P.forward(route, secret, { method: req.method, path: rest, search, headers: req.headers, body });
    count(route.id, out.status >= 500 ? 'errors' : 'calls');
    res.status(out.status).set({
      ...out.headers,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'X-Proxy': 'biswa-secret-proxy',
    });
    if (out.redacted) res.set('X-Proxy-Redacted', '1');
    return res.send(out.body);
  } catch (err) {
    count(route.id, 'errors');
    return sendError(res, err.status || 502, err.status ? err.message : 'Proxy error', err.code || 'UPSTREAM');
  }
}

function register(router, deps) {
  const { q, requireDB, requireAuth, requireUUID, wrap } = deps;

  const ownRoute = async (id, uid) => {
    const { rows } = await q(`SELECT ${ROUTE_COLS}, r.user_id FROM secret_proxy_routes r LEFT JOIN user_secrets s ON s.id=r.secret_id WHERE r.id=$1`, [id]);
    if (!rows[0] || rows[0].user_id !== uid) throw P.fail('Proxy not found', 404);
    return rows[0];
  };
  const checkSecret = async (secretId, uid) => {
    if (secretId === null || secretId === undefined) return null;
    if (typeof secretId !== 'string' || !/^[0-9a-f-]{36}$/i.test(secretId)) throw P.fail('Choose one of your secrets');
    const { rows } = await q('SELECT id FROM user_secrets WHERE id=$1 AND user_id=$2', [secretId, uid]);
    if (!rows[0]) throw P.fail('Choose one of your secrets');
    return secretId;
  };
  const siteUrl = sub => sub ? `${C.PROTO}://${sub}.${C.BASE}${C.PPORT && !['80', '443'].includes(String(C.PPORT)) ? ':' + C.PPORT : ''}` : null;

  router.get('/artifacts/:id/proxies', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await artifactAccess(req.params.id, req.uid, 'owner');
    await flushUsage();
    const [{ rows }, { rows: art }, limits, { rows: used }] = await Promise.all([
      q(`SELECT ${ROUTE_COLS},
           COALESCE((SELECT calls FROM secret_proxy_usage u WHERE u.route_id=r.id AND u.day=CURRENT_DATE),0)::int AS calls_today,
           COALESCE((SELECT SUM(calls) FROM secret_proxy_usage u WHERE u.route_id=r.id AND u.day > CURRENT_DATE - 7),0)::int AS calls_7d,
           COALESCE((SELECT SUM(errors) FROM secret_proxy_usage u WHERE u.route_id=r.id AND u.day > CURRENT_DATE - 7),0)::int AS errors_7d,
           COALESCE((SELECT SUM(blocked) FROM secret_proxy_usage u WHERE u.route_id=r.id AND u.day > CURRENT_DATE - 7),0)::int AS blocked_7d
         FROM secret_proxy_routes r LEFT JOIN user_secrets s ON s.id=r.secret_id
         WHERE r.artifact_id=$1 ORDER BY r.created_at`, [req.params.id]),
      q('SELECT subdomain, status FROM artifacts WHERE id=$1', [req.params.id]),
      ownerLimits(req.uid),
      q('SELECT COUNT(*)::int AS n FROM secret_proxy_routes WHERE user_id=$1', [req.uid]),
    ]);
    res.set('Cache-Control', 'no-store').json({
      proxies: rows,
      site: siteUrl(art[0]?.subdomain),
      published: art[0]?.status === 'published',
      limits: { ...limits, used: used[0].n },
    });
  }));

  router.post('/artifacts/:id/proxies', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await artifactAccess(req.params.id, req.uid, 'owner');
    const body = { inject_type: 'header', inject_name: 'Authorization', inject_template: 'Bearer {{secret}}', methods: ['GET'], per_minute: 30, ...req.body };
    for (const k of ['name', 'upstream']) if (!(k in body)) throw P.fail(`${k} is required`);
    const v = P.validateRoute(body);
    const limits = await ownerLimits(req.uid);
    const { rows: used } = await q('SELECT COUNT(*)::int AS n FROM secret_proxy_routes WHERE user_id=$1', [req.uid]);
    if (used[0].n >= limits.routes) throw limitError('proxyRoutes', used[0].n, limits.routes, `Your plan allows ${limits.routes} secret ${limits.routes === 1 ? 'proxy' : 'proxies'}. Upgrade for more.`);
    const perDay = Math.min(v.per_day ?? limits.callsPerDay, limits.callsPerDay);
    const secretId = await checkSecret(body.secret_id, req.uid);
    try {
      const { rows } = await q(
        `INSERT INTO secret_proxy_routes (artifact_id,user_id,secret_id,name,upstream,inject_type,inject_name,inject_template,methods,per_minute,per_day,allowed_origins,enabled)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [req.params.id, req.uid, secretId, v.name, v.upstream, v.inject_type, v.inject_name, v.inject_template ?? '{{secret}}',
          v.methods, v.per_minute, perDay, v.allowed_origins ?? [], v.enabled ?? true]);
      res.json(await ownRoute(rows[0].id, req.uid));
    } catch (err) {
      if (err.code === '23505') throw P.fail(`This site already has a proxy named "${v.name}"`, 409);
      throw err;
    }
  }));

  router.patch('/proxies/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const current = await ownRoute(req.params.id, req.uid);
    const body = { ...req.body };
    // Header/query switch needs the name checked against the new type.
    if ('inject_type' in body && !('inject_name' in body)) body.inject_name = current.inject_name;
    if ('inject_name' in body && !('inject_type' in body)) body.inject_type = current.inject_type;
    const v = P.validateRoute(body);
    if ('per_day' in v) v.per_day = Math.min(v.per_day, (await ownerLimits(req.uid)).callsPerDay);
    if ('secret_id' in body) v.secret_id = await checkSecret(body.secret_id, req.uid);
    const keys = Object.keys(v);
    if (!keys.length) return res.json(current);
    try {
      await q(`UPDATE secret_proxy_routes SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')}, updated_at=NOW() WHERE id=$1`,
        [req.params.id, ...keys.map(k => v[k])]);
    } catch (err) {
      if (err.code === '23505') throw P.fail(`This site already has a proxy named "${v.name}"`, 409);
      throw err;
    }
    res.json(await ownRoute(req.params.id, req.uid));
  }));

  router.delete('/proxies/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await ownRoute(req.params.id, req.uid);
    await q('DELETE FROM secret_proxy_routes WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    res.json({ ok: true });
  }));

  router.post('/proxies/:id/test', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await ownRoute(req.params.id, req.uid);
    const { rows } = await q(
      `SELECT r.*, s.encrypted_value FROM secret_proxy_routes r LEFT JOIN user_secrets s ON s.id=r.secret_id AND s.user_id=r.user_id WHERE r.id=$1`,
      [req.params.id]);
    const route = rows[0];
    if (!route.encrypted_value) throw P.fail('Choose a secret for this proxy first', 409);
    const method = String(req.body?.method || route.methods[0]).toUpperCase();
    const raw = String(req.body?.path || '');
    const [pathPart, query = ''] = raw.replace(/^\/+/, '').split(/\?(.*)/s);
    const body = typeof req.body?.body === 'string' && req.body.body ? Buffer.from(req.body.body) : null;
    const dayKey = await callsToday(route.id);
    if (P.dayCounts.get(dayKey) >= Math.min(route.per_day, (await ownerLimits(req.uid)).callsPerDay)) {
      throw P.fail('This proxy reached its daily limit', 429);
    }
    P.dayCounts.set(dayKey, P.dayCounts.get(dayKey) + 1);
    try {
      const out = await P.forward(route, readSecret(route.encrypted_value), {
        method, path: pathPart, search: query,
        headers: { 'content-type': body ? (req.body?.contentType || 'application/json') : undefined, accept: '*/*' }, body,
      });
      count(route.id, out.status >= 500 ? 'errors' : 'calls');
      const text = out.body.subarray(0, 4096).toString('utf8');
      res.json({ ok: true, status: out.status, ms: out.ms, headers: out.headers, body: text, truncated: out.body.length > 4096, redacted: out.redacted });
    } catch (err) {
      count(route.id, 'errors');
      res.json({ ok: false, error: err.status ? err.message : 'Proxy error', code: err.code || 'UPSTREAM' });
    }
  }));
}

module.exports = register;
module.exports.handleProxy = handleProxy;
module.exports.flushUsage = flushUsage;
