'use strict';
/**
 * server/routes/lifecycle.js
 *   PATCH  /artifacts/:id/keep              owner marks an artifact "keep online"
 *   GET    /export/all.zip                  download all my work (artifacts, notes, diagrams, manifests)
 *   GET    /admin/archive?q=                archived artifacts (admin)
 *   POST   /admin/archive/:id/recover       put one back (admin; never auto-archived again)
 *   DELETE /admin/archive/:id               delete now (admin)
 *   GET    /admin/lifecycle/events?q=       audit log (admin)
 *   POST   /admin/lifecycle/run             run the lifecycle pass now (admin)
 */
const rateLimit = require('express-rate-limit');
const { buildZip, safeName } = require('../services/zip');
const lifecycle = require('../services/lifecycle');

const README = `Biswa Artifacts export
=====================

artifacts/<name>/        Your draft pages as full HTML files, plus style.css and script.js.
                         Open index.html in a browser. live/ holds the published version
                         when it differs from the draft. artifact.json has the details.
notes/                   Notebooks (the text you wrote) with notes.json details.
diagrams/                Diagrams as JSON (re-import or keep as a backup).
files.json, images.json  Your uploaded files and images with their links and sizes.

Secret values and API keys are never included in an export.
`;

const page = (title, body) => `<!doctype html><html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${String(title).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))}</title>
<link rel="stylesheet" href="style.css"></head>
<body>
${body}
<script src="script.js"></script>
</body></html>`;

module.exports = function register(router, { q, transaction, requireDB, requireAuth, requireAdmin, requireUUID, wrap }) {
  const fail = (message, status = 400) => Object.assign(new Error(message), { status });
  const exportLimit = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
    keyGenerator: req => req.uid || req.ip, message: { error: 'Too many exports. Try again in an hour.' },
  });

  router.patch('/artifacts/:id/keep', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    if (typeof req.body?.keep !== 'boolean') throw fail('keep must be true or false');
    const { rows } = await q('UPDATE artifacts SET keep_online=$1 WHERE id=$2 AND user_id=$3 RETURNING id,keep_online', [req.body.keep, req.params.id, req.uid]);
    if (!rows[0]) throw fail('Artifact not found', 404);
    res.json({ ok: true, keep: rows[0].keep_online });
  }));

  router.get('/export/all.zip', requireDB, requireAuth, exportLimit, wrap(async (req, res) => {
    const [arts, notes, diagrams, files, images] = await Promise.all([
      q(`SELECT id,name,type,pages,css,js,live_pages,live_css,live_js,subdomain,status,keep_online,created_at,updated_at,published_at
         FROM artifacts WHERE user_id=$1 ORDER BY updated_at DESC`, [req.uid]),
      q(`SELECT n.id,n.title,n.slug,n.body,n.published,n.created_at,n.updated_at FROM notebooks n
         JOIN note_workspaces w ON w.id=n.workspace_id WHERE w.user_id=$1 ORDER BY n.updated_at DESC`, [req.uid]),
      q('SELECT id,title,data,created_at,updated_at FROM diagrams WHERE user_id=$1 ORDER BY updated_at DESC', [req.uid]),
      q("SELECT name,size,mime,key,created_at FROM files WHERE user_id=$1 AND status='ready' ORDER BY created_at DESC", [req.uid]),
      q('SELECT name,url,bytes,created_at FROM images WHERE user_id=$1 ORDER BY created_at DESC', [req.uid]),
    ]);
    const entries = [{ name: 'README.txt', data: README }];
    for (const a of arts.rows) {
      const dir = `artifacts/${safeName(a.name, 'artifact')}-${a.id.slice(0, 8)}`;
      for (const p of a.pages || []) entries.push({ name: `${dir}/${safeName(p.n, 'page.html')}`, data: page(a.name, p.h) });
      entries.push({ name: `${dir}/style.css`, data: a.css || '' }, { name: `${dir}/script.js`, data: a.js || '' });
      const liveDiffers = a.live_pages && JSON.stringify([a.live_pages, a.live_css, a.live_js]) !== JSON.stringify([a.pages, a.css, a.js]);
      if (liveDiffers) {
        for (const p of a.live_pages) entries.push({ name: `${dir}/live/${safeName(p.n, 'page.html')}`, data: page(a.name, p.h) });
        entries.push({ name: `${dir}/live/style.css`, data: a.live_css || '' }, { name: `${dir}/live/script.js`, data: a.live_js || '' });
      }
      entries.push({ name: `${dir}/artifact.json`, data: JSON.stringify({
        id: a.id, name: a.name, type: a.type, subdomain: a.subdomain, status: a.status, keepOnline: a.keep_online,
        created: a.created_at, updated: a.updated_at, published: a.published_at,
      }, null, 2) });
    }
    for (const n of notes.rows) entries.push({ name: `notes/${safeName(n.slug || n.title, 'note')}.md`, data: n.body || '' });
    if (notes.rows.length) entries.push({ name: 'notes/notes.json', data: JSON.stringify(notes.rows.map(({ body, ...n }) => n), null, 2) });
    for (const d of diagrams.rows) entries.push({ name: `diagrams/${safeName(d.title, 'diagram')}-${d.id.slice(0, 8)}.json`, data: JSON.stringify(d, null, 2) });
    entries.push({ name: 'files.json', data: JSON.stringify(files.rows, null, 2) }, { name: 'images.json', data: JSON.stringify(images.rows, null, 2) });

    const zip = buildZip(entries);
    const stamp = new Date().toISOString().slice(0, 10);
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="biswa-export-${stamp}.zip"`,
      'Cache-Control': 'no-store',
    });
    res.send(zip);
  }));

  // ── Admin ────────────────────────────────────────────────────────────────
  router.get('/admin/archive', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
    const term = String(req.query.q || '').slice(0, 100);
    const { rows } = await q(
      `SELECT x.id,x.name,x.subdomain,x.reason,x.archived_at,x.purge_after,
              jsonb_array_length(x.versions) AS versions, u.id AS user_id,u.username,u.email
       FROM archived_artifacts x JOIN users u ON u.id=x.user_id
       WHERE $1='' OR x.name ILIKE '%'||$1||'%' OR u.username ILIKE '%'||$1||'%' OR u.email ILIKE '%'||$1||'%'
       ORDER BY x.archived_at DESC LIMIT 300`, [term]);
    res.json({ archived: rows });
  }));

  router.post('/admin/archive/:id/recover', requireDB, requireAuth, requireAdmin, requireUUID, wrap(async (req, res) => {
    const result = await transaction(async query => {
      const { rows } = await query('SELECT user_id FROM archived_artifacts WHERE id=$1', [req.params.id]);
      if (!rows[0]) throw fail('Archived artifact not found', 404);
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [rows[0].user_id]);
      return lifecycle.restoreArchived(query, req.params.id, { actorId: req.uid, exempt: true });
    });
    if (!result) throw fail('Archived artifact not found', 404);
    res.json({ ok: true, ...result });
  }));

  router.delete('/admin/archive/:id', requireDB, requireAuth, requireAdmin, requireUUID, wrap(async (req, res) => {
    const done = await transaction(query => lifecycle.purgeArchived(query, req.params.id, { actorId: req.uid, reason: 'admin' }));
    if (!done) throw fail('Archived artifact not found', 404);
    res.json({ ok: true });
  }));

  router.get('/admin/lifecycle/events', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
    const term = String(req.query.q || '').slice(0, 100);
    const { rows } = await q(
      `SELECT e.id,e.action,e.artifact_id,e.artifact_name,e.detail,e.created_at,
              u.username, a.username AS actor
       FROM lifecycle_events e LEFT JOIN users u ON u.id=e.user_id LEFT JOIN users a ON a.id=e.actor_id
       WHERE $1='' OR u.username ILIKE '%'||$1||'%' OR e.artifact_name ILIKE '%'||$1||'%' OR e.action=$1
       ORDER BY e.created_at DESC LIMIT 300`, [term]);
    res.json({ events: rows });
  }));

  router.post('/admin/lifecycle/run', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
    const summary = await lifecycle.runLifecycle({ actorId: req.uid });
    res.json({ ok: true, summary });
  }));
};
