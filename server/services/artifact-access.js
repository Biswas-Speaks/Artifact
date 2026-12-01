'use strict';

const { q } = require('../db');

/** Owners manage publication; editors modify drafts; viewers can read/comment. */
async function artifactAccess(id, uid, mode = 'read', query = q) {
  const { rows } = await query(`SELECT a.user_id,
    CASE WHEN a.user_id=$2 THEN 'owner' ELSE c.role END AS access_role
    FROM artifacts a LEFT JOIN artifact_collaborators c
      ON c.artifact_id=a.id AND c.user_id=$2 WHERE a.id=$1`, [id, uid]);
  const access = rows[0];
  if (!access?.access_role) throw Object.assign(new Error('Artifact not found'), { status: 404 });
  if ((mode === 'owner' && access.access_role !== 'owner') ||
      (mode === 'write' && !['owner', 'editor'].includes(access.access_role))) {
    throw Object.assign(new Error('You do not have permission for this action'), { status: 403 });
  }
  return access;
}

module.exports = { artifactAccess };
