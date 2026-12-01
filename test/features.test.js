'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const inject = require('./inject');
process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET = 'feature-tests-only-not-a-real-secret';
process.env.KEY_ENCRYPTION_SECRET = Buffer.alloc(32, 2).toString('base64');
process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook-test-secret';
const C = require('../server/config');
const db = require('../server/db');
const uid = '11111111-1111-4111-8111-111111111111';
const aid = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';
const cid = '44444444-4444-4444-8444-444444444444';
let active = true, banned = false, admin = false, role = 'owner';
let statements = [], commentArtifact = other, parentArtifact = other;
let deleted = false, capturedPayment, subscription, activations = 0;
let failCommit = false, failWrite = false;
let custom = null;
db.isReady = () => true;
db.q = async (sql, args = []) => {
  statements.push({ sql, args });
  if (custom) { const result = await custom(sql, args); if (result) return result; }
  if (sql.includes('FROM payments')) return { rows: capturedPayment ? [capturedPayment] : [] };
  if (sql.includes('FROM subscriptions')) return { rows: subscription ? [subscription] : [] };
  if (sql.includes('INSERT INTO subscriptions')) {
    activations++; subscription = { id: 'subscription-1', plan_id: args[1], current_period_end: args[2] }; return { rows: [subscription] };
  }
  if (sql.startsWith('UPDATE payments')) { capturedPayment.status = 'paid'; capturedPayment.razorpay_payment_id = args[0]; capturedPayment.subscription_id = args[2]; }
  if (sql.includes('FROM users')) return { rows: [{ id: uid, active, banned, is_admin: admin, max_artifacts: 5, max_published: 3 }] };
  if (sql.includes('FROM watermark_settings')) return { rows: [{ enabled: true, text: 'test', force_all: false }] };
  if (sql.includes('FROM artifacts a LEFT JOIN')) return { rows: role ? [{ user_id: role === 'owner' ? uid : other, access_role: role }] : [] };
  if (sql.includes('COUNT(*)')) return { rows: [{ n: 0, total: 0, published: 0 }] };
  if (sql.includes('FROM artifacts')) return { rows: [{ id: aid, user_id: uid, status: 'draft', pages: [{ n: 'index.html', h: '' }], css: '', js: '' }] };
  if (sql.includes('SELECT user_id FROM artifact_comments')) return { rows: args[1] === commentArtifact ? [{ user_id: other }] : [] };
  if (sql.includes('SELECT id FROM artifact_comments')) return { rows: args[1] === parentArtifact ? [{ id: cid }] : [] };
  if (sql.includes('DELETE FROM artifact_comments')) deleted = true;
  if (sql.includes('INSERT INTO artifacts')) return { rows: [{ id: aid }] };
  if (sql.startsWith('UPDATE artifacts') && failWrite) throw new Error('simulated database write failure');
  return { rows: [], rowCount: 1 };
};
db.transaction = async fn => {
  const result = await fn(db.q);
  if (failCommit) throw new Error('simulated commit failure');
  return result;
};
const app = require('../server/app');
const headers = () => ({ cookie: 'sid=' + jwt.sign({ uid }, C.SECRET) });
const request = (path, method = 'GET', body) => inject(app, { path, method, body, headers: headers() });
const originalFetch = global.fetch;
after(() => { global.fetch = originalFetch; });

test('ban/deactivation invalidates an already issued JWT across all protected routers', async () => {
  for (const path of ['/api/artifacts', '/api/diagrams', '/api/subscriptions/current', `/diagrams/${aid}/editor`]) {
    active = false;
    assert.ok([401, 302].includes((await request(path)).status));
    active = true; banned = true;
    assert.ok([401, 302].includes((await request(path)).status));
    banned = false;
  }
});

test('watermark routes are reachable and admin-only', async () => {
  admin = false; assert.equal((await request('/api/admin/watermark')).status, 403);
  admin = true; assert.equal((await request('/api/admin/watermark')).status, 200);
  assert.equal((await request('/api/admin/watermark', 'PATCH', { text: 'New', enabled: false })).status, 200);
  admin = false;
});

test('comment deletion binds comment to artifact even when caller owns another artifact', async () => {
  deleted = false; commentArtifact = other;
  assert.equal((await request(`/api/artifacts/${aid}/comments/${cid}`, 'DELETE')).status, 404);
  assert.equal(deleted, false);
  commentArtifact = aid;
  assert.equal((await request(`/api/artifacts/${aid}/comments/${cid}`, 'DELETE')).status, 200);
  assert.equal(deleted, true);
});

test('reply parents must belong to the same artifact and bodies are bounded', async () => {
  parentArtifact = other;
  assert.equal((await request(`/api/artifacts/${aid}/comments`, 'POST', { body: 'Reply', parent_id: cid })).status, 400);
  parentArtifact = aid;
  assert.equal((await request(`/api/artifacts/${aid}/comments`, 'POST', { body: 'Reply', parent_id: cid })).status, 201);
  assert.equal((await request(`/api/artifacts/${aid}/comments`, 'POST', { body: 'x'.repeat(10001) })).status, 400);
});

test('artifact reads and writes honor owner/editor/viewer permissions', async () => {
  const draft = { name: 'Example', pages: [{ n: 'index.html', h: '<p>Hello</p>' }], css: '', js: '' };
  for (const r of ['owner', 'editor', 'viewer']) {
    role = r;
    const read = await request(`/api/artifacts/${aid}`);
    assert.equal(read.status, 200); assert.equal(read.body.access_role, r);
    assert.equal((await request(`/api/artifacts/${aid}`, 'PUT', draft)).status, r === 'viewer' ? 403 : 200);
    if (r !== 'owner') assert.equal((await request(`/api/artifacts/${aid}`, 'DELETE')).status, 403);
  }
  role = null; assert.equal((await request(`/api/artifacts/${aid}`)).status, 404); role = 'owner';
  assert.equal((await request(`/api/artifacts/${aid}`, 'PUT', { ...draft, pages: [{ n: 'page2', h: '' }] })).status, 400);
  assert.equal((await request(`/api/artifacts/${aid}`, 'PUT', { ...draft, pages: [draft.pages[0], draft.pages[0]] })).status, 400);
});

test('transfer uses transaction query callback and does not report failed writes as success', async () => {
  custom = (sql) => sql.includes('LOWER(email)') ? { rows: [{ id: other }] } : null;
  statements = [];
  assert.equal((await request(`/api/artifacts/${aid}/transfer`, 'POST', { identifier: 'recipient' })).status, 200);
  assert.ok(statements.some(s => s.sql.includes('ORDER BY id FOR UPDATE')));
  assert.ok(statements.some(s => s.sql.includes('INSERT INTO artifact_collaborators')));
  failWrite = true;
  assert.equal((await request(`/api/artifacts/${aid}/transfer`, 'POST', { identifier: 'recipient' })).status, 500);
  failWrite = false; custom = null;
});

test('quota writes respond only after a successful commit', async () => {
  failCommit = true;
  assert.equal((await request('/api/artifacts', 'POST', { name: 'Example', type: 'web' })).status, 500);
  failCommit = false;
  assert.equal((await request('/api/artifacts', 'POST', { name: 'Example', type: 'web' })).status, 200);
});

test('library validates admin writes and refuses public draft management', async () => {
  assert.equal((await request('/api/admin/library')).status, 403);
  admin = true;
  assert.equal((await request('/api/admin/library')).status, 200);
  assert.equal((await request('/api/library', 'POST', { title: 'bad' })).status, 400);
  admin = false;
});

test('signup rejects missing/invalid configured Turnstile tokens before creating users', async () => {
  const oldSecret = C.TURNSTILE_SECRET, oldSiteKey = C.TURNSTILE_SITE_KEY;
  C.TURNSTILE_SECRET = 'test'; C.TURNSTILE_SITE_KEY = 'test';
  statements = [];
  assert.equal((await request('/api/auth/signup', 'POST', {})).status, 400);
  global.fetch = async () => ({ json: async () => ({ success: false }) });
  assert.equal((await request('/api/auth/signup', 'POST', { turnstileToken: 'invalid' })).status, 400);
  assert.equal(statements.some(s => s.sql.includes('INSERT INTO users')), false);
  C.TURNSTILE_SECRET = oldSecret; C.TURNSTILE_SITE_KEY = oldSiteKey;
});

test('raw signed webhook recovers payment once, rejects tampering and replay never extends access', async () => {
  capturedPayment = { id: 'order-row', user_id: uid, plan_id: 'nano', razorpay_order_id: 'order-1', amount: 1900, currency: 'INR', status: 'created' };
  const event = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'payment-1', order_id: 'order-1', status: 'captured', amount: 1900, currency: 'INR' } } } });
  const signature = crypto.createHmac('sha256', C.RAZORPAY_WEBHOOK_SECRET).update(event).digest('hex');
  const send = body => inject(app, { path: '/api/subscriptions/webhook', method: 'POST', body, headers: { 'x-razorpay-signature': signature } });
  assert.equal((await send(event + ' ')).status, 400);
  assert.equal((await send(event)).status, 200);
  const expiry = subscription.current_period_end;
  assert.equal((await send(event)).status, 200);
  assert.equal(activations, 1); assert.equal(subscription.current_period_end, expiry);
});
