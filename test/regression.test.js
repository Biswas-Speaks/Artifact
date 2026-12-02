'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const inject = require('./inject');
const jwt = require('jsonwebtoken');

// No .env secrets, live DB, email, storage or payment calls in this suite.
process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET = 'test-secret-for-local-regressions-only';
process.env.RAZORPAY_KEY_ID = 'test-key';
process.env.RAZORPAY_KEY_SECRET = 'test-payment-secret';
process.env.KEY_ENCRYPTION_SECRET = Buffer.alloc(32, 7).toString('base64');
const C = require('../server/config');
const db = require('../server/db');
let ready = true;
let user = {};
let subscription;
let payment;
let activations = 0;
let capture = { id: 'pay-test', status: 'captured', order_id: 'order-test', amount: 1900, currency: 'INR' };
let watermark = { enabled: true, force_all: false, text: 'example.test' };
const uid = '11111111-1111-4111-8111-111111111111';
const future = new Date(Date.now() + 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();
db.isReady = () => ready;
db.q = async (sql, values) => {
  if (sql.includes('FROM watermark_settings')) return { rows: [watermark] };
  if (sql.includes('FROM payments')) return { rows: payment && (sql.includes('WHERE id=') || values.length === 1 || values[1] === payment.user_id) ? [payment] : [] };
  if (sql.includes('watermark_exempt FROM users')) return { rows: [user] };
  if (sql.includes('FROM users')) return { rows: [{ active: true, banned: false, ...user, id: uid }] };
  if (sql.includes('FROM subscriptions')) return { rows: subscription ? [subscription] : [] };
  if (sql.includes('INSERT INTO subscriptions')) {
    activations++;
    subscription = { id: 'sub-test', plan_id: values[1], current_period_end: values[2], status: 'active' };
    return { rows: [subscription] };
  }
  if (sql.startsWith('UPDATE payments')) { payment = { ...payment, status: 'paid', razorpay_payment_id: values[0], subscription_id: values[2] }; }
  if (sql.includes('COUNT(*)')) return { rows: [{ count: 0, n: 0 }] };
  if (sql.includes('SUM(')) return { rows: [{ total: 0 }] };
  return { rows: [], rowCount: 1 };
};
db.transaction = async fn => fn(db.q);
const { resolveEntitlements, getWatermark } = require('../server/entitlements');
const app = require('../server/app');
const originalFetch = global.fetch;
global.fetch = async () => ({ ok: true, json: async () => capture });
after(() => { global.fetch = originalFetch; });
async function request(path, body, method) {
  return inject(app, { path, method: method || (body ? 'POST' : 'GET'), body,
    headers: { cookie: 'sid=' + jwt.sign({ uid }, C.SECRET) },
  });
}
test('preserves existing free quotas and admin zero overrides', () => {
  assert.equal(resolveEntitlements({}, null).limits.artifacts, C.MAX_ARTIFACTS_PER_USER);
  assert.equal(resolveEntitlements({ max_artifacts: 0 }, null).limits.artifacts, 0);
});
test('paid plans expire consistently and cancellation defeats stale user fields', () => {
  assert.equal(resolveEntitlements({}, { status: 'active', plan_id: 'creator', current_period_end: future }).limits.artifacts, 12);
  const stale = { plan_id: 'creator', subscription_expires: future };
  assert.equal(resolveEntitlements(stale, { status: 'cancelled', plan_id: 'creator', current_period_end: future }).active, false);
  // Ran out yesterday: still working in the 5-day grace period.
  const grace = resolveEntitlements({}, { status: 'active', plan_id: 'creator', current_period_end: past });
  assert.equal(grace.planId, 'creator');
  assert.equal(grace.inGrace, true);
  assert.ok(new Date(grace.graceEndsAt) > new Date());
  // Ran out 6 days ago: grace is over.
  const longAgo = new Date(Date.now() - 6 * 86_400_000).toISOString();
  assert.equal(resolveEntitlements({}, { status: 'active', plan_id: 'creator', current_period_end: longAgo }).planId, 'free');
  // Cancelled plans get no grace.
  assert.equal(resolveEntitlements({}, { status: 'cancelled', plan_id: 'creator', current_period_end: past }).active, false);
});
test('watermark force overrides exemption; active plans remove ordinary watermarks', async () => {
  user = { watermark_exempt: true }; watermark.force_all = true;
  assert.equal((await getWatermark(uid)).watermark, true);
  watermark.force_all = false; user = {};
  subscription = { status: 'active', plan_id: 'creator', current_period_end: future };
  assert.equal((await getWatermark(uid)).watermark, false);
  subscription = undefined;
  assert.equal((await getWatermark(uid)).watermark, true);
});
test('new API routers are reachable before generic catch-all', async () => {
  ready = false;
  assert.equal((await request('/api/subscriptions/plans')).status, 200);
  assert.equal((await request('/api/diagrams/quota')).status, 503);
  ready = true;
  assert.equal((await request('/api/diagrams/quota')).status, 200);
  assert.equal((await request('/api/not-a-route')).status, 404);
});
test('payment cannot change plan, cross users, use invalid signatures or replay activation', async () => {
  payment = { id: 'payment-row', user_id: uid, plan_id: 'nano', amount: 1900, currency: 'INR', status: 'created', razorpay_order_id: 'order-test' };
  const payload = { razorpay_order_id: 'order-test', razorpay_payment_id: 'pay-test', planId: 'nano',
    razorpay_signature: crypto.createHmac('sha256', C.RAZORPAY_KEY_SECRET).update('order-test|pay-test').digest('hex') };
  assert.equal((await request('/api/subscriptions/verify-payment', { ...payload, planId: 'business' })).status, 404);
  payment.user_id = 'another-user';
  assert.equal((await request('/api/subscriptions/verify-payment', payload)).status, 404);
  payment.user_id = uid;
  assert.equal((await request('/api/subscriptions/verify-payment', { ...payload, razorpay_signature: 'invalid' })).status, 402);
  capture.status = 'authorized';
  assert.equal((await request('/api/subscriptions/verify-payment', payload)).status, 402);
  capture.status = 'captured'; capture.amount = 100;
  assert.equal((await request('/api/subscriptions/verify-payment', payload)).status, 402);
  capture.amount = 1900;
  assert.equal((await request('/api/subscriptions/verify-payment', payload)).status, 200);
  assert.equal((await request('/api/subscriptions/verify-payment', payload)).status, 200);
  assert.equal(activations, 1);
});
test('BYOK key encryption detects tampering', () => {
  const { encryptKey, decryptKey } = require('../server/ai/encrypt');
  const encrypted = encryptKey('test-provider-key');
  assert.equal(decryptKey(encrypted), 'test-provider-key');
  assert.throws(() => decryptKey({ ...encrypted, tag: '00'.repeat(16) }));
});
