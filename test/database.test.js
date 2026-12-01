'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
let statements = [];
let legacy = false;
Pool.prototype.query = async function(sql) {
  statements.push(sql);
  if (sql.includes('to_regclass')) return { rows: [{ t: 'users' }] };
  if (sql.includes('information_schema.columns')) return { rows: legacy ? [] : [{ column_name: 'username' }] };
  return { rows: [] };
};
Pool.prototype.connect = async function() {
  return {
    query: async sql => { statements.push(sql); return { rows: [] }; },
    release: () => statements.push('RELEASE'),
  };
};
const db = require('../server/db');
test('legacy schema stops before destructive migrations', async () => {
  legacy = true; statements = [];
  await assert.rejects(db.init(), /automatic table deletion is disabled/);
  assert.equal(statements.some(sql => /DROP TABLE/i.test(sql)), false);
});
test('repeat startup migrations do not automatically approve pending artifacts', async () => {
  legacy = false; statements = [];
  await db.init();
  assert.equal(statements.some(sql => /SET review_status='approved'/i.test(sql)), false);
});
test('transaction commits and releases its connection', async () => {
  statements = [];
  const result = await db.transaction(async query => { await query('WORK'); return 42; });
  assert.equal(result, 42);
  assert.deepEqual(statements, ['BEGIN', 'WORK', 'COMMIT', 'RELEASE']);
});
test('transaction rolls back and releases its connection on failure', async () => {
  statements = [];
  await assert.rejects(db.transaction(async query => { await query('WORK'); throw new Error('failed write'); }), /failed write/);
  assert.deepEqual(statements, ['BEGIN', 'WORK', 'ROLLBACK', 'RELEASE']);
});
