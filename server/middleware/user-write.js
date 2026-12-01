'use strict';
const { transaction } = require('../db');

/**
 * Serialize quota-changing writes on the user's row. The handler MUST use the
 * supplied query function. JSON is sent only after COMMIT; errors roll back.
 * Keep external network calls outside this transaction.
 */
function userWrite(handler) {
  return async (req, res, next) => {
    let status = 200;
    let payload;
    const afterCommit = [];
    const response = {
      status(value) { status = value; return this; },
      json(value) {
        if (status >= 400) throw Object.assign(new Error(value.error || 'Request failed'), { status });
        payload = value; return this;
      },
    };
    try {
      await transaction(async query => {
        const { rows } = await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
        if (!rows[0]) throw Object.assign(new Error('Account not found'), { status: 401 });
        await handler(req, response, query, fn => afterCommit.push(fn));
      });
      res.status(status).json(payload);
      for (const callback of afterCommit) Promise.resolve().then(callback).catch(e => console.error('[after commit]', e.message));
    } catch (error) { next(error); }
  };
}
module.exports = { userWrite };
