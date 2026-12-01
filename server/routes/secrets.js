'use strict';

/**
 * Secret Keeper — encrypted per-user key/value secrets (AES-256-GCM).
 * Values are only returned by the explicit /value endpoint; API tokens can
 * never reach these routes (see services/api-tokens.js allowlist).
 */

const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const MAX_VALUE_LENGTH = 10_000;
const MAX_NOTE_LENGTH = 500;
const MAX_SECRETS_PER_USER = 500;
const SAFE_COLS = 'id, name, note, created_at, updated_at';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function validateName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw fail('Name: 1–100 letters, numbers, _, . or -');
}
function validateValue(value) {
  if (typeof value !== 'string' || !value.length) throw fail('Value is required');
  if (value.length > MAX_VALUE_LENGTH) throw fail(`Value is too long (max ${MAX_VALUE_LENGTH} characters)`);
}
/** null/'' clears the note; undefined leaves it unchanged (updates only). */
function normaliseNote(note) {
  if (note === undefined) return undefined;
  if (note === null || note === '') return null;
  if (typeof note !== 'string' || note.length > MAX_NOTE_LENGTH) throw fail(`Note must be text up to ${MAX_NOTE_LENGTH} characters`);
  return note;
}

module.exports = function register(router, { q, requireDB, requireAuth, requireUUID, wrap, encryptKey, decryptKey }) {
  router.get('/secrets', requireDB, requireAuth, wrap(async (req, res) => {
    const { rows } = await q(`SELECT ${SAFE_COLS} FROM user_secrets WHERE user_id=$1 ORDER BY name`, [req.uid]);
    res.set('Cache-Control', 'no-store').json({ secrets: rows });
  }));

  router.get('/secrets/:id/value', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { rows } = await q('SELECT encrypted_value FROM user_secrets WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    if (!rows[0]) throw fail('Secret not found', 404);
    let value;
    try { value = decryptKey(JSON.parse(rows[0].encrypted_value)); }
    catch { throw fail('This secret cannot be decrypted with the current server key', 500); }
    res.set('Cache-Control', 'no-store').json({ value });
  }));

  router.post('/secrets', requireDB, requireAuth, wrap(async (req, res) => {
    const { name, value } = req.body || {};
    validateName(name);
    validateValue(value);
    const note = normaliseNote(req.body?.note) ?? null;
    const { rows: count } = await q('SELECT COUNT(*)::int AS n FROM user_secrets WHERE user_id=$1', [req.uid]);
    if (count[0].n >= MAX_SECRETS_PER_USER) throw fail(`Secret limit reached (max ${MAX_SECRETS_PER_USER})`, 409);
    try {
      const { rows } = await q(
        `INSERT INTO user_secrets (user_id, name, encrypted_value, note) VALUES ($1,$2,$3,$4) RETURNING ${SAFE_COLS}`,
        [req.uid, name, JSON.stringify(encryptKey(value)), note]);
      res.status(201).json({ secret: rows[0] });
    } catch (err) {
      if (err.code === '23505') throw fail('A secret with that name already exists', 409);
      throw err;
    }
  }));

  /** Partial update: omitted fields are unchanged; note:null or '' clears the note. */
  router.put('/secrets/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const body = req.body || {};
    const sets = [];
    const params = [];
    const set = (column, value) => { params.push(value); sets.push(`${column}=$${params.length}`); };
    if (body.name !== undefined) { validateName(body.name); set('name', body.name); }
    if (body.value !== undefined && body.value !== '') { validateValue(body.value); set('encrypted_value', JSON.stringify(encryptKey(body.value))); }
    const note = normaliseNote(body.note);
    if (note !== undefined) set('note', note);
    if (!sets.length) throw fail('Nothing to update');
    params.push(req.params.id, req.uid);
    try {
      const { rows } = await q(
        `UPDATE user_secrets SET ${sets.join(',')}, updated_at=NOW()
         WHERE id=$${params.length - 1} AND user_id=$${params.length} RETURNING ${SAFE_COLS}`, params);
      if (!rows[0]) throw fail('Secret not found', 404);
      res.json({ secret: rows[0] });
    } catch (err) {
      if (err.code === '23505') throw fail('A secret with that name already exists', 409);
      throw err;
    }
  }));

  router.delete('/secrets/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { rowCount } = await q('DELETE FROM user_secrets WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    if (!rowCount) throw fail('Secret not found', 404);
    res.json({ ok: true });
  }));
};
