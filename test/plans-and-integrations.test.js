'use strict';
/**
 * Plan quotas/rules, pricing API, API-token scopes, CSRF origin guard,
 * Markdown safety, MCP adapter and notebook naming. No database or network.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const inject = require('./inject');

process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET = 'plan-tests-only-not-a-real-secret';
process.env.KEY_ENCRYPTION_SECRET = Buffer.alloc(32, 3).toString('base64');
process.env.MAX_ARTIFACTS_PER_USER = '20'; // a generous free tier, like the sample .env
process.env.SITE_URL = 'https://biswa.example';
process.env.BASE_DOMAIN = 'biswa.example';

const C = require('../server/config');
const db = require('../server/db');
db.isReady = () => true;
db.q = async () => ({ rows: [], rowCount: 0 });
const { resolveEntitlements } = require('../server/entitlements');
const { requiredScope } = require('../server/services/api-tokens');
const { sameOriginOnly } = require('../server/middleware/same-origin');
const { randomName, noteSlug } = require('../server/routes/notes');
const { handle } = require('../scripts/mcp-server');
const app = require('../server/app');

const future = new Date(Date.now() + 86_400_000).toISOString();
const paid = (plan_id) => ({ status: 'active', plan_id, current_period_end: future });

// ── Plans ───────────────────────────────────────────────────────────────────

test('every plan defines every quota and rule as a non-negative number', () => {
  for (const plan of C.PLANS) {
    for (const key of C.QUOTA_KEYS) {
      assert.ok(Number.isFinite(plan[key]) && plan[key] >= 0, `${plan.id}.${key}`);
    }
    assert.equal(typeof plan.passwordSharing, 'boolean');
  }
  assert.equal(C.PLAN_BY_ID.free.artifacts, 20, 'free plan follows the environment');
});

test('paid plans are never below the free tier and published never exceeds artifacts', () => {
  for (const plan of C.PLANS.filter(p => p.id !== 'free')) {
    const { limits } = resolveEntitlements({}, paid(plan.id));
    for (const key of C.QUOTA_KEYS) {
      if (key === 'published') continue;
      assert.ok(limits[key] >= C.PLAN_BY_ID.free[key], `${plan.id}.${key} below free`);
    }
    assert.ok(limits.published <= limits.artifacts);
  }
  // Nano declares 2 artifacts but the customised free tier gives 20.
  assert.equal(resolveEntitlements({}, paid('nano')).limits.artifacts, 20);
});

test('admin overrides (including 0) beat plan values; null falls back to the plan', () => {
  const user = { max_artifacts: 0, max_file_mb: 7, max_images: null };
  const { limits } = resolveEntitlements(user, paid('business'));
  assert.equal(limits.artifacts, 0);
  assert.equal(limits.published, 0, 'published is clamped to artifacts');
  assert.equal(limits.fileMB, 7);
  assert.equal(limits.images, C.PLAN_BY_ID.business.images);
});

test('plan rules scale with the plan and gate paid-only features', () => {
  const free = resolveEntitlements({}, null);
  const creator = resolveEntitlements({}, paid('creator'));
  assert.equal(free.passwordSharing, false);
  assert.equal(creator.passwordSharing, true);
  for (const key of ['artifactKB', 'collaborators', 'notebooks', 'apiTokens', 'aiPerDay']) {
    assert.ok(creator.limits[key] >= free.limits[key], key);
  }
  const expired = resolveEntitlements({}, { ...paid('creator'), current_period_end: new Date(0).toISOString() });
  assert.equal(expired.planId, 'free');
  assert.equal(expired.passwordSharing, false);
});

test('pricing API shows effective limits for every rule', async () => {
  const res = await inject(app, { path: '/api/subscriptions/plans' });
  assert.equal(res.status, 200);
  const nano = res.body.plans.find(p => p.id === 'nano');
  assert.equal(nano.artifacts, 20);
  for (const key of C.QUOTA_KEYS) assert.equal(typeof nano[key], 'number', key);
  assert.equal(res.body.plans.find(p => p.id === 'free').passwordSharing, false);
});

// ── API tokens ──────────────────────────────────────────────────────────────

test('API token scopes allow only artifact/notebook routes', () => {
  const id = '22222222-2222-4222-8222-222222222222';
  assert.equal(requiredScope('GET', '/api/artifacts'), 'artifacts:read');
  assert.equal(requiredScope('PUT', `/api/artifacts/${id}`), 'artifacts:write');
  assert.equal(requiredScope('POST', `/api/artifacts/${id}/publish`), 'artifacts:publish');
  assert.equal(requiredScope('POST', `/api/notes/notebooks/${id}/publish`), 'notes:publish');
  assert.equal(requiredScope('PATCH', '/api/notes/workspace'), 'notes:write');
  for (const [method, p] of [['GET', '/api/secrets'], ['GET', '/api/tokens'], ['PUT', '/api/settings/password'],
    ['GET', '/api/admin/users'], ['PUT', '/api/ai/settings'], ['POST', '/api/subscriptions/create-order']]) {
    assert.equal(requiredScope(method, p), null, `${method} ${p} must be unreachable with a token`);
  }
});

test('malformed bearer tokens are rejected without a database lookup', async () => {
  const res = await inject(app, { path: '/api/artifacts', headers: { authorization: 'Bearer not-a-token' } });
  assert.equal(res.status, 401);
});

// ── CSRF origin guard ───────────────────────────────────────────────────────

function runGuard({ method = 'POST', origin, authorization, path: p = '/artifacts' }) {
  let status = 200;
  const req = { method, path: p, headers: { origin, authorization }, protocol: 'https', get: () => 'biswa.example' };
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  let passed = false;
  sameOriginOnly(req, res, () => { passed = true; });
  return passed ? 200 : status;
}

test('cookie writes from artifact subdomains are blocked; same-origin and token calls pass', () => {
  assert.equal(runGuard({ origin: 'https://evil.biswa.example' }), 403);
  assert.equal(runGuard({ origin: 'https://attacker.test' }), 403);
  assert.equal(runGuard({ origin: 'https://biswa.example' }), 200);
  assert.equal(runGuard({ origin: undefined }), 200, 'non-browser clients send no Origin');
  assert.equal(runGuard({ method: 'GET', origin: 'https://evil.biswa.example' }), 200);
  assert.equal(runGuard({ origin: 'https://evil.biswa.example', authorization: 'Bearer biswa_x' }), 200);
  assert.equal(runGuard({ origin: 'https://razorpay.test', path: '/subscriptions/webhook' }), 200);
});

// ── Markdown ────────────────────────────────────────────────────────────────

test('Markdown renderer escapes HTML and only links to safe URLs', async () => {
  const { renderMarkdown } = await import(pathToFileURL(path.join(__dirname, '../shared/markdown.mjs')).href);
  const out = renderMarkdown([
    '<script>alert(1)</script>', '[a](javascript:alert(1))', '[b](//evil.test)', '[c](data:text/html,x)',
    '> <img src=x onerror=alert(1)>', '```\n</code><script>x</script>\n```', '[ok](https://example.com/?a=1&b=2)',
  ].join('\n\n'));
  assert.doesNotMatch(out, /<script|<img|javascript:|data:text|href="\/\/evil/i);
  assert.match(out, /<a href="https:\/\/example\.com\/\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer nofollow">ok<\/a>/);
  assert.match(renderMarkdown('# Title\n\n- [x] done\n1. one'), /<h1>Title<\/h1>[\s\S]*checked[\s\S]*<ol><li>one<\/li><\/ol>/);
});

// ── MCP adapter ─────────────────────────────────────────────────────────────

test('MCP adapter initialises, lists tools and validates calls before any network I/O', async () => {
  const tokenEnv = { BISWA_API_TOKEN: 'biswa_' + 'c'.repeat(64), BISWA_CREDENTIALS_FILE: '/nonexistent/biswa-test.json' };
  const init = await handle({ method: 'initialize' }, tokenEnv);
  assert.equal(init.protocolVersion, '2025-06-18');
  const { tools } = await handle({ method: 'tools/list' }, tokenEnv);
  assert.ok(tools.length > 0 && tools.every(t => t.name && t.inputSchema && !t.path && !t.method));
  await assert.rejects(handle({ method: 'resources/list' }), /Method not found/);
  await assert.rejects(handle({ method: 'tools/call', params: { name: 'nope' } }), /Unknown tool/);

  let fetched = 0;
  const fetcher = async () => { fetched++; return { ok: true, json: async () => ({}) }; };
  const env = { BISWA_API_URL: 'https://biswa.example', BISWA_API_TOKEN: 'biswa_' + 'a'.repeat(64) };
  const withId = tools.find(t => t.inputSchema.required.includes('id'));
  const bad = await handle({ method: 'tools/call', params: { name: withId.name, arguments: { id: '../../admin' } } }, env, fetcher);
  assert.equal(bad.isError, true);
  const insecure = await handle({ method: 'tools/call', params: { name: tools[0].name, arguments: {} } },
    { ...env, BISWA_API_URL: 'http://evil.test' }, fetcher);
  assert.equal(insecure.isError, true);
  assert.equal(fetched, 0);
});

test('MCP adapter sends the bearer token to the configured origin only', async () => {
  const { tools } = await handle({ method: 'tools/list' }, { BISWA_API_TOKEN: 'biswa_' + 'd'.repeat(64) });
  const list = tools.find(t => !t.inputSchema.required.length);
  let seen;
  const fetcher = async (url, init) => { seen = { url: String(url), auth: init.headers.Authorization, redirect: init.redirect }; return { ok: true, json: async () => ({ items: [] }) }; };
  const token = 'biswa_' + 'b'.repeat(64);
  const result = await handle({ method: 'tools/call', params: { name: list.name, arguments: {} } },
    { BISWA_API_URL: 'https://biswa.example', BISWA_API_TOKEN: token }, fetcher);
  assert.equal(result.isError, false);
  assert.ok(seen.url.startsWith('https://biswa.example/api/'));
  assert.equal(seen.auth, `Bearer ${token}`);
  assert.equal(seen.redirect, 'error');
});

// ── Notebook naming ─────────────────────────────────────────────────────────

test('generated workspace names are valid subdomains and notebook slugs are strict', () => {
  const { validateSubdomain } = require('../server/names');
  for (let i = 0; i < 50; i++) {
    const name = randomName();
    assert.match(name, /^[a-z]+-[a-z]+-[0-9a-f]{6}$/);
    assert.equal(validateSubdomain(name).ok, true, name);
  }
  assert.equal(validateSubdomain('ab--cd').ok, false);
  assert.equal(validateSubdomain('xn--abc').ok, false);
  assert.equal(noteSlug('project-notes'), true);
  for (const bad of ['Project', '-x', 'x-', 'a--b', '../x', 'a b', 'x'.repeat(81), 42]) assert.equal(noteSlug(bad), false, String(bad));
});

// ── OAuth ───────────────────────────────────────────────────────────────────

test('OAuth client registration is validated and scopes are restricted', () => {
  const { loadClients, parseScopes } = require('../server/routes/oauth');
  const ok = loadClients(JSON.stringify([{ id: 'chatgpt', secret: 'x'.repeat(32), redirect_uris: ['https://chatgpt.com/aip/g-1/oauth/callback'] }]));
  assert.equal(ok.get('chatgpt').redirectUris.length, 1);
  assert.throws(() => loadClients('{'), /JSON array/);
  assert.throws(() => loadClients(JSON.stringify([{ id: 'a1', secret: 'short', redirect_uris: ['https://x.test/cb'] }])), /secret/);
  assert.throws(() => loadClients(JSON.stringify([{ id: 'a1', secret: 'x'.repeat(32), redirect_uris: ['http://evil.test/cb'] }])), /https/);
  assert.deepEqual(parseScopes(''), ['artifacts:read', 'artifacts:write', 'notes:read', 'notes:write', 'diagrams:read', 'diagrams:write']);
  assert.deepEqual(parseScopes('notes:read notes:write'), ['notes:read', 'notes:write']);
  assert.throws(() => parseScopes('admin'), /invalid_scope/);
});

test('OAuth metadata and token endpoint reject unauthenticated clients', async () => {
  const meta = await inject(app, { path: '/.well-known/oauth-authorization-server' });
  assert.equal(meta.body.token_endpoint, 'https://biswa.example/oauth/token');
  const token = await inject(app, { path: '/oauth/token', method: 'POST', body: { grant_type: 'authorization_code', code: 'x', client_id: 'nope', client_secret: 'y' } });
  assert.equal(token.status, 401);
  assert.equal(token.body.error, 'invalid_client');
});

// ── Hosted MCP server ───────────────────────────────────────────────────────

test('every token-reachable endpoint is a documented tool with exactly one scope', () => {
  const { tools, SCOPES, scopeFor } = require('../server/services/integration-schema');
  const id = '22222222-2222-4222-8222-222222222222';
  const PUBLIC_TOOLS = ['get_help']; // read-only public help, no user data
  for (const t of tools) {
    if (PUBLIC_TOOLS.includes(t.name)) { assert.equal(t.scope, null); assert.equal(t.method, 'GET'); continue; }
    assert.ok(SCOPES[t.scope], `${t.name} has unknown scope ${t.scope}`);
    assert.equal(scopeFor(t.method, t.path.replace('{id}', id)), t.scope, t.name);
  }
  for (const [m, p] of [['GET', '/api/secrets'], ['GET', '/api/connections'], ['GET', '/api/tokens'], ['GET', '/api/diagrams/quota'],
    ['GET', `/api/artifacts/${id}/versions`], ['POST', `/api/artifacts/${id}/ai`], ['POST', `/api/artifacts/${id}/transfer`],
    ['GET', '/api/admin/users'], ['GET', '/api/subscriptions/current'], ['GET', `/api/artifacts/${id}/../../secrets`]]) {
    assert.equal(requiredScope(m, p), null, `${m} ${p} must not be reachable with a token`);
  }
});

test('MCP: protocol negotiation, scope-filtered tools and argument validation', async () => {
  const { handleMessage, validateArgs } = require('../server/routes/mcp');
  const { tools } = require('../server/services/integration-schema');
  const auth = { userId: 'u', scopes: ['notes:read', 'notes:write'], token: 'biswa_' + 'a'.repeat(64) };
  const init = await handleMessage(app, auth, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(init.result.protocolVersion, '2024-11-05');
  const future = await handleMessage(app, auth, { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } });
  assert.equal(future.result.protocolVersion, '2025-06-18');
  assert.equal(await handleMessage(app, auth, { jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const listed = (await handleMessage(app, auth, { jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools.map(t => t.name);
  assert.ok(listed.includes('update_notebook') && !listed.some(n => /artifact|diagram/.test(n)));
  const denied = (await handleMessage(app, auth, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_artifacts', arguments: {} } })).result;
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /artifacts:read/);
  assert.equal((await handleMessage(app, auth, { jsonrpc: '2.0', id: 5, method: 'nope' })).error.code, -32601);
  const get = tools.find(t => t.name === 'get_notebook');
  assert.match(validateArgs(get, { id: '../../secrets' }), /UUID/);
  assert.match(validateArgs(get, {}), /Missing/);
  assert.match(validateArgs(get, { id: '22222222-2222-4222-8222-222222222222', extra: 1 }), /Unknown/);
  assert.equal(validateArgs(get, { id: '22222222-2222-4222-8222-222222222222' }), null);
});

test('MCP endpoint requires a bearer token and advertises OAuth discovery', async () => {
  const res = await inject(app, { path: '/mcp', method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'initialize' } });
  assert.equal(res.status, 401);
  assert.match(res.headers['www-authenticate'], /resource_metadata="https:\/\/biswa\.example\/\.well-known\/oauth-protected-resource\/mcp"/);
  const prm = await inject(app, { path: '/.well-known/oauth-protected-resource/mcp' });
  assert.equal(prm.body.resource, 'https://biswa.example/mcp');
  assert.equal((await inject(app, { path: '/mcp' })).status, 405);
});

test('stdio adapter: sign-in link, automatic token capture, then full tool list', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { handle: h, state } = require('../scripts/mcp-server');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'biswa-cred-')), 'credentials.json');
  const env = { BISWA_API_URL: 'https://biswa.example', BISWA_CREDENTIALS_FILE: file };
  let polls = 0;
  const fetcher = async (url, init) => {
    const u = String(url), body = new URLSearchParams(init.body);
    if (u.endsWith('/oauth/device_authorization')) {
      assert.equal(body.get('client_id'), 'biswa-cli');
      return { status: 200, json: async () => ({ device_code: 'biswad_' + 'e'.repeat(64), user_code: 'ABCD-EFGH',
        verification_uri_complete: 'https://biswa.example/device?code=ABCD-EFGH', interval: 0.01, expires_in: 5 }) };
    }
    if (u.endsWith('/oauth/token')) {
      polls++;
      return polls < 2 ? { status: 400, json: async () => ({ error: 'authorization_pending' }) }
        : { status: 200, json: async () => ({ access_token: 'biswa_' + 'f'.repeat(64), refresh_token: 'biswar_' + 'f'.repeat(64), expires_in: 2592000, scope: 'notes:read' }) };
    }
    throw new Error('unexpected ' + u);
  };
  const notifications = [];
  state.notify = m => notifications.push(m);
  const before = (await h({ method: 'tools/list' }, env, fetcher)).tools.map(t => t.name);
  assert.deepEqual(before, ['sign_in', 'check_sign_in'], 'only sign-in tools before connecting');
  const blocked = await h({ method: 'tools/call', params: { name: 'list_notebooks', arguments: {} } }, env, fetcher);
  assert.match(blocked.content[0].text, /sign_in/);
  const link = await h({ method: 'tools/call', params: { name: 'sign_in', arguments: {} } }, env, fetcher);
  assert.match(link.content[0].text, /https:\/\/biswa\.example\/device\?code=ABCD-EFGH/);
  for (let i = 0; i < 100 && !notifications.length; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(notifications[0]?.method, 'notifications/tools/list_changed', 'client is told the tool list changed');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.access_token, 'biswa_' + 'f'.repeat(64));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'credentials are private to the user');
  const after = (await h({ method: 'tools/list' }, env, fetcher)).tools.map(t => t.name);
  assert.ok(after.includes('create_diagram') && !after.includes('sign_in'));
});

test('diagram schema: validates shapes/icons/links, converts old diagrams, precise errors', () => {
  const { normalizeDiagram } = require('../server/services/diagram-schema');
  const ok = normalizeDiagram({ nodes: [{ id: 'a', shape: 'icon', icon: 'router', label: 'R', x: 0, y: 0 }, { id: 'b', label: 'B', x: 200, y: 0 }],
    edges: [{ id: 'e', from: 'a', to: 'b', label: '1 Gbps' }] });
  assert.equal(ok.version, 2);
  assert.equal(ok.nodes[1].shape, 'rounded');
  assert.equal(ok.edges[0].routing, 'orthogonal');
  const legacy = normalizeDiagram({ nodes: [{ id: 'c', icon: '📷', label: 'Cam', kind: 'CCTV', x: 1, y: 2 }, { id: 'n', icon: '🗄️', label: 'NVR' }],
    edges: [{ id: 'l', s: 'c', t: 'n', bw: '100 Mbps' }] });
  assert.deepEqual(legacy.nodes.map(n => n.icon), ['camera', 'recorder']);
  assert.equal(legacy.edges[0].label, '100 Mbps');
  for (const [bad, msg] of [
    [{ nodes: [{ id: 'a', shape: 'icon', icon: 'toaster' }] }, /nodes\[0\]\.icon must be one of: .*router/],
    [{ nodes: [{ id: 'a', shape: 'blob' }] }, /nodes\[0\]\.shape must be one of/],
    [{ nodes: [{ id: 'a' }], edges: [{ id: 'e', from: 'a', to: 'missing' }] }, /edges\[0\]\.to must be the id of a node/],
    [{ nodes: [{ id: 'a', fill: 'red' }] }, /hex colour/],
    [{ nodes: [{ id: 'a' }, { id: 'a' }] }, /duplicated/],
    [{ nodes: [{ id: 'a', meta: { url: 'javascript:alert(1)' } }] }, /http/],
  ]) assert.throws(() => normalizeDiagram(bad), msg);
});
