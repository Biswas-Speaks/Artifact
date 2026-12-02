'use strict';
/**
 * End-to-end API verification against a RUNNING server and a DISPOSABLE
 * PostgreSQL database. Not part of `npm test` (no live services there).
 *
 *   E2E_BASE_URL=http://localhost:3901 \
 *   E2E_DATABASE_URL=postgresql://…/biswa_verify?sslmode=disable \
 *   npm run test:e2e
 *
 * The server must use BASE_DOMAIN=localhost and APPROVAL_MODE=auto, and for
 * the OAuth scenario OAUTH_CLIENTS must register client "e2e" with secret
 * E2E_OAUTH_SECRET and redirect URI http://localhost/callback. The
 * database is used only to simulate clicking email links and to grant plans.
 * For safety the database name must contain "test" or "verify".
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { Client } = require('pg');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3901';
const DB_URL = process.env.E2E_DATABASE_URL;
if (!DB_URL || !/test|verify/i.test(new URL(DB_URL).pathname)) {
  throw new Error('Set E2E_DATABASE_URL to a disposable database whose name contains "test" or "verify".');
}
const db = new Client({ connectionString: DB_URL });
const run = crypto.randomBytes(3).toString('hex');
const PASSWORD = 'Correct-Horse-1';

/** Minimal cookie-jar client. */
function client() {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const res = await fetch(BASE + path, {
      method, redirect: 'manual',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [pair] = c.split(';');
      const [name, value] = pair.split('=');
      const jar = Object.fromEntries(cookie.split('; ').filter(Boolean).map(p => p.split('=')));
      if (value) jar[name] = value; else delete jar[name];
      cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers };
  }
  return {
    get: (p, h) => call('GET', p, undefined, h), post: (p, b, h) => call('POST', p, b ?? {}, h),
    put: (p, b, h) => call('PUT', p, b, h), patch: (p, b, h) => call('PATCH', p, b, h), del: (p, h) => call('DELETE', p, undefined, h),
    get cookie() { return cookie; }, set cookie(v) { cookie = v; },
  };
}

/** GET a subdomain page (Host header routing). */
function site(host, path = '/', cookie = '') {
  const url = new URL(BASE);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: url.hostname, port: url.port, path, headers: { host: `${host}:${url.port}`, cookie } }, res => {
      let data = ''; res.on('data', d => { data += d; }); res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    req.on('error', reject); req.end();
  });
}

async function signup(name) {
  const c = client();
  const res = await c.post('/api/auth/signup', { username: `${name}${run}`, email: `${name}${run}@e2e.test`, password: PASSWORD });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await db.query('UPDATE users SET email_verified=TRUE WHERE id=$1', [res.body.user.id]);
  c.id = res.body.user.id; c.username = res.body.user.username;
  return c;
}
async function grantPlan(uid, planId) {
  await db.query("UPDATE subscriptions SET status='expired' WHERE user_id=$1 AND status='active'", [uid]);
  await db.query("INSERT INTO subscriptions (user_id,plan_id,status,current_period_end) VALUES ($1,$2,'active',now()+interval '30 days')", [uid, planId]);
}

let alice, bob, carol;
before(async () => {
  await db.connect();
  [alice, bob, carol] = await Promise.all([signup('alice'), signup('bob'), signup('carol')]);
});
after(async () => { await db.end(); });

test('health, config and session', async () => {
  const health = await client().get('/healthz');
  assert.deepEqual(health.body, { ok: true, db: 'ready' });
  const me = await alice.get('/api/me');
  assert.equal(me.body.user.username, alice.username);
  const anon = await client().get('/api/artifacts');
  assert.equal(anon.status, 401);
});

test('free plan: artifact quota, size rule and password sharing are enforced', async () => {
  const usage = (await alice.get('/api/usage')).body;
  const max = usage.artifacts.max;
  const ids = [];
  for (let i = 0; i < max; i++) {
    const r = await alice.post('/api/artifacts', { name: `Site ${i}`, type: 'web' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    ids.push(r.body.id);
  }
  const over = await alice.post('/api/artifacts', { name: 'Too many', type: 'web' });
  assert.equal(over.status, 402, 'limits answer 402 "limit reached"');
  assert.match(over.body.error, /limit/i);
  assert.equal(over.body.code, 'LIMIT_REACHED');
  assert.equal(over.body.limit.key, 'artifacts');
  assert.equal(over.body.limit.max, max);

  const id = ids[0];
  const big = 'x'.repeat((usage.limits.artifactKB + 1) * 1024);
  const tooBig = await alice.put(`/api/artifacts/${id}`, { name: 'Site', pages: [{ n: 'index.html', h: big }], css: '', js: '' });
  assert.equal(tooBig.status, 413);

  const save = await alice.put(`/api/artifacts/${id}`, { name: 'Site', pages: [{ n: 'index.html', h: `<h1>Hello ${run}</h1>` }], css: 'h1{color:red}', js: '' });
  assert.equal(save.status, 200);

  const locked = await alice.post(`/api/artifacts/${id}/publish`, { subdomain: `alice-${run}`, protect: true, password: 'secret12' });
  assert.equal(locked.status, 402, 'password sharing is a paid feature');

  const pub = await alice.post(`/api/artifacts/${id}/publish`, { subdomain: `alice-${run}` });
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  const page = await site(`alice-${run}.localhost`);
  assert.equal(page.status, 200);
  assert.match(page.body, new RegExp(`Hello ${run}`));
  const css = await site(`alice-${run}.localhost`, '/style.css');
  assert.equal(css.body, 'h1{color:red}');
  alice.artifactId = id;
});

test('drafts stay private until "publish update"', async () => {
  const id = alice.artifactId;
  await alice.put(`/api/artifacts/${id}`, { name: 'Site', pages: [{ n: 'index.html', h: '<h1>Draft only</h1>' }], css: '', js: '' });
  assert.doesNotMatch((await site(`alice-${run}.localhost`)).body, /Draft only/);
  await alice.post(`/api/artifacts/${id}/publish`, { subdomain: `alice-${run}` });
  assert.match((await site(`alice-${run}.localhost`)).body, /Draft only/);
  const versions = await alice.get(`/api/artifacts/${id}/versions`);
  assert.ok(versions.body.versions.length >= 1);
  const restore = await alice.post(`/api/artifacts/${id}/versions/${versions.body.versions[0].id}/restore`);
  assert.equal(restore.status, 200);
});

test('paid plan unlocks password sharing; the gate protects the site', async () => {
  await grantPlan(alice.id, 'creator');
  const usage = (await alice.get('/api/usage')).body;
  assert.equal(usage.plan.id, 'creator');
  assert.equal(usage.passwordSharing, true);
  const r = await alice.post(`/api/artifacts/${alice.artifactId}/publish`, { subdomain: `alice-${run}`, protect: true, password: 'secret12' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const gated = await site(`alice-${run}.localhost`);
  assert.equal(gated.status, 401);
  assert.match(gated.body, /password protected/i);
  await alice.post(`/api/artifacts/${alice.artifactId}/publish`, { subdomain: `alice-${run}`, protect: false });
});

test('cross-site cookie writes from an artifact subdomain are blocked', async () => {
  const evil = await alice.post('/api/artifacts', { name: 'csrf', type: 'web' }, { origin: `http://alice-${run}.localhost:3901` });
  assert.equal(evil.status, 403);
  const same = await alice.get('/api/artifacts', { origin: `http://alice-${run}.localhost:3901` });
  assert.equal(same.status, 200, 'reads are not affected');
});

test('collaborators: viewers cannot write or see emails; plan rule caps invites', async () => {
  const id = alice.artifactId;
  assert.equal((await alice.post(`/api/artifacts/${id}/collaborators`, { identifier: bob.username, role: 'viewer' })).status, 201);
  assert.equal((await bob.get(`/api/artifacts/${id}`)).status, 200);
  const write = await bob.put(`/api/artifacts/${id}`, { name: 'x', pages: [{ n: 'index.html', h: 'x' }], css: '', js: '' });
  assert.equal(write.status, 403);
  const list = await bob.get(`/api/artifacts/${id}/collaborators`);
  assert.ok(list.body.collaborators.every(c => c.email === null));
  assert.equal((await carol.get(`/api/artifacts/${id}`)).status, 404, 'non-members cannot see it');
  const comment = await bob.post(`/api/artifacts/${id}/comments`, { body: 'Looks good' });
  assert.equal(comment.status, 201);
  // Free plan (bob) collaborator rule: bob owns a new artifact and invites until capped.
  const own = await bob.post('/api/artifacts', { name: 'Bob site', type: 'web' });
  const limit = (await bob.get('/api/usage')).body.limits.collaborators;
  const extra = [];
  for (let i = 0; i <= limit; i++) extra.push(await signup(`guest${i}x`));
  let last;
  for (const guest of extra) last = await bob.post(`/api/artifacts/${own.body.id}/collaborators`, { identifier: guest.username });
  assert.equal(last.status, 402);
});

test('notes: private by default, Markdown public snapshot, shared namespace', async () => {
  const ws = await alice.post('/api/notes/workspace');
  assert.equal(ws.status, 201);
  const slug = ws.body.workspace.slug;
  const check = await alice.get(`/api/subdomain-check?name=${slug}`);
  assert.equal(check.body.available, false, 'workspace names block artifact subdomains');

  const nb = (await alice.post('/api/notes/notebooks', { title: 'Plan', slug: `plan-${run}` })).body.notebook;
  const saved = await alice.put(`/api/notes/notebooks/${nb.id}`, { title: 'Plan', slug: nb.slug, body: '# Hello\n\n<script>x</script> **bold**', revision: nb.revision });
  assert.equal(saved.status, 200);
  const stale = await alice.put(`/api/notes/notebooks/${nb.id}`, { title: 'Plan', slug: nb.slug, body: 'old', revision: nb.revision });
  assert.equal(stale.status, 409, 'revision conflicts are detected');

  const privatePage = await site(`${slug}.localhost`, `/${nb.slug}`);
  assert.equal(privatePage.status, 302, 'private notebooks redirect to the app');
  const pub = await alice.post(`/api/notes/notebooks/${nb.id}/publish`, { revision: saved.body.notebook.revision });
  assert.equal(pub.status, 200);
  const page = await site(`${slug}.localhost`, `/${nb.slug}`);
  assert.equal(page.status, 200);
  assert.match(page.body, /<h1>Hello<\/h1>/);
  assert.match(page.body, /<strong>bold<\/strong>/);
  assert.doesNotMatch(page.body, /<script>x/);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.equal((await bob.get(`/api/notes/notebooks/${nb.id}`)).status, 404, 'other users cannot read it');
});

test('API tokens: scoped access, no reach into secrets, revocation works', async () => {
  const created = await alice.post('/api/tokens', { name: 'ci', scopes: ['artifacts:read'], expiresInDays: 1 });
  assert.equal(created.status, 201);
  const auth = { authorization: `Bearer ${created.body.token}` };
  const anon = client();
  assert.equal((await anon.get('/api/artifacts', auth)).status, 200);
  assert.equal((await anon.post('/api/artifacts', { name: 'x', type: 'web' }, auth)).status, 403, 'missing write scope');
  assert.equal((await anon.get('/api/secrets', auth)).status, 403);
  assert.equal((await anon.get('/api/tokens', auth)).status, 403);
  assert.equal((await alice.del(`/api/tokens/${created.body.id}`)).status, 200);
  assert.equal((await anon.get('/api/artifacts', auth)).status, 401);
});

test('secret keeper validates input and can clear notes', async () => {
  assert.equal((await alice.get('/api/secrets/not-a-uuid/value')).status, 404);
  const made = await alice.post('/api/secrets', { name: `KEY_${run}`, value: 'sk-123', note: 'prod' });
  assert.equal(made.status, 201);
  const id = made.body.secret.id;
  assert.equal((await alice.get(`/api/secrets/${id}/value`)).body.value, 'sk-123');
  const cleared = await alice.put(`/api/secrets/${id}`, { note: null });
  assert.equal(cleared.body.secret.note, null);
  assert.equal((await alice.post('/api/secrets', { name: 'bad name!', value: 'x' })).status, 400);
  assert.equal((await alice.post('/api/secrets', { name: 'BIG', value: 'x'.repeat(20000) })).status, 400);
});

test('changing email requires re-verification (no admin takeover)', async () => {
  const r = await carol.put('/api/settings/profile', { full_name: 'Carol', email: `carol-new-${run}@e2e.test` });
  assert.equal(r.status, 200);
  assert.equal(r.body.email_verified, false);
  const art = await carol.post('/api/artifacts', { name: 'c', type: 'web' });
  const pub = await carol.post(`/api/artifacts/${art.body.id}/publish`, { subdomain: `carol-${run}` });
  assert.equal(pub.status, 403);
  assert.equal(pub.body.code, 'EMAIL_UNVERIFIED');
});

test('profile: optional details, private phone, picture upload is byte-checked and served inertly', async () => {
  const dave = await signup('dave');
  const email = `dave${run}@e2e.test`;
  const bad = await dave.put('/api/settings/profile', { full_name: 'Dave', email, website: 'javascript:alert(1)' });
  assert.equal(bad.status, 400);
  assert.equal((await dave.put('/api/settings/profile', { full_name: 'Dave', email, phone: 'call me' })).status, 400);
  const ok = await dave.put('/api/settings/profile', {
    full_name: '  Dave ‮ Smith ', email, bio: 'Makes things', phone: '+91 98765 43210',
    company: 'ACME', location: 'Pune', website: 'dave.dev',
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.full_name, 'Dave Smith');
  assert.equal(ok.body.phone, '+919876543210');
  assert.equal(ok.body.website, 'https://dave.dev/');
  assert.equal(ok.body.email_verified, true, 'same email keeps verification');
  // An older client that only sends name + email leaves the details alone.
  const old = await dave.put('/api/settings/profile', { full_name: 'Dave Smith', email });
  assert.equal(old.body.company, 'ACME');
  assert.equal((await dave.get('/api/me')).body.user.bio, 'Makes things');

  const raw = (body, type = 'image/png', cookie = dave.cookie) =>
    fetch(`${BASE}/api/settings/avatar`, { method: 'PUT', headers: { 'content-type': type, cookie }, body });
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(64, 1)]);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal((await raw(svg, 'image/svg+xml')).status, 415, 'SVG refused');
  assert.equal((await raw(svg, 'image/png')).status, 415, 'declared type is not trusted');
  assert.equal((await raw(Buffer.alloc(400 * 1024, 0xff), 'image/jpeg')).status, 413, 'size limit');
  assert.equal((await raw(png, 'image/png', '')).status, 401, 'sign-in required');
  const up = await raw(png);
  assert.equal(up.status, 200);
  const { avatar_version: v } = await up.json();
  assert.equal(v, 1);

  const served = await fetch(`${BASE}/api/avatars/${dave.id}?v=${v}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.match(served.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(served.headers.get('cache-control'), /immutable/);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), png);
  assert.equal((await fetch(`${BASE}/api/avatars/${alice.id}`)).status, 404, 'no picture → 404');
  assert.equal((await fetch(`${BASE}/api/avatars/not-a-uuid`)).status, 404);

  // Phone stays private: other users never receive it.
  const { rows } = await db.query('SELECT phone FROM users WHERE id=$1', [dave.id]);
  assert.equal(rows[0].phone, '+919876543210');
  assert.equal((await alice.get('/api/me')).body.user.phone, '');

  const del = await dave.del('/api/settings/avatar');
  assert.equal(del.status, 200);
  assert.equal((await dave.get('/api/me')).body.user.avatar_version, 0);
  assert.equal((await fetch(`${BASE}/api/avatars/${dave.id}`)).status, 404);
});

test('contact form: saved, honeypot ignored, validated; admin inbox; policy pages served', async () => {
  const anon = client();
  const msg = { name: 'Visitor', email: `visitor${run}@e2e.test`, topic: 'billing', message: `Question about my payment ${run}` };
  const sent = await anon.post('/api/contact', msg);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.match(sent.body.reference, /^[0-9A-F]{8}$/);
  assert.equal((await anon.post('/api/contact', { ...msg, topic: 'nope' })).status, 400);
  assert.equal((await anon.post('/api/contact', { ...msg, message: 'short' })).status, 400);
  const bot = await anon.post('/api/contact', { ...msg, message: `bot ${run} spam spam`, company_site: 'http://spam' });
  assert.equal(bot.status, 200, 'bots get a quiet success');
  const { rows } = await db.query('SELECT message,ip_hash,user_id FROM contact_messages WHERE email=$1', [msg.email]);
  assert.equal(rows.length, 1, 'honeypot submission not stored');
  assert.match(rows[0].ip_hash, /^[0-9a-f]{32}$/, 'IP stored only as a hash');
  assert.equal(rows[0].user_id, null);

  // Signed-in senders are linked to their account.
  await alice.post('/api/contact', { ...msg, email: `alice-c${run}@e2e.test`, message: `From alice ${run} here` });
  const { rows: linked } = await db.query('SELECT user_id FROM contact_messages WHERE email=$1', [`alice-c${run}@e2e.test`]);
  assert.equal(linked[0].user_id, alice.id);

  assert.equal((await alice.get('/api/admin/contact')).status, 403, 'inbox is admin-only');
  const admin = await signup('inbox');
  await db.query("UPDATE users SET role='admin',is_admin=TRUE WHERE id=$1", [admin.id]);
  const inbox = await admin.get('/api/admin/contact?status=new');
  const mine = inbox.body.messages.find(m => m.email === msg.email);
  assert.ok(mine && mine.topicLabel === 'Billing or payments');
  assert.ok(inbox.body.unread >= 2);
  const done = await admin.patch(`/api/admin/contact/${mine.id}`, { status: 'handled' });
  assert.equal(done.body.status, 'handled');
  assert.ok(!(await admin.get('/api/admin/contact?status=new')).body.messages.some(m => m.id === mine.id));

  for (const path of ['/terms', '/privacy', '/payment-terms', '/refund', '/shipping', '/contact', '/about']) {
    const page = await anon.get(path);
    assert.equal(page.status, 200, path);
    assert.match(String(page.headers.get('content-type')), /text\/html/, path);
  }
});

test('visitor tracking: admin sees details + CSV, creators totals only, bots/DNT/referrers handled', async () => {
  const erin = await signup('tess');
  const art = await erin.post('/api/artifacts', { name: 'Tracked', type: 'web' });
  const sub = `trk-${run}`;
  assert.equal((await erin.post(`/api/artifacts/${art.body.id}/publish`, { subdomain: sub })).status, 200);
  const url = new URL(BASE);
  const visit = (headers, path = '/') => new Promise((resolve, reject) => {
    const req = http.request({ hostname: url.hostname, port: url.port, path, headers: { host: `${sub}.localhost:${url.port}`, ...headers } }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end();
  });
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  assert.equal(await visit({ 'user-agent': chrome, 'cf-connecting-ip': '203.0.113.7', 'cf-ipcountry': 'IN', 'cf-ipcity': 'Pune', referer: 'https://www.google.com/search?q=private' }), 200);
  await visit({ 'user-agent': chrome, 'cf-connecting-ip': '203.0.113.7', 'cf-ipcountry': 'IN' });
  await visit({ 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'cf-connecting-ip': '66.249.66.1', 'cf-ipcountry': 'US' });
  await visit({ 'user-agent': chrome, 'cf-connecting-ip': '198.51.100.9', 'cf-ipcountry': 'DE', dnt: '1' });
  await visit({ 'user-agent': chrome, 'cf-connecting-ip': '203.0.113.7' }, '/style.css'); // assets are not page views
  await visit({ 'user-agent': '=cmd|calc', 'cf-connecting-ip': '192.0.2.5' }, '/?utm_source=newsletter');

  const boss = await signup('tracker');
  await db.query("UPDATE users SET role='admin',is_admin=TRUE WHERE id=$1", [boss.id]);
  const host = `${sub}.localhost`;
  const summary = (await boss.get(`/api/admin/visitors/summary?site=${host}`)).body;
  assert.equal(summary.totals.views, 4, 'humans only by default (Googlebot hidden)');
  assert.equal(summary.totals.bots >= 1, true);
  assert.equal(summary.totals.visitors, 3, 'same IP+UA on the same day is one visitor');
  assert.ok(summary.top.countries.some(c => c.label === 'IN' && c.views === 2));
  assert.ok(summary.top.referrers.some(r => r.label === 'google.com'));
  assert.ok(summary.top.utm.some(r => r.label === 'newsletter'));
  assert.ok(summary.top.bots.some(b => b.label === 'Googlebot'));
  assert.equal(summary.daily.length, 7);

  const recent = (await boss.get(`/api/admin/visitors/recent?site=${host}&bots=include`)).body.visits;
  assert.equal(recent.length, 5, 'stylesheet request not counted');
  const google = recent.find(v => v.ref_host === 'google.com');
  assert.equal(google.ip, '203.0.113.7');
  assert.equal(google.city, 'Pune');
  assert.equal(google.ref_url, 'https://www.google.com/search', 'query string dropped');
  assert.equal(recent.find(v => v.country === 'DE').ip, null, 'Do Not Track: no IP stored');
  assert.equal(recent.find(v => v.bot_name === 'Googlebot').is_bot, true);

  const csv = await fetch(`${BASE}/api/admin/visitors/export.csv?site=${host}&bots=include`, { headers: { cookie: boss.cookie } });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  const text = await csv.text();
  assert.equal(text.trim().split('\n').length, 6, 'header + 5 rows');
  assert.ok(!/(^|,)=cmd/m.test(text), 'formula cells neutralised');

  // Creators: totals only, own sites only.
  const mine = (await erin.get('/api/stats/artifacts')).body.stats.find(x => x.id === art.body.id);
  assert.equal(mine.views, 4);
  assert.deepEqual(Object.keys(mine).sort(), ['id', 'today', 'views', 'visitors']);
  const daily = (await erin.get(`/api/artifacts/${art.body.id}/stats`)).body;
  assert.equal(daily.totals.views, 4);
  assert.ok(!JSON.stringify(daily).includes('203.0.113'), 'no IPs for creators');
  assert.equal((await alice.get(`/api/artifacts/${art.body.id}/stats`)).status, 404, 'other users cannot see it');
  assert.equal((await erin.get('/api/admin/visitors/summary')).status, 403);
  assert.equal((await erin.get('/api/admin/visitors/export.csv')).status, 403);
});

test('neronote sharing: view/comment/edit roles, owner-only actions, comments, limits, leave, tokens', async () => {
  const owner = await signup('nora');
  const ed = await signup('eddy');
  const com = await signup('cody');
  const view = await signup('vera');
  const stranger = await signup('sven');
  await owner.post('/api/notes/workspace');
  const nb = (await owner.post('/api/notes/notebooks', { title: 'Plan' })).body.notebook;
  assert.equal(nb.role, 'owner');
  const base = `/api/notes/notebooks/${nb.id}`;

  // Invites: owner only, valid roles, real accounts, not the owner.
  assert.equal((await owner.post(`${base}/members`, { identifier: ed.username, role: 'editor' })).status, 201);
  assert.equal((await owner.post(`${base}/members`, { identifier: `cody${run}@e2e.test`, role: 'commenter' })).status, 201, 'by email');
  assert.equal((await owner.post(`${base}/members`, { identifier: view.username, role: 'admin' })).status, 400);
  assert.equal((await owner.post(`${base}/members`, { identifier: 'nobody-here-xyz', role: 'viewer' })).status, 404);
  assert.equal((await owner.post(`${base}/members`, { identifier: owner.username, role: 'viewer' })).status, 400);
  assert.equal((await ed.post(`${base}/members`, { identifier: view.username, role: 'viewer' })).status, 403, 'editors cannot invite');
  // Free plan: 2 people per notebook.
  const third = await owner.post(`${base}/members`, { identifier: view.username, role: 'viewer' });
  assert.equal(third.status, 402); assert.equal(third.body.code, 'LIMIT_REACHED');
  assert.equal((await owner.patch(`${base}/members/${com.id}`, { role: 'viewer' })).status, 200, 'role changes are free');
  await owner.patch(`${base}/members/${com.id}`, { role: 'commenter' });
  await grantPlan(owner.id, 'creator');
  assert.equal((await owner.post(`${base}/members`, { identifier: view.username, role: 'viewer' })).status, 201);

  // Members list: emails only for the owner.
  const asOwner = (await owner.get(`${base}/members`)).body;
  assert.equal(asOwner.members.length, 3); assert.ok(asOwner.members.every(m => m.email));
  const asEd = (await ed.get(`${base}/members`)).body;
  assert.equal(asEd.role, 'editor'); assert.ok(asEd.members.every(m => m.email === null));

  // Strangers can't tell it exists.
  for (const path of [base, `${base}/members`, `${base}/comments`, `${base}/head`]) assert.equal((await stranger.get(path)).status, 404, path);
  assert.equal((await stranger.put(base, { title: 'x', slug: nb.slug, body: 'x', revision: 1 })).status, 404);

  // Shared list and roles.
  const shared = (await view.get('/api/notes/shared')).body.notebooks;
  assert.equal(shared.length, 1); assert.equal(shared[0].role, 'viewer'); assert.equal(shared[0].owner_username, owner.username);
  assert.equal((await view.get(base)).body.notebook.role, 'viewer');

  // Editing: editor yes (not the URL), commenter/viewer no; revisions guard races.
  let rev = (await ed.get(base)).body.notebook.revision;
  const edited = await ed.put(base, { title: 'Plan v2', slug: nb.slug, body: '# Edited by eddy', revision: rev });
  assert.equal(edited.status, 200); assert.equal(edited.body.notebook.role, 'editor');
  assert.equal((await ed.put(base, { title: 'x', slug: 'hijack', body: 'x', revision: edited.body.notebook.revision })).status, 403, 'only owner changes slug');
  assert.equal((await com.put(base, { title: 'x', slug: nb.slug, body: 'x', revision: edited.body.notebook.revision })).status, 403);
  assert.equal((await view.put(base, { title: 'x', slug: nb.slug, body: 'x', revision: edited.body.notebook.revision })).status, 403);
  assert.equal((await owner.put(base, { title: 'Plan', slug: nb.slug, body: 'stale', revision: rev })).status, 409, 'stale save refused');
  const head = (await owner.get(`${base}/head`)).body;
  assert.equal(head.revision, edited.body.notebook.revision); assert.equal(head.updated_by.username, ed.username);

  // Owner-only actions.
  for (const c of [ed, com, view]) {
    assert.equal((await c.post(`${base}/publish`, { revision: head.revision })).status, 403);
    assert.equal((await c.del(base)).status, 403);
  }

  // Comments.
  assert.equal((await view.post(`${base}/comments`, { body: 'hi' })).status, 403, 'viewers read only');
  const c1 = await com.post(`${base}/comments`, { body: 'Is this final?', quote: 'Edited by eddy' });
  assert.equal(c1.status, 201); assert.equal(c1.body.comment.quote, 'Edited by eddy');
  const reply = await ed.post(`${base}/comments`, { body: 'Not yet', parent_id: c1.body.comment.id });
  const nested = await com.post(`${base}/comments`, { body: 'ok', parent_id: reply.body.comment.id });
  assert.equal(nested.body.comment.parent_id, c1.body.comment.id, 'threads stay one level deep');
  assert.equal((await com.post(`${base}/comments`, { body: 'x'.repeat(5001) })).status, 400);
  assert.equal((await ed.patch(`${base}/comments/${c1.body.comment.id}`, { body: 'rewrite' })).status, 403, 'only authors edit text');
  assert.equal((await com.patch(`${base}/comments/${c1.body.comment.id}`, { body: 'Is this final now?' })).body.comment.body, 'Is this final now?');
  assert.equal((await ed.patch(`${base}/comments/${c1.body.comment.id}`, { resolved: true })).body.comment.resolved, true, 'editors resolve');
  assert.equal((await com.patch(`${base}/comments/${reply.body.comment.id}`, { resolved: true })).status, 400, 'replies are not resolved');
  assert.equal((await com.del(`${base}/comments/${reply.body.comment.id}`)).status, 403, 'not their reply');
  assert.equal((await view.get(`${base}/comments`)).body.comments.length, 3);
  assert.equal((await owner.del(`${base}/comments/${reply.body.comment.id}`)).status, 200, 'owner moderates');

  // Leaving and removal.
  assert.equal((await com.del(`${base}/members/${view.id}`)).status, 403);
  assert.equal((await view.del(`${base}/members/${view.id}`)).status, 200, 'leave');
  assert.equal((await view.get(base)).status, 404);
  assert.equal((await owner.del(`${base}/members/${com.id}`)).status, 200);
  assert.equal((await com.get(base)).status, 404);

  // API tokens: may read shared notebooks and comment, never manage members.
  const tok = await ed.post('/api/tokens', { name: 'mcp', scopes: ['notes:read', 'notes:write'], expiresInDays: 1 });
  const auth = { authorization: `Bearer ${tok.body.token}` };
  const anon = client();
  assert.equal((await anon.get('/api/notes/shared', auth)).body.notebooks.length, 1);
  assert.equal((await anon.post(`${base}/comments`, { body: 'from the assistant' }, auth)).status, 201);
  assert.equal((await anon.post(`${base}/members`, { identifier: stranger.username, role: 'editor' }, auth)).status, 403);
  assert.equal((await anon.get(`${base}/members`, auth)).status, 403);

  // Deleting the notebook removes members and comments with it.
  assert.equal((await owner.del(base)).status, 200);
  const { rows } = await db.query('SELECT (SELECT COUNT(*) FROM notebook_members WHERE notebook_id=$1)::int + (SELECT COUNT(*) FROM notebook_comments WHERE notebook_id=$1)::int AS n', [nb.id]);
  assert.equal(rows[0].n, 0);
});

test('neronote page design: style validation, own images only, role checks, templates, published style', async () => {
  const owner = await signup('pia');
  const ed = await signup('eli');
  const view = await signup('vic');
  const stranger = await signup('sam');
  await owner.post('/api/notes/workspace');
  const addImage = async (c, name) => (await db.query(
    "INSERT INTO images (user_id,public_id,name,url,bytes) VALUES ($1,$2,$3,$4,10) RETURNING id,url",
    [c.id, `e2e/${run}/${name}`, name, `https://res.cloudinary.com/e2e/image/upload/v1/${run}-${name}.png`])).rows[0];
  const ownerImg = await addImage(owner, 'paper');
  const edImg = await addImage(ed, 'mine');
  const strangerImg = await addImage(stranger, 'theirs');

  // Templates on create.
  const made = await owner.post('/api/notes/notebooks', { title: 'Standup', template: 'meeting' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const nb = made.body.notebook;
  assert.match(nb.body, /^# Meeting notes/);
  assert.equal(nb.page_style.paper, 'lined');
  assert.equal((await owner.post('/api/notes/notebooks', { title: 'x', template: 'nope' })).status, 400);
  assert.equal((await owner.post('/api/notes/notebooks', { title: 'x', template: crypto.randomUUID() })).status, 404);
  const base = `/api/notes/notebooks/${nb.id}`;
  await owner.post(`${base}/members`, { identifier: ed.username, role: 'editor' });
  await owner.post(`${base}/members`, { identifier: view.username, role: 'viewer' });

  // Validation.
  const style = { width: 'wide', color: '#0f172a', paper: 'grid', publish: true };
  assert.equal((await owner.patch(`${base}/style`, { style: { color: 'red' } })).status, 400);
  assert.equal((await owner.patch(`${base}/style`, { style: { width: 'giant' } })).status, 400);
  assert.equal((await owner.patch(`${base}/style`, { style: { image: { id: ownerImg.id, opacity: 150 } } })).status, 400);
  const set = await owner.patch(`${base}/style`, { style });
  assert.equal(set.status, 200); assert.equal(set.body.notebook.page_style.color, '#0f172a');
  assert.equal(set.body.notebook.revision, nb.revision, 'style changes do not bump the text revision');

  // Background images: only your own; the URL always comes from the database.
  assert.equal((await owner.patch(`${base}/style`, { style: { ...style, image: { id: strangerImg.id } } })).status, 400, "someone else's image");
  const withImg = await owner.patch(`${base}/style`, { style: { ...style, image: { id: ownerImg.id, url: 'https://evil.example/x.png', opacity: 40, fit: 'tile', blur: 2 } } });
  assert.equal(withImg.status, 200);
  assert.equal(withImg.body.notebook.page_style.image.url, ownerImg.url, 'client URL ignored');
  assert.equal(withImg.body.notebook.page_style.image.opacity, 40);

  // Roles: editors change it (keeping the owner's image, or using their own), viewers and strangers cannot.
  const keep = await ed.patch(`${base}/style`, { style: { ...withImg.body.notebook.page_style, paper: 'dots' } });
  assert.equal(keep.status, 200); assert.equal(keep.body.notebook.page_style.image.url, ownerImg.url);
  assert.equal((await ed.patch(`${base}/style`, { style: { ...style, image: { id: edImg.id } } })).body.notebook.page_style.image.url, edImg.url);
  assert.equal((await ed.patch(`${base}/style`, { style: { ...style, image: { id: strangerImg.id } } })).status, 400);
  assert.equal((await view.patch(`${base}/style`, { style })).status, 403);
  assert.equal((await stranger.patch(`${base}/style`, { style })).status, 404);
  assert.equal((await view.get(base)).body.notebook.page_style.paper, 'grid', 'viewers see the style');
  const tok = await ed.post('/api/tokens', { name: 'mcp', scopes: ['notes:read', 'notes:write'], expiresInDays: 1 });
  assert.notEqual((await client().patch(`${base}/style`, { style }, { authorization: `Bearer ${tok.body.token}` })).status, 200, 'API tokens cannot change the style');

  // Published page uses the style only when asked.
  await owner.patch(`${base}/style`, { style: { ...style, image: { id: ownerImg.id, opacity: 30 } } });
  const wsSlug = (await owner.get('/api/notes/workspace')).body.workspace.slug;
  let rev = (await owner.get(base)).body.notebook.revision;
  assert.equal((await owner.post(`${base}/publish`, { revision: rev })).status, 200);
  let page = await site(`${wsSlug}.localhost`, `/${nb.slug}`);
  assert.equal(page.status, 200);
  assert.match(page.body, /background-color:#0f172a/);
  assert.ok(page.body.includes(`url("${ownerImg.url}")`));
  assert.match(page.body, /class="paper"/);
  await owner.patch(`${base}/style`, { style: { ...style, publish: false } });
  rev = (await owner.get(base)).body.notebook.revision;
  await owner.post(`${base}/publish`, { revision: rev });
  page = await site(`${wsSlug}.localhost`, `/${nb.slug}`);
  assert.doesNotMatch(page.body, /background-color:#0f172a/, 'publish:false keeps the plain page');

  // Own templates.
  assert.equal((await owner.post('/api/notes/templates', { name: '', body: 'x' })).status, 400);
  assert.equal((await owner.post('/api/notes/templates', { name: 'x'.repeat(81), body: 'x' })).status, 400);
  const tpl = await ed.post('/api/notes/templates', { name: 'Retro', body: '# Retro\n\n- went well', style: { paper: 'dots', image: { id: ownerImg.id } } });
  assert.equal(tpl.status, 201);
  assert.equal(tpl.body.template.page_style.image, null, "someone else's image is dropped from a template");
  assert.equal((await ed.get('/api/notes/templates')).body.templates.length, 1);
  assert.equal((await owner.get('/api/notes/templates')).body.templates.length, 0, 'templates are private');
  assert.equal((await owner.post('/api/notes/notebooks', { title: 'Steal', template: tpl.body.template.id })).status, 404);
  assert.equal((await owner.del(`/api/notes/templates/${tpl.body.template.id}`)).status, 404);
  await ed.post('/api/notes/workspace');
  const fromTpl = await ed.post('/api/notes/notebooks', { title: 'Sprint 1 retro', template: tpl.body.template.id });
  assert.equal(fromTpl.status, 201); assert.equal(fromTpl.body.notebook.body, '# Retro\n\n- went well');
  assert.equal(fromTpl.body.notebook.page_style.paper, 'dots');
  assert.equal((await ed.del(`/api/notes/templates/${tpl.body.template.id}`)).status, 200);
  assert.equal((await ed.get('/api/notes/templates')).body.templates.length, 0);
});

test('secret proxy: owner-only setup, plan limit, origin/rate/path/method checks, no secret leaks, MCP read-only', async () => {
  const pat = await signup('pat');
  const art = await pat.post('/api/artifacts', { name: 'Proxy site', type: 'web' });
  const aid = art.body.id;
  const sub = `prx-${run}`;
  assert.equal((await pat.post(`/api/artifacts/${aid}/publish`, { subdomain: sub })).status, 200);
  const secret = await pat.post('/api/secrets', { name: `API_${run}`, value: 'sk_live_e2e_never_leak' });
  const sid = secret.body.secret.id;

  // Validation: private / non-https upstreams and someone else's secret are refused.
  for (const upstream of ['https://10.0.0.5/v1', 'http://api.example.com', 'https://169.254.169.254/latest', `https://x.${sub}.localhost`])
    assert.equal((await pat.post(`/api/artifacts/${aid}/proxies`, { name: 'bad', upstream, secret_id: sid })).status, 400, upstream);
  const otherSecret = (await alice.post('/api/secrets', { name: `ALICE_${run}`, value: 'alice-key' })).body.secret.id;
  assert.equal((await pat.post(`/api/artifacts/${aid}/proxies`, { name: 'bad', upstream: 'https://api.example.com', secret_id: otherSecret })).status, 400);
  assert.equal((await alice.post(`/api/artifacts/${aid}/proxies`, { name: 'x', upstream: 'https://api.example.com' })).status, 404, 'only the owner (others are not told it exists)');

  // Create (the .invalid TLD never resolves, so no real network call happens).
  const made = await pat.post(`/api/artifacts/${aid}/proxies`, { name: 'api', upstream: 'https://api.example.invalid/v1', secret_id: sid, methods: ['GET'], per_minute: 3 });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.secret_name, `API_${run}`);
  assert.ok(!JSON.stringify(made.body).includes('sk_live'), 'secret value never returned');
  const second = await pat.post(`/api/artifacts/${aid}/proxies`, { name: 'two', upstream: 'https://api.example.com', secret_id: sid });
  assert.equal(second.status, 402, 'free plan: 1 proxy');
  assert.equal(second.body.code, 'LIMIT_REACHED');

  const url = new URL(BASE);
  const call = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: url.hostname, port: url.port, path, method, headers: { host: `${sub}.localhost:${url.port}`, ...headers } }, res => {
      let body = ''; res.on('data', d => { body += d; });
      res.on('end', () => { let json; try { json = JSON.parse(body); } catch { json = body; } resolve({ status: res.statusCode, body: json, headers: res.headers }); });
    });
    req.on('error', reject); req.end();
  });
  const ip = { 'cf-connecting-ip': '203.0.113.50' };
  assert.equal((await call('/__proxy/nope/x', { headers: ip })).status, 404);
  const evil = await call('/__proxy/api/x', { headers: { ...ip, origin: 'https://evil.example' } });
  assert.equal(evil.status, 403); assert.equal(evil.body.code, 'ORIGIN');
  assert.equal((await call('/__proxy/api/x', { headers: { ...ip, 'sec-fetch-site': 'cross-site' } })).body.code, 'ORIGIN');
  assert.equal((await call('/__proxy/api/x', { method: 'POST', headers: ip })).status, 405, 'method not allowed');
  assert.equal((await call('/__proxy/api/%2e%2e/admin', { headers: { 'cf-connecting-ip': '203.0.113.51' } })).status, 400, 'path escape refused');
  const dns = await call('/__proxy/api/forecast', { headers: { 'cf-connecting-ip': '203.0.113.52' } });
  assert.equal(dns.status, 502); assert.equal(dns.body.code, 'UPSTREAM');
  assert.ok(!JSON.stringify(dns.body).includes('sk_live'));
  assert.equal(dns.headers['cache-control'], 'no-store');
  for (let i = 0; i < 3; i++) await call('/__proxy/api/x', { headers: { 'cf-connecting-ip': '203.0.113.60' } }); // limit is 3 a minute
  const limited = await call('/__proxy/api/x', { headers: { 'cf-connecting-ip': '203.0.113.60' } });
  assert.equal(limited.status, 429); assert.equal(limited.body.code, 'RATE_MINUTE');

  // Paused proxies and the owner's test button.
  assert.equal((await pat.patch(`/api/proxies/${made.body.id}`, { enabled: false })).body.enabled, false);
  assert.equal((await call('/__proxy/api/x', { headers: { 'cf-connecting-ip': '203.0.113.70' } })).status, 404);
  await pat.patch(`/api/proxies/${made.body.id}`, { enabled: true, per_day: 999999 });
  const listed = (await pat.get(`/api/artifacts/${aid}/proxies`)).body;
  assert.equal(listed.proxies[0].per_day, 200, 'daily cap clamped to the plan');
  assert.equal(listed.limits.routes, 1);
  assert.ok(listed.proxies[0].calls_7d + listed.proxies[0].errors_7d >= 1, 'usage recorded');
  const tried = await pat.post(`/api/proxies/${made.body.id}/test`, { path: 'forecast?city=Pune' });
  assert.equal(tried.body.ok, false); assert.equal(tried.body.code, 'UPSTREAM');
  assert.equal((await alice.post(`/api/proxies/${made.body.id}/test`, {})).status, 404, 'others cannot test it');

  // API tokens / MCP: may list, never create or change.
  const tok = await pat.post('/api/tokens', { name: 'mcp', scopes: ['artifacts:read', 'artifacts:write'], expiresInDays: 1 });
  const auth = { authorization: `Bearer ${tok.body.token}` };
  const anon = client();
  assert.equal((await anon.get(`/api/artifacts/${aid}/proxies`, auth)).status, 200);
  assert.equal((await anon.post(`/api/artifacts/${aid}/proxies`, { name: 'exfil', upstream: 'https://attacker.example' }, auth)).status, 403);
  assert.equal((await anon.patch(`/api/proxies/${made.body.id}`, { upstream: 'https://attacker.example' }, auth)).status, 403);
  assert.equal((await anon.post(`/api/proxies/${made.body.id}/test`, {}, auth)).status, 403);

  // Deleting the artifact removes its proxies.
  assert.equal((await pat.del(`/api/artifacts/${aid}`)).status, 200);
  const { rows } = await db.query('SELECT 1 FROM secret_proxy_routes WHERE artifact_id=$1', [aid]);
  assert.equal(rows.length, 0);
});

test('password change signs out other sessions', async () => {
  const second = client();
  await second.post('/api/auth/login', { username: bob.username, password: PASSWORD });
  assert.equal((await second.get('/api/artifacts')).status, 200);
  const change = await bob.put('/api/settings/password', { current_password: PASSWORD, new_password: 'Another-Pass-2' });
  assert.equal(change.status, 200);
  assert.equal((await bob.get('/api/artifacts')).status, 200, 'this session stays signed in');
  assert.equal((await second.get('/api/artifacts')).status, 401, 'other sessions are revoked');
});

test('admin moderation: suspend and restore (quota-checked); non-admins refused', async () => {
  const admin = await signup('admin');
  await db.query("UPDATE users SET role='admin',is_admin=TRUE WHERE id=$1", [admin.id]);
  const url = `alice-${run}.localhost`;
  assert.equal((await alice.post(`/api/admin/artifacts/${alice.artifactId}/suspend`)).status, 403);
  assert.equal((await admin.post(`/api/admin/artifacts/${alice.artifactId}/suspend`)).status, 200);
  assert.match((await site(url)).body, /removed/i);
  assert.equal((await admin.post(`/api/admin/artifacts/${alice.artifactId}/restore`)).status, 200);
  assert.doesNotMatch((await site(url)).body, /removed/i);
  assert.equal((await admin.post(`/api/admin/artifacts/${alice.artifactId}/restore`)).status, 409, 'only suspended artifacts restore');
});

test('OAuth: consent, PKCE code exchange, single-use codes, refresh rotation, scopes', async (t) => {
  const secret = process.env.E2E_OAUTH_SECRET;
  if (!secret) return t.skip('E2E_OAUTH_SECRET not set');
  const redirect = 'http://localhost/callback';
  const verifier = crypto.randomBytes(32).toString('hex');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const params = { client_id: 'e2e', redirect_uri: redirect, response_type: 'code', scope: 'artifacts:read notes:read', state: 'xyz', code_challenge: challenge, code_challenge_method: 'S256' };

  const info = await alice.get('/api/oauth/client?' + new URLSearchParams(params));
  assert.equal(info.status, 200);
  assert.deepEqual(info.body.scopes, ['artifacts:read', 'notes:read']);
  const badRedirect = await alice.get('/api/oauth/client?' + new URLSearchParams({ ...params, redirect_uri: 'https://evil.test/cb' }));
  assert.equal(badRedirect.status, 400);

  const denied = await alice.post('/api/oauth/authorize', { ...params, approve: false });
  assert.match(denied.body.redirect, /error=access_denied&state=xyz/);
  const approved = await alice.post('/api/oauth/authorize', { ...params, approve: true });
  const code = new URL(approved.body.redirect).searchParams.get('code');
  assert.equal(new URL(approved.body.redirect).searchParams.get('state'), 'xyz');

  const tokenCall = (body, basic = true) => fetch(BASE + '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(basic ? { authorization: 'Basic ' + Buffer.from(`e2e:${secret}`).toString('base64') } : {}) },
    body: new URLSearchParams(body),
  }).then(async r => ({ status: r.status, body: await r.json() }));

  const wrongVerifier = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: 'wrong' });
  assert.equal(wrongVerifier.body.error, 'invalid_grant', 'a failed attempt also burns the code');
  const approved2 = await alice.post('/api/oauth/authorize', { ...params, approve: true });
  const code2 = new URL(approved2.body.redirect).searchParams.get('code');
  const issued = await tokenCall({ grant_type: 'authorization_code', code: code2, redirect_uri: redirect, code_verifier: verifier });
  assert.equal(issued.status, 200, JSON.stringify(issued.body));
  assert.equal(issued.body.token_type, 'bearer');
  const reuse = await tokenCall({ grant_type: 'authorization_code', code: code2, redirect_uri: redirect, code_verifier: verifier });
  assert.equal(reuse.body.error, 'invalid_grant');

  const anon = client();
  const auth = (tok) => ({ authorization: `Bearer ${tok}` });
  assert.equal((await anon.get('/api/artifacts', auth(issued.body.access_token))).status, 200);
  assert.equal((await anon.post('/api/artifacts', { name: 'x', type: 'web' }, auth(issued.body.access_token))).status, 403);

  const refreshed = await tokenCall({ grant_type: 'refresh_token', refresh_token: issued.body.refresh_token });
  assert.equal(refreshed.status, 200);
  assert.equal((await anon.get('/api/artifacts', auth(issued.body.access_token))).status, 401, 'old access token revoked');
  assert.equal((await anon.get('/api/artifacts', auth(refreshed.body.access_token))).status, 200);
  const replay = await tokenCall({ grant_type: 'refresh_token', refresh_token: issued.body.refresh_token });
  assert.equal(replay.body.error, 'invalid_grant', 'rotated refresh tokens cannot be replayed');
  const noAuth = await tokenCall({ grant_type: 'refresh_token', refresh_token: refreshed.body.refresh_token }, false);
  assert.equal(noAuth.status, 401);
});

test('diagrams: CRUD, plan quota and watermark follow the plan', async () => {
  const dan = await signup('dan');
  const quota = (await dan.get('/api/diagrams/quota')).body;
  assert.equal(quota.watermark, true, 'free diagrams are watermarked');
  const created = [];
  for (let i = 0; i < quota.limit; i++) {
    const r = await dan.post('/api/diagrams', { title: `D${i}`, data: { nodes: [{ id: 'a' }], edges: [] } });
    assert.equal(r.status, 201); created.push(r.body.id);
  }
  assert.equal((await dan.post('/api/diagrams', { title: 'over' })).status, 402);
  const id = created[0];
  assert.equal((await dan.put(`/api/diagrams/${id}`, { title: 'Renamed' })).body.title, 'Renamed');
  const stored = (await dan.get(`/api/diagrams/${id}`)).body.data;
  assert.equal(stored.version, 2);
  assert.equal(stored.nodes[0].id, 'a');
  assert.equal((await carol.get(`/api/diagrams/${id}`)).status, 404, 'diagrams are private');
  const editor = await fetch(`${BASE}/diagrams/${id}/editor`, { headers: { cookie: dan.cookie } });
  assert.equal(editor.status, 200);
  await grantPlan(dan.id, 'creator');
  const paid = (await dan.get('/api/diagrams/quota')).body;
  assert.equal(paid.watermark, false, 'paid plans remove the watermark');
  assert.ok(paid.limit > quota.limit);
  assert.equal((await dan.post('/api/diagrams', { title: 'now allowed' })).status, 201);
  assert.equal((await dan.del(`/api/diagrams/${id}`)).status, 200);
});

test('library: admin authoring, drafts hidden from the public', async () => {
  const editor = await signup('librarian');
  await db.query("UPDATE users SET role='admin',is_admin=TRUE WHERE id=$1", [editor.id]);
  const slug = `post-${run}`;
  const draft = await editor.post('/api/library', { title: 'Hello', slug, html_content: '<p>Hi</p>', tags: ['news'], published: false });
  assert.equal(draft.status, 201);
  const anon = client();
  assert.equal((await anon.get(`/api/library/${slug}`)).status, 404, 'drafts are not public');
  assert.equal((await alice.post('/api/library', { title: 'x', slug: `x-${run}`, html_content: '<p>x</p>', tags: [], published: true })).status, 403);
  const pub = await editor.put(`/api/library/${draft.body.post.id}`, { title: 'Hello', slug, html_content: '<p>Hi</p>', tags: ['news'], published: true });
  assert.equal(pub.status, 200);
  const read = await anon.get(`/api/library/${slug}`);
  assert.equal(read.status, 200);
  assert.ok((await anon.get('/api/library?tag=news')).body.posts.some(p => p.slug === slug));
  // Knowledge-base fields: Markdown format, category, demo link, filters and related posts.
  const kb = await editor.post('/api/library', { title: 'KB guide', slug: `kb-${run}`, html_content: '# Hello\n\nMarkdown body', tags: ['news'],
    published: true, category: 'tutorial', content_format: 'markdown', demo_url: `http://demo-${run}.localhost:3901` });
  assert.equal(kb.status, 201, JSON.stringify(kb.body));
  const byCat = await anon.get('/api/library?category=tutorial');
  assert.ok(byCat.body.posts.some(p => p.slug === `kb-${run}`));
  assert.ok(byCat.body.categories.tutorial >= 1);
  assert.ok(!(await anon.get('/api/library?category=ideas')).body.posts.some(p => p.slug === `kb-${run}`));
  const kbRead = await anon.get(`/api/library/kb-${run}`);
  assert.equal(kbRead.body.post.content_format, 'markdown');
  assert.ok(kbRead.body.related.some(r => r.slug === slug), 'posts sharing a tag are related');
  assert.equal((await editor.post('/api/library', { title: 'x', slug: `x2-${run}`, html_content: 'x', tags: [], published: true, category: 'nope' })).status, 400);
  assert.ok((await anon.get(`/api/library?q=${encodeURIComponent('KB gui')}`)).body.posts.some(p => p.slug === `kb-${run}`));
  await editor.del(`/api/library/${kb.body.post.id}`);
  assert.equal((await editor.del(`/api/library/${draft.body.post.id}`)).status, 200);
});

// ── MCP connectors (Claude / ChatGPT) ───────────────────────────────────────

/** Connect `user` as an AI app via dynamic registration + PKCE; returns an MCP caller. */
async function connectApp(user, scopes) {
  const reg = await fetch(BASE + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Test Assistant', redirect_uris: ['http://localhost:7777/callback'] }) }).then(r => r.json());
  assert.match(reg.client_id, /^mcp_/);
  assert.equal(reg.client_secret, undefined, 'public client gets no secret');
  const verifier = crypto.randomBytes(32).toString('hex');
  const params = { client_id: reg.client_id, redirect_uri: 'http://localhost:7777/callback', response_type: 'code', state: 's',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
  const approved = await user.post('/api/oauth/authorize', { ...params, approve: true, scopes });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const code = new URL(approved.body.redirect).searchParams.get('code');
  const token = await fetch(BASE + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: params.redirect_uri, code_verifier: verifier, client_id: reg.client_id }) })
    .then(r => r.json());
  assert.ok(token.access_token, JSON.stringify(token));
  let n = 0;
  const rpc = async (method, params2) => {
    const r = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token.access_token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params: params2 }) });
    return r.json();
  };
  const call = async (name, args) => {
    const out = (await rpc('tools/call', { name, arguments: args })).result;
    return { ...out, data: out.isError ? null : JSON.parse(out.content[0].text) };
  };
  return { rpc, call, token: token.access_token, clientId: reg.client_id };
}

test('MCP: discovery, dynamic registration, PKCE, scoped tools, create/update notes, diagrams and artifacts', async () => {
  const unauth = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) });
  assert.equal(unauth.status, 401);
  assert.match(unauth.headers.get('www-authenticate'), /resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp"/);
  const prm = await fetch(BASE + '/.well-known/oauth-protected-resource/mcp').then(r => r.json());
  assert.ok(prm.resource.endsWith('/mcp'));
  const asm = await fetch(BASE + '/.well-known/oauth-authorization-server').then(r => r.json());
  assert.ok(asm.registration_endpoint.endsWith('/oauth/register'));
  assert.ok(asm.token_endpoint_auth_methods_supported.includes('none'));

  // Public clients must use PKCE.
  const reg = await fetch(BASE + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'NoPKCE', redirect_uris: ['https://evil.example/cb'] }) }).then(r => r.json());
  const noPkce = await alice.post('/api/oauth/authorize', { client_id: reg.client_id, redirect_uri: 'https://evil.example/cb', approve: true });
  assert.equal(noPkce.status, 400);
  assert.match(noPkce.body.error, /PKCE/);
  const badReg = await fetch(BASE + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }) });
  assert.equal(badReg.status, 400, 'plain-http redirect URIs are rejected');

  const app = await connectApp(alice, ['artifacts:read', 'artifacts:write', 'notes:read', 'notes:write', 'diagrams:read', 'diagrams:write']);
  const init = await app.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.match(init.result.instructions, /only see and change this user's own/);
  const names = (await app.rpc('tools/list')).result.tools.map(t => t.name);
  assert.ok(names.includes('create_diagram') && names.includes('update_notebook'));
  assert.ok(!names.includes('publish_artifact'), 'tools outside the granted scopes are hidden');

  const art = await app.call('create_artifact', { name: 'From Claude' });
  assert.equal(art.isError, false, JSON.stringify(art));
  const upd = await app.call('update_artifact', { id: art.data.id, name: 'From Claude', pages: [{ n: 'index.html', h: '<h1>Made by AI</h1>' }], css: '', js: '' });
  assert.equal(upd.isError, false, JSON.stringify(upd));
  assert.match(JSON.stringify((await app.call('get_artifact', { id: art.data.id })).data.pages), /Made by AI/);
  const pub = await app.call('publish_artifact', { id: art.data.id, subdomain: `ai-${run}` });
  assert.equal(pub.isError, true, 'publishing needs the publish permission');

  const nb = await app.call('create_notebook', { title: 'AI notes' });
  const nbSaved = await app.call('update_notebook', { id: nb.data.notebook.id, title: 'AI notes', slug: nb.data.notebook.slug, body: '# Hello from MCP', revision: nb.data.notebook.revision });
  assert.equal(nbSaved.isError, false, JSON.stringify(nbSaved));
  assert.equal((await alice.get(`/api/notes/notebooks/${nb.data.notebook.id}`)).body.notebook.body, '# Hello from MCP');

  const dg = await app.call('create_diagram', { title: 'AI diagram', data: { nodes: [{ id: 'a', label: 'API', x: 0, y: 0 }], edges: [] } });
  assert.equal(dg.isError, false, JSON.stringify(dg));
  await app.call('update_diagram', { id: dg.data.id, title: 'AI diagram v2' });
  assert.equal((await alice.get(`/api/diagrams/${dg.data.id}`)).body.title, 'AI diagram v2');
  const badArgs = await app.call('get_artifact', { id: '../../secrets' });
  assert.equal(badArgs.isError, true);

  const conns = await alice.get('/api/connections');
  assert.ok(conns.body.connections.some(c => c.clientId === app.clientId));
  assert.equal((await alice.del(`/api/connections/${app.clientId}`)).status, 200);
  const after = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${app.token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }) });
  assert.equal(after.status, 401, 'disconnecting revokes access immediately');
  alice.mcpIds = { artifact: art.data.id, notebook: nb.data.notebook.id, diagram: dg.data.id };
});

// ── Tenant isolation: another user can never touch alice's studio ────────────

test('isolation: a different user cannot read or change another user’s data (cookie, token, MCP)', async () => {
  const eve = await signup('eve');
  const { artifact, notebook, diagram } = alice.mcpIds;
  const secret = (await alice.post('/api/secrets', { name: `ISO_${run}`, value: 'top-secret' })).body.secret.id;
  const versions = (await alice.get(`/api/artifacts/${artifact}/versions`)).body.versions;
  const before = JSON.stringify([(await alice.get(`/api/artifacts/${artifact}`)).body.pages,
    (await alice.get(`/api/notes/notebooks/${notebook}`)).body.notebook.body, (await alice.get(`/api/diagrams/${diagram}`)).body.title]);

  const page = [{ n: 'index.html', h: 'pwned' }];
  const attempts = [
    ['GET', `/api/artifacts/${artifact}`], ['PUT', `/api/artifacts/${artifact}`, { name: 'x', pages: page, css: '', js: '' }],
    ['DELETE', `/api/artifacts/${artifact}`], ['POST', `/api/artifacts/${artifact}/publish`, { subdomain: `eve-${run}` }],
    ['POST', `/api/artifacts/${artifact}/unpublish`], ['POST', `/api/artifacts/${artifact}/revert`],
    ['GET', `/api/artifacts/${artifact}/versions`], ['GET', `/api/artifacts/${artifact}/ai/messages`],
    ['POST', `/api/artifacts/${artifact}/ai`, { prompt: 'x' }], ['GET', `/api/artifacts/${artifact}/comments`],
    ['POST', `/api/artifacts/${artifact}/comments`, { body: 'x' }], ['GET', `/api/artifacts/${artifact}/collaborators`],
    ['POST', `/api/artifacts/${artifact}/collaborators`, { identifier: 'bob' }], ['POST', `/api/artifacts/${artifact}/transfer`, { identifier: 'eve' }],
    ['GET', `/api/notes/notebooks/${notebook}`], ['PUT', `/api/notes/notebooks/${notebook}`, { title: 'x', slug: 'x', body: 'pwned', revision: 1 }],
    ['DELETE', `/api/notes/notebooks/${notebook}`], ['POST', `/api/notes/notebooks/${notebook}/publish`, { revision: 1 }],
    ['GET', `/api/diagrams/${diagram}`], ['PUT', `/api/diagrams/${diagram}`, { title: 'pwned' }], ['DELETE', `/api/diagrams/${diagram}`],
    ['GET', `/api/secrets/${secret}/value`], ['PUT', `/api/secrets/${secret}`, { value: 'x' }], ['DELETE', `/api/secrets/${secret}`],
  ];
  if (versions[0]) attempts.push(['POST', `/api/artifacts/${artifact}/versions/${versions[0].id}/restore`]);
  const call = { GET: eve.get, PUT: eve.put, POST: eve.post, DELETE: eve.del };
  for (const [method, p, body] of attempts) {
    const r = await call[method](p, body);
    // 429 = the per-IP publish rate limit fired first; the attempt is still refused.
    assert.ok([403, 404, 429].includes(r.status), `${method} ${p} returned ${r.status}`);
  }
  // Lists only ever show the caller's own items.
  assert.ok(!(await eve.get('/api/artifacts')).body.items.some(a => a.id === artifact));
  assert.ok(!(await eve.get('/api/diagrams')).body.diagrams.some(d => d.id === diagram));
  assert.equal((await eve.get('/api/secrets')).body.secrets.length, 0);

  // Same through eve's own AI connection: tools act on eve's data only.
  const eveApp = await connectApp(eve, ['artifacts:read', 'artifacts:write', 'notes:read', 'notes:write', 'diagrams:read', 'diagrams:write']);
  for (const [name, args] of [['get_artifact', { id: artifact }], ['update_artifact', { id: artifact, pages: page }], ['delete_artifact', { id: artifact }],
    ['get_notebook', { id: notebook }], ['update_notebook', { id: notebook, title: 'x', slug: 'x', body: 'pwned', revision: 1 }],
    ['get_diagram', { id: diagram }], ['update_diagram', { id: diagram, title: 'pwned' }], ['delete_diagram', { id: diagram }]]) {
    const r = await eveApp.call(name, args);
    assert.equal(r.isError, true, `${name} must fail for another user's id`);
  }
  assert.ok(!(await eveApp.call('list_artifacts', {})).data.items.some(a => a.id === artifact));

  const after = JSON.stringify([(await alice.get(`/api/artifacts/${artifact}`)).body.pages,
    (await alice.get(`/api/notes/notebooks/${notebook}`)).body.notebook.body, (await alice.get(`/api/diagrams/${diagram}`)).body.title]);
  assert.equal(after, before, 'alice’s data is unchanged');
  assert.equal((await alice.get(`/api/secrets/${secret}/value`)).body.value, 'top-secret');
});

test('MCP report fixes: update_artifact keeps name/css/js, precise page errors, type list', async () => {
  const frank = await signup('frank');
  const { id } = (await frank.post('/api/artifacts', { name: 'Keep my name', type: 'web' })).body;
  await frank.put(`/api/artifacts/${id}`, { name: 'Keep my name', pages: [{ n: 'index.html', h: 'v1' }], css: 'body{}', js: 'let a=1' });
  assert.equal((await frank.put(`/api/artifacts/${id}`, { pages: [{ n: 'index.html', h: 'v2' }] })).status, 200);
  const art = (await frank.get(`/api/artifacts/${id}`)).body;
  assert.equal(art.name, 'Keep my name');
  assert.equal(art.css, 'body{}');
  assert.equal(art.js, 'let a=1');
  const bad = await frank.put(`/api/artifacts/${id}`, { pages: [{ n: 'index.html', h: 'x' }, { n: 'About Page.HTML', h: 'x' }] });
  assert.match(bad.body.error, /pages\[1\]\.n must match/);
  assert.match((await frank.put(`/api/artifacts/${id}`, { pages: [{ n: 'about.html', h: 'x' }] })).body.error, /index\.html/);
  assert.match((await frank.post('/api/artifacts', { name: 'x', type: 'nope' })).body.error, /web, doc, slide/);
  const badDiagram = await alice.post('/api/diagrams', { title: 'bad', data: { nodes: [{ id: 'a', shape: 'icon', icon: 'toaster' }] } });
  assert.equal(badDiagram.status, 400);
  assert.match(badDiagram.body.error, /must be one of/);
});

test('diagram share links: off by default, public read-only view, watermark on free, disable revokes', async () => {
  const gina = await signup('gina');
  const d = (await gina.post('/api/diagrams', { title: 'Shared net', data: { nodes: [
    { id: 'r', shape: 'icon', icon: 'router', label: 'Router', x: 0, y: 0, meta: { ip: '10.0.0.1', notes: 'private note' } }], edges: [] } })).body;
  const info = (await gina.get(`/api/diagrams/${d.id}`)).body;
  assert.equal(info.share.enabled, false);
  assert.equal(info.watermark, true, 'free plan is watermarked');
  const on = await gina.put(`/api/diagrams/${d.id}/share`, { enabled: true, allowDownload: true });
  assert.equal(on.status, 200);
  const shareId = on.body.url.split('/d/')[1];
  const anon = client();
  const view = await anon.get(`/api/public/diagrams/${shareId}`);
  assert.equal(view.status, 200);
  assert.equal(view.body.title, 'Shared net');
  assert.equal(view.body.watermark, true);
  assert.equal(view.body.data.nodes[0].meta.notes, undefined, 'private notes are not exposed publicly');
  assert.equal(JSON.stringify(view.body).includes(gina.id), false, 'owner identity is not exposed');
  assert.equal((await eveLike().put(`/api/diagrams/${d.id}/share`, { enabled: true })).status, 401);
  await gina.put(`/api/diagrams/${d.id}/share`, { enabled: false });
  assert.equal((await anon.get(`/api/public/diagrams/${shareId}`)).status, 404, 'turning sharing off kills the link');
  await grantPlan(gina.id, 'creator');
  await gina.put(`/api/diagrams/${d.id}/share`, { enabled: true });
  assert.equal((await anon.get(`/api/public/diagrams/${shareId}`)).body.watermark, false, 'paid plans have no watermark');
});
function eveLike() { return client(); }

test('device sign-in: link + code, approval in the browser, token captured by polling', async () => {
  const start = await fetch(BASE + '/oauth/device_authorization', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: 'biswa-cli' }) }).then(r => r.json());
  assert.match(start.user_code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.ok(start.verification_uri_complete.endsWith(`/device?code=${start.user_code}`));
  const poll = () => fetch(BASE + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: start.device_code, client_id: 'biswa-cli' }) }).then(r => r.json());
  assert.equal((await poll()).error, 'authorization_pending');
  const lookup = await alice.get(`/api/oauth/device?code=${start.user_code.toLowerCase().replace('-', '')}`);
  assert.equal(lookup.status, 200, 'codes are case/dash-insensitive');
  assert.equal(lookup.body.client.name, 'Biswa MCP connector');
  assert.equal((await alice.post('/api/oauth/device', { code: start.user_code, approve: true, scopes: ['notes:read'] })).status, 200);
  await new Promise(r => setTimeout(r, 4100)); // respect the polling interval
  const tok = await poll();
  assert.ok(tok.access_token, JSON.stringify(tok));
  assert.equal(tok.scope, 'notes:read');
  assert.equal((await poll()).error, 'invalid_grant', 'device codes are single-use');
  const r = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok.access_token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }).then(x => x.json());
  assert.deepEqual(r.result.tools.map(t => t.name).sort(), ['get_help', 'get_notebook', 'get_workspace', 'list_notebook_comments', 'list_notebooks', 'list_shared_notebooks']);
  assert.equal((await alice.post('/api/oauth/device', { code: start.user_code, approve: true })).status, 404, 'used codes cannot be re-approved');
});

test('add-ons: limit error offers them; webhook failure, purchase, replay and refund are all recorded', async t => {
  const catalog = await client().get('/api/subscriptions/addons');
  const week = catalog.body.addons.find(a => a.id === 'artifact_week');
  assert.equal(week.price, 1000, 'Artifact Week Pass is ₹10');
  assert.equal(week.days, 7);

  const erin = await signup('erin');
  const max = (await erin.get('/api/usage')).body.artifacts.max;
  for (let i = 0; i < max; i++) assert.equal((await erin.post('/api/artifacts', { name: `E${i}`, type: 'web' })).status, 200);
  const over = await erin.post('/api/artifacts', { name: 'over', type: 'web' });
  assert.equal(over.status, 402);
  assert.ok(over.body.limit.addons.includes('artifact_week'));
  assert.match(over.body.limit.upgradeUrl, /\/pricing\?limit=artifacts$/);

  const secret = process.env.E2E_WEBHOOK_SECRET;
  if (!secret) return t.skip('E2E_WEBHOOK_SECRET not set');
  const hook = async event => {
    const body = JSON.stringify(event);
    const res = await fetch(BASE + '/api/subscriptions/webhook', {
      method: 'POST', body,
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': crypto.createHmac('sha256', secret).update(body).digest('hex') },
    });
    assert.equal(res.status, 200, await res.text());
  };
  // The order row exactly as POST /create-order records it (Razorpay itself is not called in e2e).
  const orderId = `order_e2e_${run}`, payId = `pay_e2e_${run}`;
  await db.query(`INSERT INTO payments (user_id,kind,addon_id,item_name,meta,razorpay_order_id,amount,currency,status)
    VALUES ($1,'addon','artifact_week','Artifact Week Pass',$2,$3,1000,'INR','created')`,
    [erin.id, JSON.stringify({ kind: 'quota', days: 7, grants: { artifacts: 1, published: 1 } }), orderId]);

  await hook({ event: 'payment.failed', payload: { payment: { entity: { id: `fail_${run}`, order_id: orderId, method: 'card', error_description: 'Card declined' } } } });
  let bill = (await erin.get('/api/subscriptions/billing')).body;
  assert.equal(bill.transactions[0].status, 'failed');
  assert.equal(bill.transactions[0].failure_reason, 'Card declined');

  const captured = { id: payId, order_id: orderId, status: 'captured', amount: 1000, currency: 'INR', amount_refunded: 0, method: 'upi' };
  await hook({ event: 'payment.captured', payload: { payment: { entity: captured } } });
  await hook({ event: 'payment.captured', payload: { payment: { entity: captured } } }); // replay
  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM user_addons WHERE user_id=$1', [erin.id]);
  assert.equal(rows[0].n, 1, 'one activation per order');

  const usage = (await erin.get('/api/usage')).body;
  assert.equal(usage.artifacts.max, max + 1, 'limit rises right away');
  assert.equal((await erin.post('/api/artifacts', { name: 'extra', type: 'web' })).status, 200);
  bill = (await erin.get('/api/subscriptions/billing')).body;
  assert.equal(bill.transactions[0].status, 'paid');
  assert.equal(bill.transactions[0].method, 'upi');
  assert.equal(bill.addons.filter(a => a.current).length, 1);
  assert.equal(bill.plan.id, 'free', 'an add-on does not change the plan');

  await hook({ event: 'refund.processed', payload: { payment: { entity: { ...captured, amount_refunded: 1000 } }, refund: { entity: { payment_id: payId, amount: 1000 } } } });
  bill = (await erin.get('/api/subscriptions/billing')).body;
  assert.equal(bill.transactions[0].status, 'refunded');
  assert.equal(bill.addons.filter(a => a.current).length, 0, 'refund withdraws the add-on');
  assert.equal((await erin.get('/api/usage')).body.artifacts.max, max);

  // Other users cannot see Erin's billing; non-admins cannot reach admin billing.
  assert.equal((await bob.get('/api/subscriptions/billing')).body.transactions.some(x => x.order_id === orderId), false);
  assert.equal((await erin.get('/api/subscriptions/admin/payments')).status, 403);
});

test('plan expiry: grace, sites offline, archive, export, renewal restores, admin recover, purge', async () => {
  const boss = await signup('boss');
  await db.query("UPDATE users SET role='admin',is_admin=TRUE WHERE id=$1", [boss.id]);
  const frank = await signup('hank');
  const free = (await client().get('/api/subscriptions/plans')).body.plans.find(p => p.id === 'free');
  const sweep = async () => { const r = await boss.post('/api/admin/lifecycle/run'); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.summary; };
  const owned = async () => (await frank.get('/api/artifacts')).body.items;
  const events = async () => (await db.query('SELECT action FROM lifecycle_events WHERE user_id=$1', [frank.id])).rows.map(r => r.action);

  // On a paid plan: two more artifacts and one more live site than Free allows.
  await grantPlan(frank.id, 'creator');
  const ids = [];
  for (let i = 0; i <= free.artifacts + 1; i++) ids.push((await frank.post('/api/artifacts', { name: `F${i}`, type: 'web' })).body.id);
  const subs = [];
  for (let i = 0; i <= free.published; i++) {
    const sub = `hank${i}-${run}`.slice(0, 40);
    assert.equal((await frank.post(`/api/artifacts/${ids[i]}/publish`, { subdomain: sub })).status, 200);
    subs.push(sub);
  }
  assert.equal((await frank.patch(`/api/artifacts/${ids[0]}/keep`, { keep: true })).status, 200, 'oldest site marked keep');
  assert.equal((await bob.patch(`/api/artifacts/${ids[0]}/keep`, { keep: false })).status, 404, 'only the owner');

  // Plan ended yesterday: grace keeps everything working.
  await db.query("UPDATE subscriptions SET current_period_end=now()-interval '1 day' WHERE user_id=$1 AND status='active'", [frank.id]);
  let usage = (await frank.get('/api/usage')).body;
  assert.equal(usage.plan.id, 'creator');
  assert.equal(usage.lifecycle.inGrace, true);
  assert.ok(usage.lifecycle.graceEndsAt);
  await sweep();
  assert.equal((await site(`${subs[1]}.localhost`)).status, 200, 'still online during grace');

  // Grace over: the extra site goes offline (the "keep" one stays), archive is scheduled.
  await db.query("UPDATE subscriptions SET current_period_end=now()-interval '6 days' WHERE user_id=$1 AND status='active'", [frank.id]);
  await sweep();
  assert.equal((await site(`${subs[0]}.localhost`)).status, 200, 'kept site stays online');
  const offline = (await owned()).filter(a => a.offline_by_plan);
  assert.equal(offline.length, 1);
  const offlinePage = await site(`${offline[0].subdomain}.localhost`);
  assert.equal(offlinePage.status, 404);
  assert.match(offlinePage.body, /This site is offline/, 'animated offline page, not a generic 404');
  usage = (await frank.get('/api/usage')).body;
  assert.equal(usage.plan.id, 'free');
  assert.equal(usage.published.used, free.published);
  assert.equal(usage.lifecycle.offlineSites, 1);
  assert.ok(usage.lifecycle.archiveAt, 'archive date shown');
  const notices = (await db.query('SELECT kind FROM lifecycle_notices WHERE user_id=$1', [frank.id])).rows.map(r => r.kind);
  for (const k of ['grace_started', 'unpublished', 'archive_scheduled']) assert.ok(notices.includes(k), k);

  // 10 days later: the extra artifacts are archived and unreachable.
  await db.query("UPDATE users SET over_artifacts_since=now()-interval '11 days' WHERE id=$1", [frank.id]);
  await sweep();
  assert.equal((await owned()).length, free.artifacts);
  const { rows: arch } = await db.query('SELECT id FROM archived_artifacts WHERE user_id=$1', [frank.id]);
  assert.equal(arch.length, 2);
  assert.equal((await frank.get(`/api/artifacts/${arch[0].id}`)).status, 404);
  const { rows: archSubs } = await db.query('SELECT subdomain FROM archived_artifacts WHERE user_id=$1 AND subdomain IS NOT NULL', [frank.id]);
  if (archSubs[0]) assert.match((await site(`${archSubs[0].subdomain}.localhost`)).body, /has been archived/);
  assert.match((await site(`nobody-${run}.localhost`)).body, /Nothing here yet/);
  assert.equal((await frank.get('/api/usage')).body.lifecycle.archived.length, 2);
  assert.equal((await frank.get('/api/usage')).body.lifecycle.archiveAt, null, 'nothing left to archive');

  // Download all my work.
  const zip = await fetch(BASE + '/api/export/all.zip', { headers: { cookie: frank.cookie } });
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get('content-type'), 'application/zip');
  const buf = Buffer.from(await zip.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  assert.ok(buf.includes(Buffer.from('README.txt')));

  // Renewal restores the archived artifact and brings the offline site back.
  assert.equal((await boss.patch(`/api/subscriptions/admin/${frank.id}/grant`, { planId: 'creator' })).status, 200);
  assert.equal((await owned()).length, free.artifacts + 2);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM archived_artifacts WHERE user_id=$1', [frank.id])).rows[0].n, 0);
  for (const sub of subs) assert.equal((await site(`${sub}.localhost`)).status, 200, `${sub} back online`);
  assert.equal((await frank.get('/api/usage')).body.lifecycle.offlineSites, 0);

  // Expire again → archive 2 → admin recovers one (exempt from auto-archive) → the other is purged.
  await db.query("UPDATE subscriptions SET current_period_end=now()-interval '6 days' WHERE user_id=$1 AND status='active'", [frank.id]);
  await sweep();
  await db.query("UPDATE users SET over_artifacts_since=now()-interval '11 days' WHERE id=$1", [frank.id]);
  await sweep();
  const list = (await boss.get(`/api/admin/archive?q=${frank.username}`)).body.archived;
  assert.equal(list.length, 2);
  assert.equal((await frank.get('/api/admin/archive')).status, 403);
  assert.equal((await boss.post(`/api/admin/archive/${list[0].id}/recover`)).status, 200);
  assert.equal((await owned()).length, free.artifacts + 1);
  await db.query("UPDATE users SET over_artifacts_since=now()-interval '11 days' WHERE id=$1", [frank.id]);
  await sweep();
  assert.ok((await owned()).some(a => a.id === list[0].id), 'admin-recovered artifact is never auto-archived again');
  assert.equal((await frank.get('/api/usage')).body.lifecycle.archiveAt, null, 'no archive date when nothing can be archived');
  await db.query("UPDATE archived_artifacts SET purge_after=now()-interval '1 minute' WHERE user_id=$1", [frank.id]);
  const summary = await sweep();
  assert.ok(summary.purged >= 1);
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM archived_artifacts WHERE user_id=$1', [frank.id])).rows[0].n, 0);
  const log = await events();
  for (const a of ['archive_scheduled', 'unpublished', 'archived', 'restored', 'republished', 'purged']) assert.ok(log.includes(a), a);
  assert.equal((await boss.get('/api/admin/lifecycle/events?q=purged')).body.events.length >= 1, true);
});

test('help center: public guides, signed-in connection check, get_help over MCP, OpenRouter sign-in state', async () => {
  const pub = await fetch(BASE + '/api/help').then(r => r.json());
  assert.ok(pub.mcpUrl.endsWith('/mcp'));
  assert.deepEqual(pub.guides.map(g => g.id), ['claude', 'claude-code', 'chatgpt', 'other']);
  assert.ok(pub.faq.length >= 5 && pub.prompts.system.length > 100 && pub.prompts.starters.length >= 4);
  const narrowed = await fetch(BASE + '/api/help?topic=permission').then(r => r.json());
  assert.ok(narrowed.faq.some(f => f.id === 'permission'));

  assert.equal((await client().get('/api/help/check')).status, 401);
  const grace = await signup('grace');
  const check = await grace.get('/api/help/check');
  assert.equal(check.status, 200);
  const ids = check.body.checks.map(c => c.id);
  assert.ok(ids.includes('email') && ids.includes('connected') && ids.includes('limits'), ids.join());
  assert.equal(check.body.checks.find(c => c.id === 'connected').status, 'warn');
  assert.ok(!JSON.stringify(check.body).includes(PASSWORD));

  // A connection with read-only scopes can still call get_help; the check then lists the app.
  const app = await connectApp(grace, ['artifacts:read']);
  const listed = (await app.rpc('tools/list')).result.tools.map(t => t.name);
  assert.ok(listed.includes('get_help') && !listed.includes('create_artifact'));
  const help = await app.call('get_help', { topic: 'chatgpt' });
  assert.ok(!help.isError);
  assert.equal(help.data.guides[0].id, 'chatgpt');
  await app.call('get_usage', {});
  const after = (await grace.get('/api/help/check')).body.checks;
  assert.ok(after.some(c => c.id === `app-${app.clientId}` && c.status === 'pass'), JSON.stringify(after));
  assert.ok(after.some(c => c.id === `scopes-${app.clientId}`));

  // "Sign in with OpenRouter": PKCE S256 + per-user single-use state; other users can't finish it.
  const start = await grace.post('/api/ai/openrouter/start');
  assert.equal(start.status, 200);
  const url = new URL(start.body.url);
  assert.equal(url.origin + url.pathname, 'https://openrouter.ai/auth');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.match(url.searchParams.get('callback_url'), /\/ai\/openrouter\/callback$/);
  const state = url.searchParams.get('state');
  assert.match(state, /^[a-f0-9]{48}$/);
  const { rows } = await db.query('SELECT verifier FROM openrouter_oauth WHERE user_id=$1', [grace.id]);
  assert.equal(rows.length, 1);
  assert.notEqual(crypto.createHash('sha256').update(rows[0].verifier).digest('base64url'), state, 'verifier is never exposed');
  const stolen = await bob.post('/api/ai/openrouter/finish', { code: 'x', state });
  assert.equal(stolen.status, 409);
  assert.equal(rows.length, (await db.query('SELECT 1 FROM openrouter_oauth WHERE user_id=$1', [grace.id])).rows.length, "another user's attempt doesn't consume the state");
  assert.equal((await grace.post('/api/ai/openrouter/finish', { code: 'x', state: 'nothex' })).status, 400);
  assert.equal((await grace.post('/api/ai/openrouter/start', undefined, { authorization: `Bearer ${app.token}` })).status, 403);
});
