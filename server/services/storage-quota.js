'use strict';
const { transaction } = require('../db');
const { getEntitlements } = require('../entitlements');

/** All reservations/finalizations share the same user lock as artifact and plan writes. */
async function withQuota(uid, work) {
  return transaction(async query => {
    const { rows } = await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [uid]);
    if (!rows[0]) throw Object.assign(new Error('Account not found'), { status: 401 });
    const { limits } = await getEntitlements(uid, query);
    return work(query, limits);
  });
}
const quotaError = message => Object.assign(new Error(message), { status: 409 });
async function imageUsage(query, uid) {
  const { rows } = await query(`SELECT COALESCE(SUM(bytes),0)::bigint AS bytes, COUNT(*)::int AS count
    FROM (SELECT bytes FROM images WHERE user_id=$1 UNION ALL SELECT bytes FROM upload_reservations WHERE user_id=$1) AS usage`, [uid]);
  return { bytes: Number(rows[0].bytes), count: Number(rows[0].count) };
}
module.exports = { withQuota, quotaError, imageUsage };
