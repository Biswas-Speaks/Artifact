'use strict';

const crypto = require('crypto');
const { transaction } = require('../db');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/**
 * Atomically consume an email-verification token and mark the account verified.
 * @returns {Promise<boolean>} true when the token was valid and unused.
 */
async function consumeEmailToken(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
  return transaction(async query => {
    const { rows } = await query(
      `UPDATE email_tokens SET used=TRUE
       WHERE token_hash=$1 AND expires_at>now() AND used=FALSE RETURNING user_id`, [sha256(token)]);
    if (!rows[0]) return false;
    await query('UPDATE users SET email_verified=TRUE WHERE id=$1', [rows[0].user_id]);
    return true;
  });
}

module.exports = { consumeEmailToken, sha256 };
