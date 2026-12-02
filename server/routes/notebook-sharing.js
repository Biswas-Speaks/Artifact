'use strict';

/**
 * Neronote sharing: members (viewer / commenter / editor) and comment threads.
 *
 *   viewer     read the notebook and its comments
 *   commenter  + add comments and replies, resolve their own threads
 *   editor     + edit title and body, resolve any thread
 *   owner      + invite, change roles, remove people, publish, change URL, delete
 *
 * Only the owner manages members; anyone may leave. Membership changes lock the
 * notebook row so concurrent invites can't exceed the plan's limit. None of
 * these member routes are reachable with API tokens (see integration-schema):
 * an assistant must not be able to grant someone access to private notes.
 */

const C = require('../config');
const mail = require('../mail');
const { getEntitlements } = require('../entitlements');
const { limitError } = require('../services/limits');
const { notebookAccess, MEMBER_ROLES } = require('./notes');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMENT_MAX = 5000;
const QUOTE_MAX = 500;
const COMMENTS_PER_MINUTE = 20;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROLE_TEXT = { viewer: 'view', commenter: 'comment on', editor: 'edit' };

module.exports = function register(router, { q, transaction, requireDB, requireAuth, requireUUID, wrap }) {
  const userId = id => { if (typeof id !== 'string' || !UUID_RE.test(id)) throw fail('Person not found', 404); return id; };

  // ── Members ───────────────────────────────────────────────────────────────

  router.get('/notes/notebooks/:id/members', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { row, role } = await notebookAccess(q, req.params.id, req.uid);
    const isOwner = role === 'owner';
    const { rows: owner } = await q('SELECT id,username,full_name,avatar_version FROM users WHERE id=$1', [row.owner_id]);
    // Email addresses are shown to the owner only.
    const { rows } = await q(
      `SELECT m.user_id AS id, m.role, m.created_at, u.username, u.full_name, u.avatar_version,
              CASE WHEN $2 THEN u.email ELSE NULL END AS email
       FROM notebook_members m JOIN users u ON u.id=m.user_id
       WHERE m.notebook_id=$1 ORDER BY m.created_at`, [req.params.id, isOwner]);
    const { limits } = isOwner ? await getEntitlements(req.uid) : { limits: null };
    res.set('Cache-Control', 'no-store').json({ owner: owner[0], members: rows, role, limit: limits?.collaborators ?? null });
  }));

  router.post('/notes/notebooks/:id/members', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { identifier, role = 'viewer' } = req.body || {};
    if (typeof identifier !== 'string' || !identifier.trim() || identifier.length > 254) throw fail('Enter an email address or username');
    if (!MEMBER_ROLES.includes(role)) throw fail('Role must be viewer, commenter or editor');
    const result = await transaction(async query => {
      const { row } = await notebookAccess(query, req.params.id, req.uid, 'owner');
      await query('SELECT id FROM notebooks WHERE id=$1 FOR UPDATE', [req.params.id]);
      const { rows: found } = await query(
        `SELECT id,username,full_name,email,avatar_version FROM users
         WHERE (LOWER(email)=LOWER($1) OR LOWER(username)=LOWER($1)) AND active=TRUE AND banned=FALSE`, [identifier.trim()]);
      const target = found[0];
      if (!target) throw fail('No active account matches that email or username', 404);
      if (target.id === row.owner_id) throw fail('You already own this notebook');
      const { rows: existing } = await query('SELECT role FROM notebook_members WHERE notebook_id=$1 AND user_id=$2', [req.params.id, target.id]);
      if (!existing[0]) {
        const { limits } = await getEntitlements(req.uid, query);
        const { rows: count } = await query('SELECT COUNT(*)::int AS n FROM notebook_members WHERE notebook_id=$1', [req.params.id]);
        if (count[0].n >= limits.collaborators) {
          throw limitError('collaborators', count[0].n, limits.collaborators,
            `Your plan allows ${limits.collaborators} ${limits.collaborators === 1 ? 'person' : 'people'} per notebook. Upgrade or add a Team Seat to invite more.`);
        }
      }
      await query(`INSERT INTO notebook_members (notebook_id,user_id,role,invited_by) VALUES ($1,$2,$3,$4)
        ON CONFLICT (notebook_id,user_id) DO UPDATE SET role=EXCLUDED.role`, [req.params.id, target.id, role, req.uid]);
      return { target, isNew: !existing[0], title: row.title };
    });
    const { target, isNew, title } = result;
    if (isNew) {
      // Best effort: the share works even when email is down.
      const { rows: me } = await q('SELECT username,full_name FROM users WHERE id=$1', [req.uid]);
      const from = me[0]?.full_name || me[0]?.username || 'Someone';
      const link = `${C.SITE_URL}/notes?shared=${encodeURIComponent(req.params.id)}`;
      Promise.resolve(mail.send(target.email, `${from} shared "${title}" with you on Neronote`.slice(0, 140),
        `<p>${esc(from)} invited you to <b>${ROLE_TEXT[role]}</b> the notebook <b>${esc(title)}</b>.</p>
         <p><a href="${esc(link)}">Open it in Neronote</a></p>
         <p style="color:#666;font-size:12px">You're receiving this because someone shared a notebook with your Biswa Artifacts account.</p>`))
        .catch(e => console.warn('[neronote] invite email failed:', e.message));
    }
    const { email, ...safe } = target;
    void email;
    res.status(isNew ? 201 : 200).json({ member: { ...safe, role } });
  }));

  router.patch('/notes/notebooks/:id/members/:userId', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const target = userId(req.params.userId);
    const { role } = req.body || {};
    if (!MEMBER_ROLES.includes(role)) throw fail('Role must be viewer, commenter or editor');
    await notebookAccess(q, req.params.id, req.uid, 'owner');
    const { rowCount } = await q('UPDATE notebook_members SET role=$3 WHERE notebook_id=$1 AND user_id=$2', [req.params.id, target, role]);
    if (!rowCount) throw fail('Person not found', 404);
    res.json({ ok: true, role });
  }));

  /** The owner removes anyone; members may remove themselves (leave). */
  router.delete('/notes/notebooks/:id/members/:userId', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const target = userId(req.params.userId);
    const { role } = await notebookAccess(q, req.params.id, req.uid);
    if (role !== 'owner' && target !== req.uid) throw fail('Only the owner can remove other people', 403);
    const { rowCount } = await q('DELETE FROM notebook_members WHERE notebook_id=$1 AND user_id=$2', [req.params.id, target]);
    if (!rowCount) throw fail('Person not found', 404);
    res.json({ ok: true });
  }));

  // ── Comments ──────────────────────────────────────────────────────────────

  const COMMENT_COLS = `c.id, c.user_id, c.parent_id, c.body, c.quote, c.resolved, c.created_at, c.updated_at,
    u.username, u.full_name, u.avatar_version`;

  router.get('/notes/notebooks/:id/comments', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await notebookAccess(q, req.params.id, req.uid);
    const { rows } = await q(`SELECT ${COMMENT_COLS} FROM notebook_comments c LEFT JOIN users u ON u.id=c.user_id
      WHERE c.notebook_id=$1 ORDER BY c.created_at LIMIT 2000`, [req.params.id]);
    res.set('Cache-Control', 'no-store').json({ comments: rows });
  }));

  router.post('/notes/notebooks/:id/comments', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { body, quote, parent_id } = req.body || {};
    if (typeof body !== 'string' || !body.trim() || body.length > COMMENT_MAX) throw fail(`A comment needs 1–${COMMENT_MAX} characters`);
    if (quote !== undefined && quote !== null && (typeof quote !== 'string' || quote.length > QUOTE_MAX)) throw fail(`Quoted text can be at most ${QUOTE_MAX} characters`);
    await notebookAccess(q, req.params.id, req.uid, 'commenter');
    const { rows: recent } = await q(`SELECT COUNT(*)::int AS n FROM notebook_comments WHERE user_id=$1 AND created_at > now() - interval '1 minute'`, [req.uid]);
    if (recent[0].n >= COMMENTS_PER_MINUTE) throw fail('You are commenting too quickly. Wait a minute and try again.', 429);
    let parent = null;
    if (parent_id) {
      if (typeof parent_id !== 'string' || !UUID_RE.test(parent_id)) throw fail('Reply must belong to this notebook');
      const { rows } = await q('SELECT id,parent_id FROM notebook_comments WHERE id=$1 AND notebook_id=$2', [parent_id, req.params.id]);
      if (!rows[0]) throw fail('Reply must belong to this notebook');
      parent = rows[0].parent_id || rows[0].id; // keep threads one level deep
    }
    const { rows } = await q(`INSERT INTO notebook_comments (notebook_id,user_id,parent_id,body,quote) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [req.params.id, req.uid, parent, body.trim(), parent ? null : (quote?.trim() || null)]);
    const { rows: full } = await q(`SELECT ${COMMENT_COLS} FROM notebook_comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [rows[0].id]);
    res.status(201).json({ comment: full[0] });
  }));

  /** Authors edit their text; authors, editors and the owner resolve threads. */
  router.patch('/notes/notebooks/:id/comments/:cid', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.cid)) throw fail('Comment not found', 404);
    const { role } = await notebookAccess(q, req.params.id, req.uid, 'commenter');
    const { rows } = await q('SELECT user_id,parent_id FROM notebook_comments WHERE id=$1 AND notebook_id=$2', [req.params.cid, req.params.id]);
    const comment = rows[0];
    if (!comment) throw fail('Comment not found', 404);
    const { body, resolved } = req.body || {};
    if (body !== undefined) {
      if (comment.user_id !== req.uid) throw fail('You can only edit your own comments', 403);
      if (typeof body !== 'string' || !body.trim() || body.length > COMMENT_MAX) throw fail(`A comment needs 1–${COMMENT_MAX} characters`);
    }
    if (resolved !== undefined) {
      if (typeof resolved !== 'boolean') throw fail('resolved must be true or false');
      if (comment.parent_id) throw fail('Resolve the thread, not a reply');
      if (comment.user_id !== req.uid && !['editor', 'owner'].includes(role)) throw fail('Only editors, the owner or the author can resolve this', 403);
    }
    if (body === undefined && resolved === undefined) throw fail('Nothing to change');
    await q(`UPDATE notebook_comments SET
        body=COALESCE($3,body), resolved=COALESCE($4,resolved),
        resolved_by=CASE WHEN $4 IS NULL THEN resolved_by WHEN $4 THEN $5::uuid ELSE NULL END,
        updated_at=now()
      WHERE id=$1 AND notebook_id=$2`, [req.params.cid, req.params.id, body === undefined ? null : body.trim(), resolved ?? null, req.uid]);
    const { rows: full } = await q(`SELECT ${COMMENT_COLS} FROM notebook_comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [req.params.cid]);
    res.json({ comment: full[0] });
  }));

  /** Authors delete their own comments; the owner moderates all of them. Replies go with their thread. */
  router.delete('/notes/notebooks/:id/comments/:cid', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    if (!UUID_RE.test(req.params.cid)) throw fail('Comment not found', 404);
    const { role } = await notebookAccess(q, req.params.id, req.uid);
    const { rows } = await q('SELECT user_id FROM notebook_comments WHERE id=$1 AND notebook_id=$2', [req.params.cid, req.params.id]);
    if (!rows[0]) throw fail('Comment not found', 404);
    if (rows[0].user_id !== req.uid && role !== 'owner') throw fail('You can only delete your own comments', 403);
    await q('DELETE FROM notebook_comments WHERE id=$1 AND notebook_id=$2', [req.params.cid, req.params.id]);
    res.json({ ok: true });
  }));
};
