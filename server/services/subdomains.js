'use strict';
/** Serialize name claims across artifact publishing and notebook workspaces. Use in a transaction. */
async function claimSubdomain(query, slug, kind, id) {
  await query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['subdomain:' + slug]);
  const { rows } = await query(`SELECT 'artifact' AS kind,id FROM artifacts WHERE subdomain=$1
    UNION ALL SELECT 'workspace' AS kind,id FROM note_workspaces WHERE slug=$1`, [slug]);
  if (rows.some(row => row.kind !== kind || row.id !== id)) {
    throw Object.assign(new Error('That workspace/site name is already taken'), { status: 409 });
  }
}
module.exports = { claimSubdomain };
