/**
 * server/subscriptions.js
 * Subscription + Razorpay payment gateway API routes.
 *
 * Routes (all require auth unless noted):
 *   GET    /plans               — list all subscription plans (public)
 *   GET    /current             — current user's subscription + usage
 *   POST   /create-order        — create a Razorpay order for a plan
 *   POST   /verify-payment      — verify Razorpay payment signature
 *   POST   /cancel              — cancel active subscription
 *
 * Admin routes (require admin):
 *   GET    /admin/all            — list all subscriptions
 *   PATCH  /admin/:userId/grant  — grant a plan to a user (no payment)
 *   PATCH  /admin/:userId/revoke — revoke a user's subscription
 */

'use strict';

const express  = require('express');
const { activateCaptured, gatewayGet, validSignature } = require('./services/payments');
const { q, isReady, transaction } = require('./db');
const { getEntitlements } = require('./entitlements');
const C        = require('./config');

const router = express.Router();

// ── Helpers ──────────────────────────────────────────────────────────────

const wrap       = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const badRequest = (res, msg, code = 400) => res.status(code).json({ error: msg });

const requireDB = (_req, res, next) => {
  if (isReady()) return next();
  res.status(503).json({ error: 'Database not ready yet.' });
};

const { requireAuth } = require('./middleware/auth');

const requireAdmin = wrap(async (req, res, next) => {
  const { rows } = await q('SELECT is_admin FROM users WHERE id=$1', [req.uid]);
  if (!rows[0]?.is_admin) return badRequest(res, 'Admin only', 403);
  next();
});

const UUID_RE = /^[0-9a-f-]{36}$/i;

// ── Razorpay REST API helpers ─────────────────────────────────────────────

/**
 * Create a Razorpay order via their REST API.
 * @param {number} amountInPaise
 * @returns {Promise<{id: string, amount: number, currency: string}>}
 */
async function createRazorpayOrder(amountInPaise) {
  const auth = Buffer.from(`${C.RAZORPAY_KEY_ID}:${C.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      'Authorization': `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountInPaise,
      currency: 'INR',
      notes: { source: 'biswa-artifacts' },
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    console.error('[razorpay] order creation failed:', res.status, body);
    throw new Error('Failed to create payment order. Please try again.');
  }
  return res.json();
}

/**
 * Verify the Razorpay payment signature.
 * @param {string} orderId
 * @param {string} paymentId
 * @param {string} signature
 * @returns {boolean}
 */
function verifyRazorpaySignature(orderId, paymentId, signature) {
  return validSignature(`${orderId}|${paymentId}`, signature, C.RAZORPAY_KEY_SECRET);
}

// ── Public routes ─────────────────────────────────────────────────────────

/**
 * GET /plans — list all subscription plans (public, no auth needed).
 */
router.get('/plans', (req, res) => {
  // Paid plans are never below the free tier (see entitlements.js), so show
  // the effective limit a buyer will actually receive.
  const free = C.PLAN_BY_ID.free;
  const effective = (p, key) => (p.id === 'free' ? p[key] : Math.max(p[key], free[key]));
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ plans: C.PLANS.map(p => ({
    id: p.id,
    name: p.name,
    price: p.price,
    priceDisplay: `₹${(p.price / 100).toFixed(0)}`,
    period: p.period,
    ...Object.fromEntries(C.QUOTA_KEYS.map(key => [key, effective(p, key)])),
    published: Math.min(effective(p, 'published'), effective(p, 'artifacts')),
    passwordSharing: p.passwordSharing,
  })) });
});

// ── Authenticated routes ────────────────────────────────────────────────────

router.use(requireDB, requireAuth);

/**
 * GET /current — current user's subscription status + usage.
 */
router.get('/current', wrap(async (req, res) => {
  const entitlement = await getEntitlements(req.uid);
  const { user, plan, planId, active, expiresAt, limits } = entitlement;

  // Usage counts
  const { rows: diagRows }  = await q(`SELECT COUNT(*)::int AS count FROM diagrams WHERE user_id=$1`, [req.uid]);
  const { rows: artRows }   = await q(`SELECT COUNT(*)::int AS count FROM artifacts WHERE user_id=$1`, [req.uid]);
  const { rows: pubRows }   = await q(`SELECT COUNT(*)::int AS count FROM artifacts WHERE user_id=$1 AND (status='published' OR review_status='pending')`, [req.uid]);
  const { rows: imgRows }   = await q(`SELECT COUNT(*)::int AS count FROM images WHERE user_id=$1`, [req.uid]);
  const { rows: imgBytes }  = await q(`SELECT COALESCE(SUM(bytes),0)::bigint AS total FROM images WHERE user_id=$1`, [req.uid]);
  const { rows: fileBytes } = await q(`SELECT COALESCE(SUM(size),0)::bigint AS total FROM files WHERE user_id=$1 AND status='ready'`, [req.uid]);

  res.json({
    plan: active ? plan : C.PLAN_BY_ID.free,
    planId: active ? planId : 'free',
    active: !!active,
    expiresAt,
    watermarkExempt: user.watermark_exempt || false,
    usage: {
      diagrams:  diagRows[0]?.count || 0,
      artifacts: artRows[0]?.count || 0,
      published: pubRows[0]?.count || 0,
      images:    imgRows[0]?.count || 0,
      imageBytes:  Number(imgBytes[0]?.total || 0),
      fileBytes:   Number(fileBytes[0]?.total || 0),
    },
    limits,
  });
}));

/**
 * POST /create-order — create a Razorpay order for a plan.
 * Body: { planId }
 */
router.post('/create-order', wrap(async (req, res) => {
  const planId = String(req.body?.planId || '');
  const plan = C.PLAN_BY_ID[planId];
  if (!plan || plan.id === 'free') return badRequest(res, 'Invalid plan');

  if (!C.RAZORPAY_KEY_ID || !C.RAZORPAY_KEY_SECRET) return badRequest(res, 'Payments are not configured', 503);
  const order = await createRazorpayOrder(plan.price);

  // Record the pending payment
  await q(
    `INSERT INTO payments (user_id, plan_id, razorpay_order_id, amount, currency, status)
     VALUES ($1, $2, $3, $4, 'INR', 'created')`,
    [req.uid, plan.id, order.id, plan.price]
  );

  res.json({
    orderId: order.id,
    amount: order.amount,
    currency: order.currency || 'INR',
    keyId: C.RAZORPAY_KEY_ID,
    planName: plan.name,
    planId: plan.id,
  });
}));

/**
 * POST /verify-payment — verify Razorpay payment and activate subscription.
 * Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId }
 */
router.post('/verify-payment', wrap(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId } = req.body || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !planId) {
    return badRequest(res, 'Missing payment details');
  }

  if (!C.RAZORPAY_KEY_SECRET) return badRequest(res, 'Payments are not configured', 503);
  if (![razorpay_order_id, razorpay_payment_id, planId].every(v => typeof v === 'string')) {
    return badRequest(res, 'Invalid payment details');
  }
  const { rows } = await q('SELECT * FROM payments WHERE razorpay_order_id=$1 AND user_id=$2',
    [razorpay_order_id, req.uid]);
  const payment = rows[0];
  if (!payment || payment.plan_id !== planId) return badRequest(res, 'Order not found for this plan', 404);
  const plan = C.PLAN_BY_ID[payment.plan_id];
  if (!plan || plan.id === 'free' || payment.amount !== plan.price || payment.currency !== 'INR') {
    return badRequest(res, 'Order amount or currency does not match the plan');
  }
  if (!verifyRazorpaySignature(payment.razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return badRequest(res, 'Payment verification failed', 402);
  }

  const captured = await gatewayGet('payments/' + encodeURIComponent(razorpay_payment_id));
  if (captured.id !== razorpay_payment_id) return badRequest(res, 'Payment identity mismatch', 402);
  const subscription = await activateCaptured(payment, captured, razorpay_signature);
  res.json({ ok: true, subscription, plan: { id: plan.id, name: plan.name } });
}));

/** Recover one of the signed-in user's orders when browser verification was interrupted. */
router.post('/reconcile', wrap(async (req, res) => {
  const orderId = req.body?.orderId;
  if (typeof orderId !== 'string' || orderId.length > 100) return badRequest(res, 'Order id required');
  const { rows } = await q('SELECT * FROM payments WHERE razorpay_order_id=$1 AND user_id=$2', [orderId, req.uid]);
  if (!rows[0]) return badRequest(res, 'Order not found', 404);
  const result = await gatewayGet(`orders/${encodeURIComponent(orderId)}/payments`);
  const captured = result.items?.find(p => p.status === 'captured' && !p.amount_refunded);
  if (!captured) return badRequest(res, 'No captured payment yet. Please retry later.', 409);
  const subscription = await activateCaptured(rows[0], captured);
  res.json({ ok: true, subscription });
}));
router.get('/orders', wrap(async (req, res) => {
  const { rows } = await q("SELECT razorpay_order_id AS id,plan_id,amount,currency,status,created_at FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20", [req.uid]);
  res.json({ orders: rows });
}));

/**
 * POST /cancel — cancel the current user's active subscription.
 */
router.post('/cancel', wrap(async (req, res) => {
  await transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
    await query("UPDATE subscriptions SET status='cancelled' WHERE user_id=$1 AND status='active'", [req.uid]);
    await query("UPDATE users SET plan_id='free',subscription_expires=NULL WHERE id=$1", [req.uid]);
  });
  res.json({ ok: true });
}));

// ── Admin routes ────────────────────────────────────────────────────────────

/**
 * GET /admin/all — list all subscriptions (admin only).
 */
router.get('/admin/all', requireAdmin, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT s.id, s.user_id, s.plan_id, s.status, s.current_period_end, s.created_at,
            u.username, u.email, u.full_name
     FROM subscriptions s
     JOIN users u ON u.id = s.user_id
     ORDER BY s.created_at DESC
     LIMIT 200`
  );
  res.json({ subscriptions: rows });
}));

/**
 * PATCH /admin/:userId/grant — grant a plan to a user (admin, no payment).
 * Body: { planId }
 */
router.patch('/admin/:userId/grant', requireAdmin, wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.userId)) return badRequest(res, 'Invalid user id', 404);
  const planId = String(req.body?.planId || 'free');
  const plan = C.PLAN_BY_ID[planId];
  if (!plan) return badRequest(res, 'Invalid plan');

  const periodEnd = plan.id === 'free' ? null : new Date(Date.now() + plan.period * 86400000);
  await transaction(async query => {
    const { rows } = await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.params.userId]);
    if (!rows[0]) throw Object.assign(new Error('User not found'), { status: 404 });
    await query("UPDATE subscriptions SET status='expired' WHERE user_id=$1 AND status='active'", [req.params.userId]);
    if (periodEnd) await query("INSERT INTO subscriptions (user_id,plan_id,status,current_period_end) VALUES ($1,$2,'active',$3)",
      [req.params.userId, plan.id, periodEnd]);
    await query('UPDATE users SET plan_id=$1,subscription_expires=$2 WHERE id=$3', [plan.id, periodEnd, req.params.userId]);
  });
  res.json({ ok: true, planId: plan.id, expiresAt: periodEnd });
}));

/**
 * PATCH /admin/:userId/revoke — revoke a user's subscription (admin).
 */
router.patch('/admin/:userId/revoke', requireAdmin, wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.userId)) return badRequest(res, 'Invalid user id', 404);
  await transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.params.userId]);
    await query("UPDATE subscriptions SET status='expired' WHERE user_id=$1 AND status='active'", [req.params.userId]);
    await query("UPDATE users SET plan_id='free',subscription_expires=NULL WHERE id=$1", [req.params.userId]);
  });
  res.json({ ok: true });
}));

module.exports = router;
