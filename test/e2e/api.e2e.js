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
  assert.deepEqual(r.result.tools.map(t => t.name).sort(), ['get_notebook', 'get_workspace', 'list_notebooks']);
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
