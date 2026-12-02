'use strict';
/**
 * server/services/lifecycle.js
 * What happens when a plan (or add-on) runs out.
 *
 *   day 0      plan ends → GRACE (entitlements keep the paid limits; banner + email)
 *   day 5      limits drop → published sites above the limit go offline at once
 *              (marked lifecycle_unpublished_at; nothing is deleted)
 *   day 5+10   artifacts above the limit are ARCHIVED: moved, with versions,
 *              collaborators and comments, into archived_artifacts
 *   +90 days   archived rows are PURGED for good
 *
 * Which ones stay: artifacts the user marked "keep online" first, then admin-
 * recovered ones, then the most recently edited. Whenever limits rise again
 * (renewal, add-on, admin grant) the same reconcile step brings offline sites
 * back online and restores archived artifacts while there is room.
 *
 * Every change is written to lifecycle_events. The hourly job is guarded by a
 * PostgreSQL advisory lock so only one server instance runs it at a time.
 */
const C = require('../config');
const db = require('../db');
const { getEntitlements } = require('../entitlements');
const { notify } = require('./notices');

const DAY = 86400000;
const LOCK_KEY = 74_210_551; // arbitrary, constant advisory-lock id
const L = () => C.LIFECYCLE;

async function logEvent(query, { userId = null, artifactId = null, name = null, action, detail = {}, actorId = null }) {
  await query(
    `INSERT INTO lifecycle_events (user_id,artifact_id,artifact_name,action,detail,actor_id) VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId, artifactId, name, action, JSON.stringify(detail), actorId]);
}

/** Move one artifact (and its history) into the archive. Caller holds the user lock. */
async function archiveArtifact(query, artifactId, { reason = 'plan_expired', actorId = null, now = new Date() } = {}) {
  const { rows } = await query('SELECT * FROM artifacts WHERE id=$1 FOR UPDATE', [artifactId]);
  const art = rows[0];
  if (!art) return null;
  const [versions, collaborators, comments] = await Promise.all([
    query('SELECT * FROM artifact_versions WHERE artifact_id=$1 ORDER BY created_at', [artifactId]),
    query('SELECT * FROM artifact_collaborators WHERE artifact_id=$1', [artifactId]),
    query('SELECT * FROM artifact_comments WHERE artifact_id=$1 ORDER BY created_at', [artifactId]),
  ]);
  const purgeAfter = new Date(now.getTime() + L().purgeDays * DAY);
  // An archived site is offline; it is marked so a later restore can bring it back online.
  if (art.status === 'published' || art.review_status === 'pending') {
    art.status = 'draft'; art.review_status = 'approved'; art.lifecycle_unpublished_at = now;
  }
  await query(
    `INSERT INTO archived_artifacts (id,user_id,name,subdomain,artifact,versions,collaborators,comments,reason,archived_at,purge_after)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [art.id, art.user_id, art.name, art.subdomain, JSON.stringify(art), JSON.stringify(versions.rows),
      JSON.stringify(collaborators.rows), JSON.stringify(comments.rows), reason, now, purgeAfter]);
  await query('DELETE FROM artifacts WHERE id=$1', [artifactId]);
  await logEvent(query, { userId: art.user_id, artifactId: art.id, name: art.name, action: 'archived', detail: { reason, purgeAfter }, actorId });
  return { id: art.id, name: art.name, purgeAfter };
}

/** Put an archived artifact back. Its subdomain is dropped if someone took it meanwhile. */
async function restoreArchived(query, archivedId, { actorId = null, exempt = false } = {}) {
  const { rows } = await query('SELECT * FROM archived_artifacts WHERE id=$1 FOR UPDATE', [archivedId]);
  const row = rows[0];
  if (!row) return null;
  const art = { ...row.artifact, user_id: row.user_id, lifecycle_exempt: exempt || !!row.artifact.lifecycle_exempt };
  let subdomainLost = false;
  if (art.subdomain) {
    const { rows: taken } = await query(
      `SELECT 1 FROM artifacts WHERE subdomain=$1 UNION ALL SELECT 1 FROM note_workspaces WHERE slug=$1 LIMIT 1`, [art.subdomain]);
    if (taken[0]) { art.subdomain = null; art.status = 'draft'; art.lifecycle_unpublished_at = null; subdomainLost = true; }
  }
  await query('INSERT INTO artifacts SELECT * FROM jsonb_populate_record(NULL::artifacts, $1::jsonb)', [JSON.stringify(art)]);
  if (row.versions.length) {
    await query('INSERT INTO artifact_versions SELECT * FROM jsonb_populate_recordset(NULL::artifact_versions, $1::jsonb) ON CONFLICT DO NOTHING',
      [JSON.stringify(row.versions)]);
  }
  if (row.collaborators.length) {
    await query(`INSERT INTO artifact_collaborators
      SELECT r.id, r.artifact_id, r.user_id, r.role,
             CASE WHEN EXISTS (SELECT 1 FROM users WHERE id=r.invited_by) THEN r.invited_by END, r.created_at
      FROM jsonb_populate_recordset(NULL::artifact_collaborators, $1::jsonb) r
      WHERE EXISTS (SELECT 1 FROM users WHERE id=r.user_id) AND r.user_id <> $2
      ON CONFLICT DO NOTHING`, [JSON.stringify(row.collaborators), row.user_id]);
  }
  // Comments: keep a reply only if its author still exists and its parent came back.
  const kept = new Set();
  for (const c of row.comments) {
    if (c.parent_id && !kept.has(c.parent_id)) continue;
    const { rowCount } = await query(
      `INSERT INTO artifact_comments SELECT * FROM jsonb_populate_record(NULL::artifact_comments, $1::jsonb) r
       WHERE EXISTS (SELECT 1 FROM users WHERE id=r.user_id) ON CONFLICT DO NOTHING`, [JSON.stringify(c)]);
    if (rowCount) kept.add(c.id);
  }
  await query('DELETE FROM archived_artifacts WHERE id=$1', [archivedId]);
  await logEvent(query, { userId: row.user_id, artifactId: row.id, name: row.name, action: 'restored', detail: { subdomainLost, exempt }, actorId });
  return { id: row.id, name: row.name, subdomainLost };
}

async function purgeArchived(query, archivedId, { actorId = null, reason = 'hold_expired' } = {}) {
  const { rows } = await query('DELETE FROM archived_artifacts WHERE id=$1 RETURNING id,user_id,name', [archivedId]);
  if (!rows[0]) return null;
  await query('DELETE FROM secret_proxy_routes WHERE artifact_id=$1', [rows[0].id]);
  await logEvent(query, { userId: rows[0].user_id, artifactId: rows[0].id, name: rows[0].name, action: 'purged', detail: { reason }, actorId });
  return rows[0];
}

/**
 * Bring one user's account in line with their current limits.
 * Takes the same user-row lock as every quota writer.
 */
async function reconcileUser(uid, { actorId = null, now = new Date() } = {}) {
  const out = { unpublished: [], republished: [], archived: [], restored: [], archiveScheduledAt: null };
  await db.transaction(async query => {
    const { rows: users } = await query('SELECT id,over_artifacts_since FROM users WHERE id=$1 FOR UPDATE', [uid]);
    if (!users[0]) return;
    const { limits } = await getEntitlements(uid, query);

    // 1. Artifacts above the limit: schedule, then archive after the waiting period.
    const { rows: owned } = await query(
      `SELECT id,name,lifecycle_exempt FROM artifacts WHERE user_id=$1
       ORDER BY keep_online DESC, lifecycle_exempt DESC, updated_at DESC`, [uid]);
    // Only artifacts that may actually be archived count (admin-recovered ones never are).
    const archivable = owned.slice(Math.max(0, limits.artifacts)).filter(a => !a.lifecycle_exempt);
    const excess = owned.length > limits.artifacts ? archivable.length : owned.length - limits.artifacts;
    if (excess > 0) {
      let since = users[0].over_artifacts_since;
      if (!since) {
        since = now;
        await query('UPDATE users SET over_artifacts_since=$2 WHERE id=$1', [uid, now]);
        await logEvent(query, { userId: uid, action: 'archive_scheduled', detail: { excess, limit: limits.artifacts }, actorId });
      }
      const archiveAt = new Date(new Date(since).getTime() + L().archiveDays * DAY);
      out.archiveScheduledAt = archiveAt;
      out.since = since; out.excess = excess;
      if (now >= archiveAt) {
        for (const a of archivable) {
          const done = await archiveArtifact(query, a.id, { actorId, now });
          if (done) out.archived.push(done.name);
        }
        await query('UPDATE users SET over_artifacts_since=NULL WHERE id=$1', [uid]);
        out.archiveScheduledAt = null;
      }
    } else {
      if (users[0].over_artifacts_since) await query('UPDATE users SET over_artifacts_since=NULL WHERE id=$1', [uid]);
      // Room again: restore archived artifacts, newest archive first.
      const room = Math.max(0, limits.artifacts - owned.length);
      const { rows: archived } = room ? await query(
        'SELECT id FROM archived_artifacts WHERE user_id=$1 ORDER BY archived_at DESC LIMIT $2', [uid, room]) : { rows: [] };
      for (const a of archived) {
        const done = await restoreArchived(query, a.id, { actorId });
        if (done) out.restored.push(done.name);
      }
    }
    // 2. Published sites above the limit go offline (keep-marked and recent stay).
    const { rows: live } = await query(
      `SELECT id,name FROM artifacts WHERE user_id=$1 AND (status='published' OR review_status='pending')
       ORDER BY keep_online DESC, lifecycle_exempt DESC, updated_at DESC`, [uid]);
    if (live.length > limits.published) {
      for (const a of live.slice(limits.published)) {
        await query(`UPDATE artifacts SET status='draft',review_status='approved',lifecycle_unpublished_at=$2 WHERE id=$1`, [a.id, now]);
        await logEvent(query, { userId: uid, artifactId: a.id, name: a.name, action: 'unpublished', detail: { limit: limits.published }, actorId });
        out.unpublished.push(a.name);
      }
    } else {
      // Room again: bring back sites this process took offline.
      const { rows: back } = await query(
        `SELECT id,name FROM artifacts WHERE user_id=$1 AND lifecycle_unpublished_at IS NOT NULL
           AND status='draft' AND subdomain IS NOT NULL AND live_pages IS NOT NULL
         ORDER BY keep_online DESC, updated_at DESC LIMIT $2`, [uid, limits.published - live.length]);
      for (const a of back) {
        await query(`UPDATE artifacts SET status='published',lifecycle_unpublished_at=NULL WHERE id=$1`, [a.id]);
        await logEvent(query, { userId: uid, artifactId: a.id, name: a.name, action: 'republished', actorId });
        out.republished.push(a.name);
      }
    }

  });

  // Emails after commit (a failed mail never rolls back the change).
  const tasks = [];
  if (out.unpublished.length) tasks.push(notify(uid, 'unpublished', now.toISOString().slice(0, 13), { names: out.unpublished }));
  if (out.archived.length) tasks.push(notify(uid, 'archived', now.toISOString().slice(0, 13), { names: out.archived, purgeAt: new Date(now.getTime() + L().purgeDays * DAY) }));
  if (out.archiveScheduledAt) {
    const ref = new Date(out.since).toISOString();
    tasks.push(notify(uid, 'archive_scheduled', ref, { count: out.excess, archiveAt: out.archiveScheduledAt }));
    if (out.archiveScheduledAt.getTime() - now.getTime() <= 3 * DAY) tasks.push(notify(uid, 'archive_soon', ref, { archiveAt: out.archiveScheduledAt }));
  }
  await Promise.allSettled(tasks);
  return out;
}

/** Fire-and-forget reconcile after a purchase, refund, cancel or admin change. */
function reconcileSoon(uid, actorId = null) {
  setImmediate(() => reconcileUser(uid, { actorId }).catch(err => console.error('[lifecycle] reconcile failed:', err.message)));
}

/** Reminder emails that depend only on dates. */
async function sendReminders(now = new Date()) {
  const graceMs = L().graceDays * DAY;
  // Latest subscription per user that is still nominally active.
  const { rows: subs } = await db.q(
    `SELECT DISTINCT ON (s.user_id) s.user_id, s.plan_id, s.current_period_end
     FROM subscriptions s WHERE s.status='active' AND s.plan_id <> 'free'
       AND s.current_period_end BETWEEN $1::timestamptz - make_interval(days => $2::int) AND $1::timestamptz + interval '7 days'
     ORDER BY s.user_id, s.created_at DESC`, [now, L().graceDays]);
  for (const s of subs) {
    const end = new Date(s.current_period_end);
    const plan = C.getPlan(s.plan_id).name;
    const ref = end.toISOString();
    const msLeft = end.getTime() - now.getTime();
    if (msLeft > 0) {
      const days = Math.ceil(msLeft / DAY);
      const bucket = days <= 1 ? 1 : days <= 3 ? 3 : 7;
      await notify(s.user_id, 'plan_ending', `${ref}#${bucket}`, { plan, days, endsAt: end });
    } else {
      const graceEndsAt = new Date(end.getTime() + graceMs);
      await notify(s.user_id, 'grace_started', ref, { plan, endsAt: end, graceEndsAt });
      if (graceEndsAt.getTime() - now.getTime() <= DAY) await notify(s.user_id, 'grace_last_day', ref, { graceEndsAt });
    }
  }
  const { rows: addons } = await db.q(
    `SELECT id,user_id,name,expires_at FROM user_addons
     WHERE status='active' AND expires_at > $1 AND expires_at <= $1::timestamptz + interval '1 day'`, [now]);
  for (const a of addons) await notify(a.user_id, 'addon_ending', a.id, { name: a.name, endsAt: a.expires_at });
}

/** One full pass: reconcile every account that may be over or under its limits, then purge. */
async function runLifecycle({ actorId = null, now = new Date() } = {}) {
  const client = await db.pool.connect();
  let locked = false;
  try {
    ({ rows: [{ locked }] } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY]));
    if (!locked) return { skipped: true };
    const free = C.PLAN_BY_ID.free;
    const { rows: candidates } = await client.query(
      `SELECT u.id FROM users u
       WHERE u.over_artifacts_since IS NOT NULL
          OR EXISTS (SELECT 1 FROM archived_artifacts x WHERE x.user_id=u.id)
          OR EXISTS (SELECT 1 FROM artifacts a WHERE a.user_id=u.id AND a.lifecycle_unpublished_at IS NOT NULL)
          OR (SELECT COUNT(*) FROM artifacts a WHERE a.user_id=u.id) > LEAST($1::int, COALESCE(u.max_artifacts, $1::int))
          OR (SELECT COUNT(*) FROM artifacts a WHERE a.user_id=u.id AND (a.status='published' OR a.review_status='pending'))
             > LEAST($2::int, COALESCE(u.max_published, $2::int))`,
      [free.artifacts, Math.min(free.published, free.artifacts)]);
    const summary = { users: candidates.length, unpublished: 0, republished: 0, archived: 0, restored: 0, purged: 0, errors: 0 };
    for (const { id } of candidates) {
      try {
        const r = await reconcileUser(id, { actorId, now });
        summary.unpublished += r.unpublished.length; summary.republished += r.republished.length;
        summary.archived += r.archived.length; summary.restored += r.restored.length;
      } catch (err) { summary.errors++; console.error('[lifecycle] user', id, err.message); }
    }
    // Purge archives past their hold, grouped per user for one email each.
    // Permanent deletion only when LIFECYCLE_PURGE=true; otherwise archives are kept.
    const { rows: due } = L().purge
      ? await client.query('SELECT id,user_id FROM archived_artifacts WHERE purge_after <= $1 ORDER BY user_id', [now])
      : { rows: [] };
    const purgedBy = new Map();
    for (const row of due) {
      const done = await db.transaction(query => purgeArchived(query, row.id, { actorId }));
      if (done) { summary.purged++; purgedBy.set(row.user_id, [...(purgedBy.get(row.user_id) || []), done.name]); }
    }
    for (const [userId, names] of purgedBy) await notify(userId, 'purged', now.toISOString().slice(0, 10), { names }).catch(() => {});
    await sendReminders(now).catch(err => { summary.errors++; console.error('[lifecycle] reminders:', err.message); });
    if (summary.unpublished || summary.archived || summary.purged || summary.restored || summary.republished) {
      console.log('[lifecycle]', JSON.stringify(summary));
    }
    return summary;
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
}

/** Status for the signed-in user's banner. */
async function lifecycleStatus(uid, entitlement) {
  const [{ rows: u }, { rows: off }, { rows: archived }] = await Promise.all([
    db.q('SELECT over_artifacts_since FROM users WHERE id=$1', [uid]),
    db.q('SELECT COUNT(*)::int AS n FROM artifacts WHERE user_id=$1 AND lifecycle_unpublished_at IS NOT NULL AND status=\'draft\'', [uid]),
    db.q('SELECT id,name,archived_at,purge_after FROM archived_artifacts WHERE user_id=$1 ORDER BY archived_at DESC LIMIT 50', [uid]),
  ]);
  const since = u[0]?.over_artifacts_since;
  return {
    inGrace: !!entitlement.inGrace,
    planEndedAt: entitlement.inGrace ? entitlement.expiresAt : null,
    graceEndsAt: entitlement.graceEndsAt,
    archiveAt: since ? new Date(new Date(since).getTime() + L().archiveDays * DAY).toISOString() : null,
    offlineSites: off[0].n,
    archived,
  };
}

let timer = null;
function start() {
  if (!L().enabled) { console.log('[lifecycle] automatic expiry job is off (set LIFECYCLE_ENABLED=true on the live server to turn it on)'); return; }
  if (timer) return;
  const tick = () => runLifecycle().catch(err => console.error('[lifecycle] run failed:', err.message));
  setTimeout(tick, 60_000).unref();
  timer = setInterval(tick, L().intervalMin * 60_000);
  timer.unref();
  console.log(`[lifecycle] scheduled every ${L().intervalMin} min (grace ${L().graceDays}d, archive +${L().archiveDays}d, purge ${L().purge ? `+${L().purgeDays}d` : 'off'})`);
}

module.exports = {
  start, runLifecycle, reconcileUser, reconcileSoon, lifecycleStatus, sendReminders,
  archiveArtifact, restoreArchived, purgeArchived, logEvent,
};
