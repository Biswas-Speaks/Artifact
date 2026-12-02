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
const { reconcileSoon, reconcileUser } = require('./services/lifecycle');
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

const rupees = paise => `₹${(paise / 100).toFixed(paise % 100 ? 2 : 0)}`;
const addonView = a => ({
  id: a.id, name: a.name, description: a.description, kind: a.kind,
  price: a.price, priceDisplay: a.kind === 'extension' ? '¼ of your plan' : rupees(a.price),
  days: a.duration_days, grants: a.grants,
});

/** GET /addons — the active add-on catalog (public). */
router.get('/addons', requireDB, wrap(async (_req, res) => {
  const { rows } = await q('SELECT * FROM addons WHERE active ORDER BY sort_order, price');
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ addons: rows.map(addonView) });
}));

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
    inGrace: entitlement.inGrace,
    graceEndsAt: entitlement.graceEndsAt,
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
    addons: entitlement.addons,
    bonus: entitlement.bonus,
  });
}));

/**
 * GET /billing — plan, active add-ons and every transaction (newest first).
 */
router.get('/billing', wrap(async (req, res) => {
  const ent = await getEntitlements(req.uid);
  const [{ rows: payments }, { rows: addons }] = await Promise.all([
    q(`SELECT id, kind, plan_id, addon_id, item_name, amount, currency, status, method, failure_reason,
              refund_amount, razorpay_order_id AS order_id, razorpay_payment_id AS payment_ref,
              created_at, paid_at, refunded_at
       FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200`, [req.uid]),
    q(`SELECT id, addon_id, name, grants, status, starts_at, expires_at, (payment_id IS NULL) AS gifted
       FROM user_addons WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, [req.uid]),
  ]);
  const now = Date.now();
  res.json({
    plan: { id: ent.planId, name: ent.plan.name, price: ent.plan.price },
    active: ent.active,
    expiresAt: ent.expiresAt,
    inGrace: ent.inGrace,
    graceEndsAt: ent.graceEndsAt,
    daysLeft: ent.expiresAt ? Math.max(0, Math.ceil((new Date(ent.expiresAt) - now) / 86400000)) : null,
    limits: ent.limits,
    bonus: ent.bonus,
    addons: addons.map(a => ({ ...a, current: a.status === 'active' && new Date(a.expires_at) > now })),
    transactions: payments.map(p => ({
      ...p,
      item_name: p.item_name || (p.kind === 'plan' ? (C.PLAN_BY_ID[p.plan_id]?.name || p.plan_id) + ' plan' : p.addon_id),
      amountDisplay: rupees(p.amount),
    })),
  });
}));

/**
 * POST /create-order — create a Razorpay order for a plan.
 * Body: { planId }
 */
router.post('/create-order', wrap(async (req, res) => {
  if (req.body?.addonId !== undefined) return createAddonOrder(req, res);
  const planId = String(req.body?.planId || '');
  const plan = C.PLAN_BY_ID[planId];
  if (!plan || plan.id === 'free') return badRequest(res, 'Invalid plan');

  if (!C.RAZORPAY_KEY_ID || !C.RAZORPAY_KEY_SECRET) return badRequest(res, 'Payments are not configured', 503);
  const order = await createRazorpayOrder(plan.price);

  // Record the pending payment
  await q(
    `INSERT INTO payments (user_id, kind, plan_id, item_name, razorpay_order_id, amount, currency, status)
     VALUES ($1, 'plan', $2, $3, $4, $5, 'INR', 'created')`,
    [req.uid, plan.id, `${plan.name} plan (${plan.period} days)`, order.id, plan.price]
  );

  res.json({
    orderId: order.id,
    amount: order.amount,
    currency: order.currency || 'INR',
    keyId: C.RAZORPAY_KEY_ID,
    planName: plan.name,
    itemName: `${plan.name} plan`,
    planId: plan.id,
  });
}));

/** Add-on order. The grant is snapshotted into payments.meta now. */
async function createAddonOrder(req, res) {
  const addonId = String(req.body.addonId || '');
  if (!/^[a-z0-9_]{1,40}$/.test(addonId)) return badRequest(res, 'Invalid add-on');
  const { rows } = await q('SELECT * FROM addons WHERE id=$1 AND active', [addonId]);
  const addon = rows[0];
  if (!addon) return badRequest(res, 'This add-on is not available', 404);
  let price = addon.price;
  const meta = { kind: addon.kind, days: addon.duration_days, grants: addon.grants };
  if (addon.kind === 'extension') {
    const ent = await getEntitlements(req.uid);
    if (!ent.active) return badRequest(res, 'Plan Extension needs an active paid plan. Choose a plan instead.', 409);
    price = C.extensionPrice(ent.plan);
    meta.planId = ent.planId;
  }
  if (!Number.isInteger(price) || price < 100) return badRequest(res, 'This add-on has no valid price', 409);
  if (!C.RAZORPAY_KEY_ID || !C.RAZORPAY_KEY_SECRET) return badRequest(res, 'Payments are not configured', 503);
  const order = await createRazorpayOrder(price);
  await q(
    `INSERT INTO payments (user_id, kind, addon_id, item_name, meta, razorpay_order_id, amount, currency, status)
     VALUES ($1, 'addon', $2, $3, $4, $5, $6, 'INR', 'created')`,
    [req.uid, addon.id, addon.name, JSON.stringify(meta), order.id, price]);
  res.json({
    orderId: order.id, amount: order.amount, currency: order.currency || 'INR', keyId: C.RAZORPAY_KEY_ID,
    itemName: addon.name, planName: addon.name, addonId: addon.id,
  });
}

/**
 * POST /verify-payment — verify Razorpay payment and activate subscription.
 * Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId }
 */
router.post('/verify-payment', wrap(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId, addonId } = req.body || {};
  const itemId = planId || addonId;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !itemId) {
    return badRequest(res, 'Missing payment details');
  }

  if (!C.RAZORPAY_KEY_SECRET) return badRequest(res, 'Payments are not configured', 503);
  if (![razorpay_order_id, razorpay_payment_id, itemId].every(v => typeof v === 'string')) {
    return badRequest(res, 'Invalid payment details');
  }
  const { rows } = await q('SELECT * FROM payments WHERE razorpay_order_id=$1 AND user_id=$2',
    [razorpay_order_id, req.uid]);
  const payment = rows[0];
  if (!payment || (payment.kind === 'addon' ? payment.addon_id !== addonId : payment.plan_id !== planId)) {
    return badRequest(res, 'Order not found for this item', 404);
  }
  const plan = payment.kind === 'plan' ? C.PLAN_BY_ID[payment.plan_id] : null;
  if (payment.currency !== 'INR' || (payment.kind === 'plan' && (!plan || plan.id === 'free' || payment.amount !== plan.price))) {
    return badRequest(res, 'Order amount or currency does not match the item');
  }
  if (!verifyRazorpaySignature(payment.razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return badRequest(res, 'Payment verification failed', 402);
  }

  const captured = await gatewayGet('payments/' + encodeURIComponent(razorpay_payment_id));
  if (captured.id !== razorpay_payment_id) return badRequest(res, 'Payment identity mismatch', 402);
  const result = await activateCaptured(payment, captured, razorpay_signature);
  res.json({ ok: true, ...result, plan: plan ? { id: plan.id, name: plan.name } : undefined });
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
  const activated = await activateCaptured(rows[0], captured);
  res.json({ ok: true, ...activated });
}));
router.get('/orders', wrap(async (req, res) => {
  const { rows } = await q("SELECT razorpay_order_id AS id,kind,plan_id,addon_id,COALESCE(item_name,plan_id,addon_id) AS item_name,amount,currency,status,created_at FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20", [req.uid]);
  res.json({ orders: rows });
}));

/**
 * POST /cancel — cancel the current user's active subscription.
 */
router.post('/cancel', wrap(async (req, res) => {
  await transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
    await query("UPDATE subscriptions SET status='cancelled',updated_at=now() WHERE user_id=$1 AND status='active'", [req.uid]);
    await query("UPDATE users SET plan_id='free',subscription_expires=NULL WHERE id=$1", [req.uid]);
  });
  reconcileSoon(req.uid);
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
  await reconcileUser(req.params.userId, { actorId: req.uid });
  res.json({ ok: true, planId: plan.id, expiresAt: periodEnd });
}));

/**
 * PATCH /admin/:userId/revoke — revoke a user's subscription (admin).
 */
router.patch('/admin/:userId/revoke', requireAdmin, wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.userId)) return badRequest(res, 'Invalid user id', 404);
  await transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.params.userId]);
    await query("UPDATE subscriptions SET status='expired',updated_at=now() WHERE user_id=$1 AND status='active'", [req.params.userId]);
    await query("UPDATE users SET plan_id='free',subscription_expires=NULL WHERE id=$1", [req.params.userId]);
  });
  reconcileSoon(req.params.userId, req.uid);
  res.json({ ok: true });
}));

// ── Admin: add-on catalog, transactions, gifted add-ons ────────────────────

const ADDON_ID_RE = /^[a-z0-9_]{1,40}$/;
function cleanAddon(body, partial) {
  const out = {};
  const str = (k, max) => { if (body[k] !== undefined) { if (typeof body[k] !== 'string' || !body[k].trim() || body[k].length > max) throw Object.assign(new Error(`${k} must be 1–${max} characters`), { status: 400 }); out[k] = body[k].trim(); } };
  const int = (k, min, max) => { if (body[k] !== undefined) { const n = Number(body[k]); if (!Number.isInteger(n) || n < min || n > max) throw Object.assign(new Error(`${k} must be a whole number ${min}–${max}`), { status: 400 }); out[k] = n; } };
  str('name', 80); if (body.description !== undefined) { if (typeof body.description !== 'string' || body.description.length > 300) throw Object.assign(new Error('description is too long'), { status: 400 }); out.description = body.description.trim(); }
  int('price', 0, 10_000_000); int('duration_days', 1, 3650); int('sort_order', 0, 1000);
  if (body.active !== undefined) out.active = !!body.active;
  if (body.kind !== undefined) { if (!['quota', 'extension'].includes(body.kind)) throw Object.assign(new Error('kind must be quota or extension'), { status: 400 }); out.kind = body.kind; }
  if (body.grants !== undefined) {
    if (!body.grants || typeof body.grants !== 'object' || Array.isArray(body.grants)) throw Object.assign(new Error('grants must be an object'), { status: 400 });
    const grants = {};
    for (const [k, v] of Object.entries(body.grants)) {
      if (!C.ADDON_GRANT_KEYS.includes(k)) throw Object.assign(new Error(`Unknown grant "${k}"`), { status: 400 });
      const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw Object.assign(new Error(`Grant ${k} must be a whole number`), { status: 400 });
      if (n) grants[k] = n;
    }
    out.grants = JSON.stringify(grants);
  }
  if (!partial && (out.name === undefined || out.price === undefined || out.duration_days === undefined)) throw Object.assign(new Error('name, price and duration_days are required'), { status: 400 });
  return out;
}

router.get('/admin/addons', requireAdmin, wrap(async (_req, res) => {
  const { rows } = await q(`SELECT a.*, (SELECT COUNT(*)::int FROM user_addons u WHERE u.addon_id=a.id AND u.status='active' AND u.expires_at>now()) AS active_count
    FROM addons a ORDER BY sort_order, price`);
  res.json({ addons: rows, grantKeys: C.ADDON_GRANT_KEYS });
}));

router.post('/admin/addons', requireAdmin, wrap(async (req, res) => {
  const id = String(req.body?.id || '');
  if (!ADDON_ID_RE.test(id)) return badRequest(res, 'id must be lowercase letters, digits or _');
  const a = cleanAddon(req.body || {}, false);
  try {
    const { rows } = await q(`INSERT INTO addons (id,name,description,price,duration_days,kind,grants,active,sort_order)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [id, a.name, a.description || '', a.price, a.duration_days, a.kind || 'quota', a.grants || '{}', a.active ?? true, a.sort_order ?? 100]);
    res.status(201).json({ addon: rows[0] });
  } catch (err) { if (err.code === '23505') return badRequest(res, 'An add-on with this id exists', 409); throw err; }
}));

router.patch('/admin/addons/:id', requireAdmin, wrap(async (req, res) => {
  if (!ADDON_ID_RE.test(req.params.id)) return badRequest(res, 'Invalid add-on', 404);
  const a = cleanAddon(req.body || {}, true);
  const keys = Object.keys(a);
  if (!keys.length) return badRequest(res, 'Nothing to update');
  const sets = keys.map((k, i) => `${k}=$${i + 2}`).join(',');
  const { rows } = await q(`UPDATE addons SET ${sets},updated_at=now() WHERE id=$1 RETURNING *`, [req.params.id, ...keys.map(k => a[k])]);
  if (!rows[0]) return badRequest(res, 'Add-on not found', 404);
  res.json({ addon: rows[0] });
}));

/** GET /admin/payments?status=&kind=&q= — every transaction (newest first). */
router.get('/admin/payments', requireAdmin, wrap(async (req, res) => {
  const where = []; const params = [];
  const status = String(req.query.status || ''); const kind = String(req.query.kind || ''); const term = String(req.query.q || '').slice(0, 100);
  if (['created', 'paid', 'failed', 'refunded'].includes(status)) { params.push(status); where.push(`p.status=$${params.length}`); }
  if (['plan', 'addon'].includes(kind)) { params.push(kind); where.push(`p.kind=$${params.length}`); }
  if (term) { params.push(`%${term}%`); where.push(`(u.username ILIKE $${params.length} OR u.email ILIKE $${params.length} OR p.razorpay_order_id ILIKE $${params.length} OR p.razorpay_payment_id ILIKE $${params.length})`); }
  const { rows } = await q(`SELECT p.id, p.kind, p.plan_id, p.addon_id, p.item_name, p.amount, p.status, p.method, p.failure_reason,
      p.refund_amount, p.razorpay_order_id AS order_id, p.razorpay_payment_id AS payment_ref, p.created_at, p.paid_at, p.refunded_at,
      u.id AS user_id, u.username, u.email
    FROM payments p JOIN users u ON u.id=p.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY p.created_at DESC LIMIT 300`, params);
  const { rows: totals } = await q(`SELECT COALESCE(SUM(amount - refund_amount) FILTER (WHERE status IN ('paid','refunded')),0)::bigint AS revenue,
      COUNT(*) FILTER (WHERE status='paid')::int AS paid, COUNT(*) FILTER (WHERE status='failed')::int AS failed,
      COUNT(*) FILTER (WHERE status='refunded')::int AS refunded FROM payments`);
  res.json({ payments: rows, totals: { ...totals[0], revenue: Number(totals[0].revenue) } });
}));

/** POST /admin/:userId/addons — gift an add-on (no payment). Body: { addonId } */
router.post('/admin/:userId/addons', requireAdmin, wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.userId)) return badRequest(res, 'Invalid user id', 404);
  const { rows } = await q("SELECT * FROM addons WHERE id=$1 AND kind='quota'", [String(req.body?.addonId || '')]);
  const addon = rows[0];
  if (!addon) return badRequest(res, 'Unknown add-on (only quota add-ons can be gifted)', 404);
  const result = await transaction(async query => {
    const { rows: u } = await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.params.userId]);
    if (!u[0]) throw Object.assign(new Error('User not found'), { status: 404 });
    const { rows: ins } = await query(`INSERT INTO user_addons (user_id,addon_id,name,grants,expires_at,granted_by)
      VALUES ($1,$2,$3,$4,now() + make_interval(days => $5),$6) RETURNING *`,
      [req.params.userId, addon.id, addon.name, JSON.stringify(addon.grants), addon.duration_days, req.uid]);
    return ins[0];
  });
  res.status(201).json({ addon: result });
}));

router.delete('/admin/user-addons/:id', requireAdmin, wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return badRequest(res, 'Invalid id', 404);
  const { rows } = await q("UPDATE user_addons SET status='revoked' WHERE id=$1 AND status='active' RETURNING id", [req.params.id]);
  if (!rows[0]) return badRequest(res, 'Active add-on not found', 404);
  res.json({ ok: true });
}));

module.exports = router;
