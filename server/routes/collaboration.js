'use strict';

/**
 * Artifact collaboration: collaborators (viewer/editor), ownership transfer and
 * threaded comments.
 *
 * Every membership change runs in a transaction that locks the artifact row,
 * so concurrent invite/remove/transfer requests serialise and always re-check
 * ownership against committed state.
 */

const { artifactAccess } = require('../services/artifact-access');
const { limitError } = require('../services/limits');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const isIdentifier = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 254;

module.exports = function register(router, { q, transaction, requireDB, requireAuth, requireUUID, wrap, UUID_RE, getEntitlements }) {
  /** Find an active account by email or username. */
  async function findUser(query, identifier) {
    const { rows } = await query(
      `SELECT id, username, full_name FROM users
       WHERE (LOWER(email)=LOWER($1) OR LOWER(username)=LOWER($1)) AND active=TRUE AND banned=FALSE`,
      [identifier.trim()]);
    if (!rows[0]) throw fail('No active account matches that email or username', 404);
    return rows[0];
  }

  /** Lock the artifact and require the caller to be its current owner. */
  async function lockOwned(query, artifactId, uid) {
    const { rows } = await query('SELECT user_id,status,review_status FROM artifacts WHERE id=$1 FOR UPDATE', [artifactId]);
    if (!rows[0]) throw fail('Artifact not found', 404);
    if (rows[0].user_id !== uid) throw fail('Only the owner can manage collaborators', 403);
    return rows[0];
  }

  // ── Collaborators ─────────────────────────────────────────────────────────

  router.get('/artifacts/:id/collaborators', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const access = await artifactAccess(req.params.id, req.uid);
    const isOwner = access.access_role === 'owner';
    // Email addresses are visible to the owner only.
    const { rows } = await q(
      `SELECT ac.id, ac.user_id, ac.role, ac.created_at, u.username, u.full_name,
              CASE WHEN $2 THEN u.email ELSE NULL END AS email
       FROM artifact_collaborators ac JOIN users u ON u.id = ac.user_id
       WHERE ac.artifact_id=$1 ORDER BY ac.created_at`,
      [req.params.id, isOwner]);
    res.json({ collaborators: rows, is_owner: isOwner });
  }));

  router.post('/artifacts/:id/collaborators', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { identifier, role = 'viewer' } = req.body || {};
    if (!isIdentifier(identifier)) throw fail('Enter an email address or username');
    if (!['viewer', 'editor'].includes(role)) throw fail('Role must be viewer or editor');
    const result = await transaction(async query => {
      await lockOwned(query, req.params.id, req.uid);
      const target = await findUser(query, identifier);
      if (target.id === req.uid) throw fail('You already own this artifact');
      // Plan rule: collaborators per artifact (role changes of existing members are free).
      const { rows: existing } = await query(
        'SELECT 1 FROM artifact_collaborators WHERE artifact_id=$1 AND user_id=$2', [req.params.id, target.id]);
      if (!existing[0]) {
        const { limits } = await getEntitlements(req.uid, query);
        const { rows: count } = await query('SELECT COUNT(*)::int AS n FROM artifact_collaborators WHERE artifact_id=$1', [req.params.id]);
        if (count[0].n >= limits.collaborators) throw limitError('collaborators', count[0].n, limits.collaborators, `Your plan allows ${limits.collaborators} collaborator${limits.collaborators === 1 ? '' : 's'} per artifact. Upgrade or add a Team Seat to invite more.`);
      }
      const { rows } = await query(
        `INSERT INTO artifact_collaborators (artifact_id, user_id, role, invited_by) VALUES ($1,$2,$3,$4)
         ON CONFLICT (artifact_id, user_id) DO UPDATE SET role=EXCLUDED.role RETURNING *`,
        [req.params.id, target.id, role, req.uid]);
      return { collaborator: rows[0], user: target };
    });
    res.status(201).json(result);
  }));

  /** Owners remove anyone; collaborators may remove themselves (leave). */
  router.delete('/artifacts/:id/collaborators/:userId', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.userId)) throw fail('Invalid user id');
    await transaction(async query => {
      const { rows } = await query('SELECT user_id FROM artifacts WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!rows[0]) throw fail('Artifact not found', 404);
      if (rows[0].user_id !== req.uid && req.params.userId !== req.uid) throw fail('Only the owner can remove other collaborators', 403);
      await query('DELETE FROM artifact_collaborators WHERE artifact_id=$1 AND user_id=$2', [req.params.id, req.params.userId]);
    });
    res.json({ ok: true });
  }));

  // ── Ownership transfer ────────────────────────────────────────────────────

  router.post('/artifacts/:id/transfer', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { identifier } = req.body || {};
    if (!isIdentifier(identifier)) throw fail('Enter the new owner’s email address or username');
    const { rows: targetRows } = await q(
      `SELECT id FROM users WHERE (LOWER(email)=LOWER($1) OR LOWER(username)=LOWER($1))`, [identifier.trim()]);
    if (!targetRows[0]) throw fail('No active account matches that email or username', 404);
    const targetId = targetRows[0].id;
    if (targetId === req.uid) throw fail('You already own this artifact');

    await transaction(async query => {
      // Lock both user rows in a stable order (matches quota and payment writers).
      await query('SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[req.uid, targetId]]);
      const art = await lockOwned(query, req.params.id, req.uid);
      // Re-check the recipient's account state under the lock.
      const target = await findUser(query, identifier);
      if (target.id !== targetId) throw fail('Recipient changed; retry', 409);
      const { limits } = await getEntitlements(targetId, query);
      const { rows: counts } = await query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status='published' OR review_status='pending')::int AS published
         FROM artifacts WHERE user_id=$1`, [targetId]);
      const holdsPublishSlot = art.status === 'published' || art.review_status === 'pending';
      if (counts[0].total >= limits.artifacts || (holdsPublishSlot && counts[0].published >= limits.published)) {
        throw fail('The recipient does not have enough artifact capacity on their plan', 409);
      }
      await query('UPDATE artifacts SET user_id=$1 WHERE id=$2', [targetId, req.params.id]);
      // Previous owner keeps edit access; the new owner is no longer a collaborator.
      await query(
        `INSERT INTO artifact_collaborators (artifact_id, user_id, role, invited_by) VALUES ($1,$2,'editor',$3)
         ON CONFLICT (artifact_id,user_id) DO UPDATE SET role='editor'`,
        [req.params.id, req.uid, targetId]);
      await query('DELETE FROM artifact_collaborators WHERE artifact_id=$1 AND user_id=$2', [req.params.id, targetId]);
    });
    res.json({ ok: true, new_owner_id: targetId });
  }));

  // ── Comments ──────────────────────────────────────────────────────────────

  router.get('/artifacts/:id/comments', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await artifactAccess(req.params.id, req.uid);
    const { rows } = await q(
      `SELECT c.id, c.user_id, c.body, c.parent_id, c.created_at, c.updated_at, u.username, u.full_name
       FROM artifact_comments c JOIN users u ON u.id = c.user_id
       WHERE c.artifact_id=$1 ORDER BY c.created_at`,
      [req.params.id]);
    res.json({ comments: rows });
  }));

  router.post('/artifacts/:id/comments', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await artifactAccess(req.params.id, req.uid);
    const { body, parent_id } = req.body || {};
    if (typeof body !== 'string' || !body.trim() || body.length > 10_000) throw fail('Comment must contain 1–10000 characters');
    if (parent_id) {
      if (typeof parent_id !== 'string' || !UUID_RE.test(parent_id)) throw fail('Invalid parent comment');
      const parent = await q('SELECT id FROM artifact_comments WHERE id=$1 AND artifact_id=$2', [parent_id, req.params.id]);
      if (!parent.rows[0]) throw fail('Reply must belong to this artifact');
    }
    const { rows } = await q(
      `INSERT INTO artifact_comments (artifact_id, user_id, body, parent_id)
       VALUES ($1,$2,$3,$4) RETURNING id, user_id, body, parent_id, created_at, updated_at`,
      [req.params.id, req.uid, body.trim(), parent_id || null]);
    res.status(201).json({ comment: rows[0] });
  }));

  /** Authors delete their own comments; owners moderate all comments. */
  router.delete('/artifacts/:id/comments/:cid', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.cid)) throw fail('Comment not found', 404);
    const access = await artifactAccess(req.params.id, req.uid);
    const { rows } = await q('SELECT user_id FROM artifact_comments WHERE id=$1 AND artifact_id=$2', [req.params.cid, req.params.id]);
    if (!rows[0]) throw fail('Comment not found', 404);
    if (rows[0].user_id !== req.uid && access.access_role !== 'owner') throw fail('You can only delete your own comments', 403);
    await q('DELETE FROM artifact_comments WHERE id=$1 AND artifact_id=$2', [req.params.cid, req.params.id]);
    res.json({ ok: true });
  }));
};
