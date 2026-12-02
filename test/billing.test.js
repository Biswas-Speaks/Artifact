'use strict';
/**
 * Add-ons stacking on plan limits and the shared LIMIT_REACHED error.
 * No database or network.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET = 'billing-tests-only-not-a-real-secret';
process.env.SITE_URL = 'https://biswa.example';
process.env.MAX_ARTIFACTS_PER_USER = '1';
process.env.MAX_PUBLISHED_PER_USER = '1';

const C = require('../server/config');
const { addonBonus, resolveEntitlements } = require('../server/entitlements');
const { limitError, errorExtras, assistantNote } = require('../server/services/limits');

const day = 86_400_000;
const later = new Date(Date.now() + day).toISOString();
const earlier = new Date(Date.now() - day).toISOString();
const addon = (grants, extra = {}) => ({ status: 'active', starts_at: earlier, expires_at: later, grants, ...extra });

test('default add-on catalog: ₹10 week pass, valid grants, unique ids', () => {
  const ids = C.DEFAULT_ADDONS.map(a => a.id);
  assert.equal(new Set(ids).size, ids.length);
  const week = C.DEFAULT_ADDONS.find(a => a.id === 'artifact_week');
  assert.equal(week.price, 1000);
  assert.equal(week.days, 7);
  assert.deepEqual(week.grants, { artifacts: 1, published: 1 });
  for (const a of C.DEFAULT_ADDONS) for (const k of Object.keys(a.grants)) assert.ok(C.ADDON_GRANT_KEYS.includes(k), k);
  assert.equal(C.extensionPrice(C.PLAN_BY_ID.creator), 2000); // ¼ of ₹79, rounded to whole rupees
});

test('only active, current add-ons count, and they stack', () => {
  const bonus = addonBonus([
    addon({ artifacts: 1, published: 1 }),
    addon({ artifacts: 5 }),
    addon({ artifacts: 100 }, { expires_at: earlier }),   // expired
    addon({ artifacts: 100 }, { status: 'refunded' }),     // refunded
    addon({ artifacts: 100 }, { starts_at: later }),       // not started
    addon({ bogus: 9, diagrams: -3 }),                     // ignored keys/values
  ]);
  assert.deepEqual(bonus, { artifacts: 6, published: 1 });
});

test('free user with a Week Pass can own and publish one more artifact', () => {
  const base = resolveEntitlements({}, null);
  assert.equal(base.limits.artifacts, 1);
  const withPass = resolveEntitlements({}, null, new Date(), [addon({ artifacts: 1, published: 1 })]);
  assert.equal(withPass.limits.artifacts, 2);
  assert.equal(withPass.limits.published, 2);
  assert.equal(withPass.active, false, 'an add-on is not a plan');
});

test('add-ons stack on admin overrides and published stays capped by artifacts', () => {
  const ent = resolveEntitlements({ max_artifacts: 0 }, null, new Date(), [addon({ published: 3 })]);
  assert.equal(ent.limits.artifacts, 0);
  assert.equal(ent.limits.published, 0);
});

test('LIMIT_REACHED error carries usage, upgrade link and suggested add-ons', () => {
  const err = limitError('artifacts', 2, 2);
  assert.equal(err.status, 402);
  assert.equal(err.code, 'LIMIT_REACHED');
  assert.match(err.message, /Limit reached/);
  assert.deepEqual(err.limit.addons, ['artifact_week', 'artifact_pack']);
  assert.equal(err.limit.upgradeUrl, 'https://biswa.example/pricing?limit=artifacts');
  assert.deepEqual(errorExtras(err), { code: 'LIMIT_REACHED', limit: err.limit });
  assert.deepEqual(errorExtras(new Error('x')), {});
  assert.equal(limitError('aiPerDay', 5, 5, 'msg', 429).status, 429);
});

test('MCP note tells the assistant not to retry and to share the upgrade link', () => {
  const err = limitError('published', 3, 3);
  const note = assistantNote({ error: err.message, code: err.code, limit: err.limit });
  assert.match(note, /Do not retry/);
  assert.match(note, /pricing\?limit=published/);
  assert.equal(assistantNote({ error: 'other' }), '');
});

test('renewing the same plan early keeps the remaining days; a different plan starts now', async () => {
  const { grantPlan } = require('../server/services/payments');
  const DAY = 86_400_000;
  const run = async (current, planId) => {
    let inserted;
    const query = async (sql, params) => {
      if (/^SELECT plan_id,current_period_end/.test(sql)) return { rows: current ? [current] : [] };
      if (/^INSERT INTO subscriptions/.test(sql)) { inserted = params[2]; return { rows: [{ id: 's', plan_id: params[1], current_period_end: params[2] }] }; }
      return { rows: [] };
    };
    await grantPlan(query, { plan_id: planId, user_id: 'u' });
    return (inserted.getTime() - Date.now()) / DAY;
  };
  const in3 = new Date(Date.now() + 3 * DAY);
  assert.ok(Math.abs(await run({ plan_id: 'creator', current_period_end: in3 }, 'creator') - 33) < 0.01, 'same plan: 3 left + 30');
  assert.ok(Math.abs(await run({ plan_id: 'nano', current_period_end: in3 }, 'creator') - 30) < 0.01, 'different plan: 30 from now');
  assert.ok(Math.abs(await run({ plan_id: 'creator', current_period_end: new Date(Date.now() - DAY) }, 'creator') - 30) < 0.01, 'lapsed: 30 from now');
  assert.ok(Math.abs(await run(null, 'creator') - 30) < 0.01, 'first purchase');
});
