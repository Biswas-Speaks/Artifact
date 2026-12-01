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
  assert.equal(over.status, 400);
  assert.match(over.body.error, /limit/i);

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
  assert.deepEqual((await dan.get(`/api/diagrams/${id}`)).body.data, { nodes: [{ id: 'a' }], edges: [] });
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
  assert.equal((await editor.del(`/api/library/${draft.body.post.id}`)).status, 200);
});
