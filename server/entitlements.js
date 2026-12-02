'use strict';

/**
 * server/entitlements.js
 * Resolves the effective quota limits for a user.
 *
 * Limits cover storage/count quotas and plan rules (artifact size,
 * collaborators, notebooks, API tokens, daily AI generations).
 *
 * Precedence for every limit:
 *   1. Explicit administrator override on the user row (including 0).
 *   2. Active paid plan — never lower than the free tier, so a customised
 *      free-tier environment cannot make a paid plan worse than free.
 *   3. Free tier (built from environment defaults in config.js).
 *
 * The most recent subscription row is authoritative when present. Legacy
 * users.plan_id / subscription_expires fields are honoured only when the user
 * has no subscription row at all.
 */

const C = require('./config');
const { q } = require('./db');

/** Admin override column for each quota key. */
const OVERRIDE_COLUMN = Object.freeze({
  artifacts: 'max_artifacts',
  published: 'max_published',
  diagrams:  'max_diagrams',
  images:    'max_images',
  imageMB:   'max_storage_mb',
  fileMB:    'max_file_mb',
});

const USER_COLUMNS = `id,plan_id,subscription_expires,max_artifacts,max_published,max_diagrams,
  max_images,max_storage_mb,max_file_mb,watermark_exempt`;

/** Sum the quota grants of add-ons that are active at `now`. */
function addonBonus(addons = [], now = new Date()) {
  const bonus = {};
  for (const a of addons) {
    if (a.status !== 'active' || new Date(a.expires_at) <= now || new Date(a.starts_at || 0) > now) continue;
    for (const key of C.ADDON_GRANT_KEYS) {
      const n = Number(a.grants?.[key]);
      if (Number.isFinite(n) && n > 0) bonus[key] = (bonus[key] || 0) + n;
    }
  }
  return bonus;
}

function resolveEntitlements(user, subscription, now = new Date(), addons = []) {
  // A plan that simply ran out keeps working for the grace period. Cancelled,
  // revoked or refunded plans (status other than 'active') end at once.
  const graceMs = C.LIFECYCLE.graceDays * 86400000;
  const subEnd = subscription ? new Date(subscription.current_period_end) : null;
  const subscriptionValid = !!subscription && subscription.status === 'active' &&
    subEnd.getTime() + graceMs > now.getTime();
  const legacyEnd = user.subscription_expires ? new Date(user.subscription_expires) : null;
  const legacyValid = !subscription && !!legacyEnd && legacyEnd.getTime() + graceMs > now.getTime();
  const endsAt = subscriptionValid ? subEnd : legacyValid ? legacyEnd : null;
  const inGrace = !!endsAt && endsAt <= now;
  const candidate = subscriptionValid ? subscription.plan_id : legacyValid ? user.plan_id : 'free';
  const plan = C.getPlan(candidate);
  const active = plan.id !== 'free' && (subscriptionValid || legacyValid);
  const free = C.PLAN_BY_ID.free;

  // Add-ons stack on top of the plan (or on top of an admin override).
  const bonus = addonBonus(addons, now);
  const limits = {};
  for (const key of C.QUOTA_KEYS) {
    const override = user[OVERRIDE_COLUMN[key]];
    const planValue = active ? Math.max(plan[key], free[key]) : free[key];
    limits[key] = (override ?? planValue) + (bonus[key] || 0);
  }
  // A user cannot publish more artifacts than they can own.
  limits.published = Math.min(limits.published, limits.artifacts);

  return {
    plan, planId: plan.id, active,
    passwordSharing: active ? plan.passwordSharing : free.passwordSharing,
    expiresAt: active ? (subscription?.current_period_end || user.subscription_expires || null) : null,
    inGrace: active && inGrace,
    graceEndsAt: active && inGrace ? new Date(endsAt.getTime() + graceMs).toISOString() : null,
    limits,
    bonus,
  };
}

async function getEntitlements(uid, query = q) {
  const { rows } = await query(`SELECT ${USER_COLUMNS} FROM users WHERE id=$1`, [uid]);
  if (!rows[0]) throw Object.assign(new Error('User not found'), { status: 401 });
  const { rows: subs } = await query(
    `SELECT plan_id,status,current_period_end FROM subscriptions
     WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`, [uid]);
  const { rows: addons } = await query(
    `SELECT id,addon_id,name,grants,status,starts_at,expires_at FROM user_addons
     WHERE user_id=$1 AND status='active' AND expires_at > now() ORDER BY expires_at`, [uid]);
  return { ...resolveEntitlements(rows[0], subs[0], new Date(), addons), addons, user: rows[0] };
}

async function getWatermark(uid) {
  const { rows } = await q('SELECT text,enabled,force_all FROM watermark_settings WHERE id=1');
  const wm = rows[0] || { text: C.WATERMARK_TEXT, enabled: true, force_all: C.WATERMARK_FORCE };
  const entitlement = await getEntitlements(uid);
  return {
    watermark: !!(wm.enabled && (wm.force_all || (!entitlement.user.watermark_exempt && !entitlement.active))),
    text: wm.text,
  };
}

module.exports = { addonBonus, resolveEntitlements, getEntitlements, getWatermark, OVERRIDE_COLUMN };
