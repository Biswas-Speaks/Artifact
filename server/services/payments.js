'use strict';
const crypto = require('crypto');
const { q, transaction, isReady } = require('../db');
const C = require('../config');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function validSignature(body, signature, secret) {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
async function gatewayGet(path) {
  if (!C.RAZORPAY_KEY_ID || !C.RAZORPAY_KEY_SECRET) throw fail('Payments are not configured', 503);
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${C.RAZORPAY_KEY_ID}:${C.RAZORPAY_KEY_SECRET}`).toString('base64') },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw fail('Unable to confirm payment. Please retry.', 502);
  return response.json();
}

/** Shared by checkout, signed webhooks and reconciliation. Exactly one activation per order. */
async function activateCaptured(payment, captured, signature = null) {
  const plan = C.PLAN_BY_ID[payment.plan_id];
  if (!plan || plan.id === 'free') throw fail('Unknown purchased plan');
  if (typeof captured?.id !== 'string' || captured.status !== 'captured' || captured.order_id !== payment.razorpay_order_id ||
      captured.amount !== payment.amount || captured.currency !== payment.currency || captured.amount_refunded > 0) {
    throw fail('Payment has not been captured for this order', 402);
  }
  return transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [payment.user_id]);
    const { rows: locked } = await query('SELECT * FROM payments WHERE id=$1 FOR UPDATE', [payment.id]);
    const current = locked[0];
    if (!current || current.user_id !== payment.user_id || current.razorpay_order_id !== captured.order_id ||
        current.amount !== captured.amount || current.currency !== captured.currency) throw fail('Order changed', 409);
    if (current.status === 'paid') {
      if (current.razorpay_payment_id !== captured.id) throw fail('Order already used', 409);
      const { rows } = await query('SELECT id,plan_id,current_period_end FROM subscriptions WHERE id=$1', [current.subscription_id]);
      return rows[0]; // Cancelled/revoked subscriptions must not be reactivated by replay.
    }
    if (current.status !== 'created') throw fail('Order cannot be activated', 409);
    await query("UPDATE subscriptions SET status='expired' WHERE user_id=$1 AND status='active'", [payment.user_id]);
    const end = new Date(Date.now() + plan.period * 86400000);
    const { rows } = await query("INSERT INTO subscriptions (user_id,plan_id,status,current_period_end) VALUES ($1,$2,'active',$3) RETURNING id,plan_id,current_period_end", [payment.user_id, payment.plan_id, end]);
    await query('UPDATE users SET plan_id=$1,subscription_expires=$2 WHERE id=$3', [payment.plan_id, end, payment.user_id]);
    await query("UPDATE payments SET razorpay_payment_id=$1,razorpay_signature=$2,status='paid',subscription_id=$3 WHERE id=$4", [captured.id, signature, rows[0].id, payment.id]);
    return rows[0];
  });
}

/** Mount with express.raw BEFORE JSON parsing. Never trust a browser-supplied capture flag. */
async function webhook(req, res, next) {
  try {
    if (!C.RAZORPAY_WEBHOOK_SECRET) return res.status(503).json({ error: 'Webhook not configured' });
    if (!Buffer.isBuffer(req.body) || !validSignature(req.body, req.get('x-razorpay-signature'), C.RAZORPAY_WEBHOOK_SECRET)) {
      return res.status(400).json({ error: 'Invalid webhook signature' });
    }
    if (!isReady()) return res.status(503).json({ error: 'Database unavailable; retry delivery' });
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).json({ error: 'Invalid JSON' }); }
    if (event.event !== 'payment.captured') return res.json({ ok: true, ignored: true });
    const captured = event.payload?.payment?.entity;
    if (typeof captured?.order_id !== 'string') return res.status(400).json({ error: 'Missing payment order' });
    const { rows } = await q('SELECT * FROM payments WHERE razorpay_order_id=$1', [captured.order_id]);
    // An order can be recorded shortly after the provider accepts it. Retry unknown orders.
    if (!rows[0]) return res.status(503).json({ error: 'Order not recorded yet; retry delivery' });
    await activateCaptured(rows[0], captured);
    res.json({ ok: true });
  } catch (error) { next(error); }
}

module.exports = { activateCaptured, gatewayGet, validSignature, webhook };
