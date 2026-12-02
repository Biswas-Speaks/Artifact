'use strict';
/**
 * server/services/secret-proxy.js
 * Lets a published HTML/CSS/JS project call a third-party API with one of the
 * owner's encrypted secrets, without the secret ever reaching the browser:
 *
 *   fetch('/__proxy/weather/forecast?city=Pune')         (on the site itself)
 *     → https://api.example.com/v1/forecast?city=Pune     (secret added here)
 *
 * Safety rules (every one is unit-tested):
 *  - Upstream must be https on port 443, a public host, no credentials, and
 *    never this platform's own domain.
 *  - DNS is resolved by us and every address must be public (no loopback,
 *    private, link-local, CGNAT, metadata, multicast…). The checked address is
 *    the one connected to (custom lookup), so DNS rebinding can't switch it.
 *  - The request path stays inside the configured base path ("..", encoded
 *    dots/slashes and backslashes are refused).
 *  - Only safe request headers are forwarded (no cookies, no auth, no
 *    forwarding headers); the visitor can't override the injected secret.
 *  - Redirects are not followed. Bodies are capped (1 MB up, 5 MB down) and
 *    the call times out after 15 s.
 *  - If the upstream echoes the secret back, it is redacted from the response.
 *  - Responses can't set cookies on the site and are sandboxed if rendered.
 */
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const C = require('../config');

const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const HEADER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
const QUERY_NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const FORBIDDEN_INJECT_HEADERS = new Set(['host', 'content-length', 'transfer-encoding', 'connection', 'cookie', 'te', 'upgrade',
  'proxy-authorization', 'keep-alive', 'trailer', 'expect', 'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip']);
const FORWARD_REQUEST_HEADERS = ['content-type', 'accept', 'accept-language', 'if-none-match', 'if-modified-since'];
const PASS_RESPONSE_HEADERS = ['content-type', 'etag', 'last-modified', 'content-language', 'retry-after',
  'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'];

const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, code });

// ── Address checks ──────────────────────────────────────────────────────────

const blocked = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(addr, prefix, 'ipv4');
for (const [addr, prefix] of [
  // (::ffff:0:0/96 is not listed: Node's BlockList would then match every IPv4
  //  address. IPv4-mapped addresses are unwrapped and checked as IPv4 instead.)
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
]) blocked.addSubnet(addr, prefix, 'ipv6');

/** True only for globally routable unicast addresses. */
function isPublicIp(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  if (family === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
  }
  return !blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/** dns.lookup replacement that refuses any non-public answer. */
function safeLookup(hostname, options, callback) {
  if (typeof options === 'function') { callback = options; options = {}; }
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = Array.isArray(addresses) ? addresses : [addresses];
    if (!list.length) return callback(fail('Upstream host has no address', 502, 'DNS'));
    const bad = list.find(a => !isPublicIp(a.address));
    if (bad) return callback(fail('Upstream resolves to a private or reserved address', 403, 'PRIVATE_ADDRESS'));
    const pick = list[0];
    if (options && options.all) return callback(null, list);
    return callback(null, pick.address, pick.family);
  });
}

// ── Route validation ────────────────────────────────────────────────────────

/** Validate the upstream base URL an owner configures. */
function validateUpstream(raw, { allowHttp = false } = {}) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { throw fail('Upstream must be a full URL, like https://api.example.com/v1'); }
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) throw fail('Upstream must start with https://');
  if (url.username || url.password) throw fail('Put credentials in a secret, not in the URL');
  if (url.port && url.port !== '443' && !allowHttp) throw fail('Upstream must use the standard https port (443)');
  if (url.search || url.hash) throw fail('Leave the query string out of the upstream; add it when calling the proxy');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const base = String(C.BASE || '').toLowerCase();
  if (!allowHttp) {
    if (host === 'localhost' || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.') && !net.isIP(host)) {
      throw fail('Upstream must be a public internet host');
    }
    if (net.isIP(host) && !isPublicIp(host)) throw fail('Upstream must be a public internet host');
    if (base && (host === base || host.endsWith('.' + base))) throw fail(`Upstream can't be ${base} itself`);
  }
  if (url.href.length > 300) throw fail('Upstream URL is too long (max 300 characters)');
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.href.replace(/\/$/, '');
}

/** Validate and normalise a whole route definition from an owner. */
function validateRoute(body = {}, opts = {}) {
  const out = {};
  if ('name' in body) {
    out.name = String(body.name || '').trim().toLowerCase();
    if (!NAME_RE.test(out.name)) throw fail('Name: 1–40 lowercase letters, numbers or hyphens, starting with a letter or number');
  }
  if ('upstream' in body) out.upstream = validateUpstream(body.upstream, opts);
  if ('inject_type' in body) {
    if (!['header', 'query'].includes(body.inject_type)) throw fail('Choose whether the secret goes in a header or the query string');
    out.inject_type = body.inject_type;
  }
  if ('inject_name' in body) {
    out.inject_name = String(body.inject_name || '').trim();
    const type = out.inject_type || body.inject_type;
    if (type === 'query' ? !QUERY_NAME_RE.test(out.inject_name) : !HEADER_NAME_RE.test(out.inject_name)) {
      throw fail(type === 'query' ? 'Query parameter name: letters, numbers, _ . -' : 'Header name: letters, numbers and hyphens');
    }
    if (type !== 'query' && FORBIDDEN_INJECT_HEADERS.has(out.inject_name.toLowerCase())) throw fail(`The ${out.inject_name} header can't be used for a secret`);
  }
  if ('inject_template' in body) {
    out.inject_template = String(body.inject_template ?? '{{secret}}');
    if (!out.inject_template.includes('{{secret}}')) throw fail('The value template must contain {{secret}}');
    if (out.inject_template.length > 200 || /[\r\n\0]/.test(out.inject_template)) throw fail('Value template must be one line, up to 200 characters');
  }
  if ('methods' in body) {
    const m = Array.isArray(body.methods) ? [...new Set(body.methods.map(x => String(x).toUpperCase()))] : [];
    if (!m.length || m.some(x => !METHODS.includes(x))) throw fail(`Methods must be some of ${METHODS.join(', ')}`);
    out.methods = m;
  }
  if ('per_minute' in body) {
    out.per_minute = Number(body.per_minute);
    if (!Number.isInteger(out.per_minute) || out.per_minute < 1 || out.per_minute > 600) throw fail('Per-visitor limit must be 1–600 calls a minute');
  }
  if ('per_day' in body) {
    out.per_day = Number(body.per_day);
    if (!Number.isInteger(out.per_day) || out.per_day < 1) throw fail('Daily limit must be a positive whole number');
  }
  if ('allowed_origins' in body) {
    const list = Array.isArray(body.allowed_origins) ? body.allowed_origins : [];
    if (list.length > 10) throw fail('At most 10 extra origins');
    out.allowed_origins = list.map(o => {
      let u; try { u = new URL(String(o)); } catch { throw fail(`Not a valid origin: ${String(o).slice(0, 60)}`); }
      if (u.protocol !== 'https:' && !(opts.allowHttp && u.protocol === 'http:')) throw fail('Extra origins must use https');
      return u.origin;
    });
  }
  if ('enabled' in body) out.enabled = !!body.enabled;
  return out;
}

// ── Building the upstream request ───────────────────────────────────────────

/**
 * Resolve the visitor's path + query against the route's base.
 * Refuses anything that could climb out of the base path.
 */
function buildTarget(route, restPath, search) {
  const rest = String(restPath || '');
  if (rest.length > 1000) throw fail('Path too long', 414);
  if (/\\|%2e|%2f|%5c|%00/i.test(rest)) throw fail('Path contains characters the proxy does not allow');
  let decoded;
  try { decoded = decodeURIComponent(rest); } catch { throw fail('Badly encoded path'); }
  if (decoded.split('/').some(seg => seg === '..' || seg === '.')) throw fail('Path cannot contain . or .. segments');
  const base = new URL(route.upstream);
  const basePath = base.pathname.replace(/\/+$/, '');
  const target = new URL(base.origin);
  target.pathname = basePath + (rest ? '/' + rest.replace(/^\/+/, '') : '');
  if (target.origin !== base.origin || !(target.pathname === basePath || target.pathname.startsWith(basePath + '/') || basePath === '')) {
    throw fail('Path escapes the upstream base');
  }
  const params = new URLSearchParams(search || '');
  if (route.inject_type === 'query') params.delete(route.inject_name); // visitors can't set or override it
  const qs = params.toString();
  target.search = qs ? '?' + qs : '';
  return target;
}

/** Replace every occurrence of the secret (and its URL-encoded form) in text. */
function redact(buf, secret) {
  if (!secret || secret.length < 4) return { body: buf, redacted: false };
  let text = buf.toString('utf8');
  let redacted = false;
  for (const form of new Set([secret, encodeURIComponent(secret), Buffer.from(secret).toString('base64')])) {
    if (form && text.includes(form)) { text = text.split(form).join('[redacted]'); redacted = true; }
  }
  return { body: redacted ? Buffer.from(text, 'utf8') : buf, redacted };
}

/**
 * Perform one proxied call.
 * @param {object} route  stored route row
 * @param {string} secret decrypted secret value
 * @param {{method:string, path:string, search:string, headers:object, body?:Buffer}} incoming
 * @param {{allowPrivate?:boolean, allowHttp?:boolean}} [testOpts] only unit tests pass these
 */
function forward(route, secret, incoming, testOpts = {}) {
  return new Promise((resolve, reject) => {
    const method = String(incoming.method || 'GET').toUpperCase();
    if (!route.methods.includes(method)) return reject(fail(`${method} is not allowed on this proxy`, 405));
    let target;
    try { target = buildTarget(route, incoming.path, incoming.search); } catch (e) { return reject(e); }
    if (target.protocol !== 'https:' && !(testOpts.allowHttp && target.protocol === 'http:')) return reject(fail('Upstream must be https', 400));
    if (route.inject_type === 'query') target.searchParams.set(route.inject_name, secret);

    const body = incoming.body && incoming.body.length ? incoming.body : null;
    if (body && body.length > MAX_REQUEST_BYTES) return reject(fail('Request body too large (max 1 MB)', 413));
    const headers = { 'user-agent': 'BiswaArtifacts-SecretProxy/1.0', 'accept-encoding': 'identity' };
    for (const h of FORWARD_REQUEST_HEADERS) {
      const v = incoming.headers?.[h];
      if (typeof v === 'string' && v.length <= 512 && !/[\r\n]/.test(v)) headers[h] = v;
    }
    if (body) headers['content-length'] = String(body.length);
    if (route.inject_type === 'header') headers[route.inject_name.toLowerCase()] = (route.inject_template || '{{secret}}').split('{{secret}}').join(secret);

    const lib = target.protocol === 'https:' ? https : http;
    const started = Date.now();
    const req = lib.request({
      method, host: target.hostname, port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: target.pathname + target.search, headers, servername: net.isIP(target.hostname) ? undefined : target.hostname,
      lookup: testOpts.allowPrivate ? undefined : safeLookup, timeout: TIMEOUT_MS, agent: false,
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return reject(fail('The upstream answered with a redirect; point the proxy at the final URL instead', 502, 'REDIRECT'));
      }
      const chunks = [];
      let size = 0;
      res.on('data', c => {
        size += c.length;
        if (size > MAX_RESPONSE_BYTES) { req.destroy(fail('Upstream response too large (max 5 MB)', 502, 'TOO_LARGE')); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const out = {};
        for (const h of PASS_RESPONSE_HEADERS) if (res.headers[h]) out[h] = String(res.headers[h]);
        const { body: safeBody, redacted } = redact(Buffer.concat(chunks), secret);
        resolve({ status: res.statusCode, headers: out, body: safeBody, redacted, ms: Date.now() - started });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(fail('Upstream took too long (15 s)', 504, 'TIMEOUT')));
    req.on('error', err => reject(err.status ? err : fail(`Could not reach the upstream (${err.code || 'error'})`, 502, 'UPSTREAM')));
    if (body) req.write(body);
    req.end();
  });
}

// ── Rate limits and usage (in memory, flushed to the DB) ────────────────────

const minuteHits = new Map();   // `${routeId}|${ip}` → [timestamps]
const dayCounts = new Map();    // `${routeId}|${day}` → count (seeded from DB once per day)
const pendingUsage = new Map(); // `${routeId}|${day}` → { calls, errors }

const today = () => new Date().toISOString().slice(0, 10);

function hitMinute(routeId, ip, perMinute, now = Date.now()) {
  const key = `${routeId}|${ip}`;
  const list = (minuteHits.get(key) || []).filter(t => now - t < 60_000);
  if (list.length >= perMinute) { minuteHits.set(key, list); return false; }
  list.push(now);
  minuteHits.set(key, list);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of minuteHits) if (!list.some(t => now - t < 60_000)) minuteHits.delete(k);
}, 60_000).unref();

module.exports = {
  isPublicIp, safeLookup, validateUpstream, validateRoute, buildTarget, redact, forward, hitMinute,
  today, dayCounts, pendingUsage, METHODS, MAX_REQUEST_BYTES, fail,
};
