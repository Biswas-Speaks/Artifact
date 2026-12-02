'use strict';
/** Secret Proxy safety rules: SSRF, path escape, header filtering, redaction, limits. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET ||= 'proxy-tests-only-not-a-real-secret';
process.env.BASE_DOMAIN = 'biswa.io';
const P = require('../server/services/secret-proxy');

const SECRET = 'sk_live_TOPSECRET_123456';
let server, base, last;
before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      last = { method: req.method, url: req.url, headers: req.headers, body };
      if (req.url.startsWith('/v1/echo')) { res.setHeader('set-cookie', 'evil=1'); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ seen: req.headers.authorization, q: req.url })); }
      if (req.url.startsWith('/v1/redirect')) { res.statusCode = 302; res.setHeader('location', 'http://169.254.169.254/'); return res.end(); }
      if (req.url.startsWith('/v1/big')) { res.write(Buffer.alloc(6 * 1024 * 1024, 97)); return res.end(); }
      res.setHeader('content-type', 'text/plain'); res.end('ok');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/v1`;
});
after(() => server.close());

const route = (o = {}) => ({ upstream: base, inject_type: 'header', inject_name: 'Authorization', inject_template: 'Bearer {{secret}}', methods: ['GET', 'POST'], ...o });
const local = { allowPrivate: true, allowHttp: true };

test('public vs private addresses', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '::ffff:8.8.8.8', '::ffff:808:808', '2606:4700:4700::1111', '2001:4860:4860::8888']) assert.equal(P.isPublicIp(ip), true, ip);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '::ffff:a00:1', '::ffff:a9fe:a9fe', '::ffff:c0a8:101', 'not-an-ip'])
    assert.equal(P.isPublicIp(ip), false, ip);
});

test('DNS answers pointing inside are refused (rebinding-safe lookup)', async () => {
  const err = await new Promise(r => P.safeLookup('localhost', {}, e => r(e)));
  assert.equal(err?.code, 'PRIVATE_ADDRESS');
});

test('upstream validation', () => {
  assert.equal(P.validateUpstream('https://api.example.com/v1/'), 'https://api.example.com/v1');
  for (const bad of ['http://api.example.com', 'https://user:pw@api.example.com', 'https://api.example.com:8443/', 'https://localhost/',
    'https://metadata.internal/', 'https://10.0.0.5/', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://intranet/',
    'https://biswa.io/api', 'https://shop.biswa.io/', 'https://api.example.com/v1?key=x', 'ftp://x.com', 'javascript:alert(1)', ''])
    assert.throws(() => P.validateUpstream(bad), undefined, bad);
});

test('route validation', () => {
  const ok = P.validateRoute({ name: 'Weather', upstream: 'https://api.example.com', inject_type: 'query', inject_name: 'appid', methods: ['get'], per_minute: 10, per_day: 50 });
  assert.equal(ok.name, 'weather'); assert.deepEqual(ok.methods, ['GET']);
  assert.throws(() => P.validateRoute({ name: '../x' }));
  assert.throws(() => P.validateRoute({ inject_type: 'header', inject_name: 'Host' }), /can't be used/);
  assert.throws(() => P.validateRoute({ inject_type: 'header', inject_name: 'Cookie' }));
  assert.throws(() => P.validateRoute({ inject_type: 'header', inject_name: 'X-Key: a\r\nEvil' }));
  assert.throws(() => P.validateRoute({ inject_template: 'Bearer token' }), /\{\{secret\}\}/);
  assert.throws(() => P.validateRoute({ inject_template: 'Bearer {{secret}}\r\nX-Evil: 1' }));
  assert.throws(() => P.validateRoute({ methods: ['CONNECT'] }));
  assert.throws(() => P.validateRoute({ per_minute: 0 }));
  assert.throws(() => P.validateRoute({ allowed_origins: ['http://evil.com'] }));
  assert.deepEqual(P.validateRoute({ allowed_origins: ['https://my.site/path'] }).allowed_origins, ['https://my.site']);
});

test('paths cannot climb out of the base; visitors cannot override the query secret', () => {
  const r = { upstream: 'https://api.example.com/v1', inject_type: 'query', inject_name: 'key' };
  assert.equal(P.buildTarget(r, 'forecast/daily', 'city=Pune&key=stolen').href, 'https://api.example.com/v1/forecast/daily?city=Pune');
  for (const bad of ['../admin', 'a/../../x', '%2e%2e/admin', 'a%2fb', 'a\\b', '..', './x', 'x%00'])
    assert.throws(() => P.buildTarget(r, bad, ''), undefined, bad);
  assert.equal(P.buildTarget({ ...r, upstream: 'https://api.example.com' }, '', '').href, 'https://api.example.com/');
});

test('forward: secret added server-side, only safe headers, no cookies back, echo redacted', async () => {
  const out = await P.forward(route(), SECRET, {
    method: 'GET', path: 'echo', search: 'x=1',
    headers: { cookie: 'sid=victim', authorization: 'Bearer visitor', 'x-forwarded-for': '1.2.3.4', accept: 'application/json', host: 'evil' },
  }, local);
  assert.equal(last.headers.authorization, `Bearer ${SECRET}`, 'upstream got the secret');
  assert.equal(last.headers.cookie, undefined, 'visitor cookies never forwarded');
  assert.equal(last.headers['x-forwarded-for'], undefined);
  assert.equal(last.headers.accept, 'application/json');
  assert.equal(out.headers['set-cookie'], undefined, 'upstream cannot set cookies on the site');
  assert.equal(out.redacted, true);
  assert.ok(!out.body.toString().includes(SECRET), 'echoed secret removed');
  assert.match(out.body.toString(), /\[redacted\]/);
});

test('forward: query injection, POST body, method allow-list, redirects and size cap', async () => {
  await P.forward(route({ inject_type: 'query', inject_name: 'key' }), SECRET, { method: 'GET', path: 'echo', search: 'key=mine&a=b', headers: {} }, local);
  assert.match(last.url, /a=b/); assert.match(last.url, new RegExp(`key=${SECRET}`)); assert.ok(!last.url.includes('mine'));
  await P.forward(route(), SECRET, { method: 'POST', path: 'x', search: '', headers: { 'content-type': 'application/json' }, body: Buffer.from('{"a":1}') }, local);
  assert.equal(last.body, '{"a":1}');
  await assert.rejects(P.forward(route(), SECRET, { method: 'DELETE', path: 'x', headers: {} }, local), /not allowed/);
  await assert.rejects(P.forward(route(), SECRET, { method: 'GET', path: 'redirect', headers: {} }, local), /redirect/);
  await assert.rejects(P.forward(route(), SECRET, { method: 'GET', path: 'big', headers: {} }, local), /too large/);
  await assert.rejects(P.forward(route(), SECRET, { method: 'POST', path: 'x', headers: {}, body: Buffer.alloc(P.MAX_REQUEST_BYTES + 1) }, local), /too large/);
});

test('forward without test options refuses a private upstream at connect time', async () => {
  await assert.rejects(P.forward(route({ upstream: 'https://localhost/v1' }), SECRET, { method: 'GET', path: '', headers: {} }), /private|reserved|reach/);
});

test('per-visitor minute limit', () => {
  const now = Date.now();
  for (let i = 0; i < 3; i++) assert.equal(P.hitMinute('r1', '1.1.1.1', 3, now + i), true);
  assert.equal(P.hitMinute('r1', '1.1.1.1', 3, now + 10), false);
  assert.equal(P.hitMinute('r1', '2.2.2.2', 3, now + 10), true, 'other visitors unaffected');
  assert.equal(P.hitMinute('r1', '1.1.1.1', 3, now + 61_000), true, 'window slides');
});
