'use strict';
/**
 * server/services/payments.js
 * Razorpay capture, failure and refund handling for plans and add-ons.
 *
 * Every payment row is typed: kind 'plan' (plan_id) or kind 'addon'
 * (addon_id + meta snapshot taken when the order was created, so a later
 * catalog edit cannot change what a buyer already paid for).
 * Status: created → paid | failed (a failed attempt can still be paid later
 * on the same order) → refunded (full refund only; partial keeps 'paid').
 */
const crypto = require('crypto');
const { q, transaction, isReady } = require('../db');
const C = require('../config');
const lifecycle = () => require('./lifecycle'); // lazy: avoids a load cycle
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const DAY = 86400000;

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

/** Plan purchase: replaces the current plan (the UI warns before checkout). */
async function grantPlan(query, payment) {
  const plan = C.PLAN_BY_ID[payment.plan_id];
  if (!plan || plan.id === 'free') throw fail('Unknown purchased plan');
  // Renewing the same plan early (as the reminder emails suggest) adds the new
  // period after the current end, so no paid days are lost. A different plan
  // replaces the current one from now.
  const { rows: current } = await query(
    "SELECT plan_id,current_period_end FROM subscriptions WHERE user_id=$1 AND status='active' ORDER BY current_period_end DESC LIMIT 1",
    [payment.user_id]);
  const currentEnd = current[0] ? new Date(current[0].current_period_end).getTime() : 0;
  const start = current[0]?.plan_id === plan.id && currentEnd > Date.now() ? currentEnd : Date.now();
  await query("UPDATE subscriptions SET status='expired',updated_at=now() WHERE user_id=$1 AND status='active'", [payment.user_id]);
  const end = new Date(start + plan.period * DAY);
  const { rows } = await query(
    "INSERT INTO subscriptions (user_id,plan_id,status,current_period_end) VALUES ($1,$2,'active',$3) RETURNING id,plan_id,current_period_end",
    [payment.user_id, plan.id, end]);
  await query('UPDATE users SET plan_id=$1,subscription_expires=$2 WHERE id=$3', [plan.id, end, payment.user_id]);
  return { kind: 'plan', subscriptionId: rows[0].id, subscription: rows[0] };
}

/** Add-on purchase: stacks a quota grant, or extends the current paid plan. */
async function grantAddon(query, payment) {
  const meta = payment.meta || {};
  const days = Number(meta.days);
  if (!payment.addon_id || !Number.isInteger(days) || days <= 0) throw fail('Unknown purchased add-on');
  if (meta.kind === 'extension') {
    // Extend the active plan; if it lapsed meanwhile, revive the plan that was paid for.
    const { rows: subs } = await query(
      `SELECT id,plan_id,status,current_period_end FROM subscriptions WHERE user_id=$1
       ORDER BY (status='active') DESC, created_at DESC LIMIT 1`, [payment.user_id]);
    const sub = subs[0];
    if (!sub || sub.plan_id === 'free') throw fail('No paid plan to extend', 409);
    const base = Math.max(Date.now(), new Date(sub.current_period_end).getTime());
    const end = new Date(base + days * DAY);
    if (sub.status !== 'active') {
      await query("UPDATE subscriptions SET status='expired',updated_at=now() WHERE user_id=$1 AND status='active'", [payment.user_id]);
    }
    await query("UPDATE subscriptions SET status='active',current_period_end=$1,updated_at=now() WHERE id=$2", [end, sub.id]);
    await query('UPDATE users SET plan_id=$1,subscription_expires=$2 WHERE id=$3', [sub.plan_id, end, payment.user_id]);
    return { kind: 'addon', subscriptionId: sub.id, extendedTo: end };
  }
  const { rows } = await query(
    `INSERT INTO user_addons (user_id,addon_id,name,grants,payment_id,expires_at)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,addon_id,name,grants,expires_at`,
    [payment.user_id, payment.addon_id, payment.item_name || payment.addon_id, JSON.stringify(meta.grants || {}),
      payment.id, new Date(Date.now() + days * DAY)]);
  return { kind: 'addon', addon: rows[0] };
}

/** Shared by checkout, signed webhooks and reconciliation. Exactly one activation per order. */
async function activateCaptured(payment, captured, signature = null) {
  if (typeof captured?.id !== 'string' || captured.status !== 'captured' || captured.order_id !== payment.razorpay_order_id ||
      captured.amount !== payment.amount || captured.currency !== payment.currency || captured.amount_refunded > 0) {
    throw fail('Payment has not been captured for this order', 402);
  }
  const result = await transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [payment.user_id]);
    const { rows: locked } = await query('SELECT * FROM payments WHERE id=$1 FOR UPDATE', [payment.id]);
    const current = locked[0];
    if (!current || current.user_id !== payment.user_id || current.razorpay_order_id !== captured.order_id ||
        current.amount !== captured.amount || current.currency !== captured.currency) throw fail('Order changed', 409);
    if (current.status === 'paid') {
      if (current.razorpay_payment_id !== captured.id) throw fail('Order already used', 409);
      // Replays return the earlier result; cancelled/revoked grants are never reactivated.
      if (current.kind === 'addon') {
        const { rows } = await query('SELECT id,addon_id,name,grants,expires_at FROM user_addons WHERE payment_id=$1', [current.id]);
        return { kind: 'addon', addon: rows[0] || null };
      }
      const { rows } = await query('SELECT id,plan_id,current_period_end FROM subscriptions WHERE id=$1', [current.subscription_id]);
      return { kind: 'plan', subscription: rows[0] };
    }
    if (current.status !== 'created' && current.status !== 'failed') throw fail('Order cannot be activated', 409);
    const result = current.kind === 'addon' ? await grantAddon(query, current) : await grantPlan(query, current);
    await query(
      `UPDATE payments SET razorpay_payment_id=$1,razorpay_signature=$2,status='paid',subscription_id=$3,
         method=$4,failure_reason=NULL,paid_at=now(),updated_at=now() WHERE id=$5`,
      [captured.id, signature, result.subscriptionId || current.subscription_id || null,
        typeof captured.method === 'string' ? captured.method.slice(0, 40) : null, current.id]);
    return result;
  });
  // New limits: bring offline sites back and restore archived artifacts.
  lifecycle().reconcileSoon(payment.user_id);
  return result;
}

/** A failed attempt is recorded; the order stays payable (Razorpay allows retries). */
async function recordFailure(entity) {
  const reason = String(entity.error_description || entity.error_reason || 'Payment failed').slice(0, 300);
  await q(
    `UPDATE payments SET status='failed',failure_reason=$1,method=COALESCE($2,method),updated_at=now()
     WHERE razorpay_order_id=$3 AND status IN ('created','failed')`,
    [reason, typeof entity.method === 'string' ? entity.method.slice(0, 40) : null, entity.order_id]);
}

/** Refunds: a full refund withdraws what was bought; a partial one is only recorded. */
async function recordRefund(paymentEntity, refundEntity) {
  const paymentId = paymentEntity?.id || refundEntity?.payment_id;
  if (typeof paymentId !== 'string') return;
  await transaction(async query => {
    const { rows } = await query('SELECT * FROM payments WHERE razorpay_payment_id=$1 FOR UPDATE', [paymentId]);
    const payment = rows[0];
    if (!payment) return;
    const refunded = Number.isFinite(paymentEntity?.amount_refunded)
      ? paymentEntity.amount_refunded
      : Math.min(payment.amount, (payment.refund_amount || 0) + Number(refundEntity?.amount || 0));
    const full = refunded >= payment.amount;
    await query(
      `UPDATE payments SET refund_amount=$1,refunded_at=now(),updated_at=now(),
         status=CASE WHEN $2 THEN 'refunded' ELSE status END WHERE id=$3`, [refunded, full, payment.id]);
    if (!full || payment.status === 'refunded') return;
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [payment.user_id]);
    if (payment.kind === 'addon') {
      await query("UPDATE user_addons SET status='refunded' WHERE payment_id=$1", [payment.id]);
    } else if (payment.subscription_id) {
      const { rows: ended } = await query(
        "UPDATE subscriptions SET status='cancelled',updated_at=now() WHERE id=$1 AND status='active' RETURNING id", [payment.subscription_id]);
      if (ended[0]) await query("UPDATE users SET plan_id='free',subscription_expires=NULL WHERE id=$1", [payment.user_id]);
    }
    lifecycle().reconcileSoon(payment.user_id);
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
    const entity = event.payload?.payment?.entity;
    switch (event.event) {
      case 'payment.captured': {
        if (typeof entity?.order_id !== 'string') return res.status(400).json({ error: 'Missing payment order' });
        const { rows } = await q('SELECT * FROM payments WHERE razorpay_order_id=$1', [entity.order_id]);
        // An order can be recorded shortly after the provider accepts it. Retry unknown orders.
        if (!rows[0]) return res.status(503).json({ error: 'Order not recorded yet; retry delivery' });
        await activateCaptured(rows[0], entity);
        return res.json({ ok: true });
      }
      case 'payment.failed':
        if (typeof entity?.order_id === 'string') await recordFailure(entity);
        return res.json({ ok: true });
      case 'refund.processed':
      case 'payment.refunded':
        await recordRefund(entity, event.payload?.refund?.entity);
        return res.json({ ok: true });
      default:
        return res.json({ ok: true, ignored: true });
    }
  } catch (error) { next(error); }
}

module.exports = { activateCaptured, gatewayGet, validSignature, webhook, recordFailure, recordRefund, grantPlan };
