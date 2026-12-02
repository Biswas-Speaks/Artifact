'use strict';
const crypto = require('crypto');
const C = require('../config');
const { claimSubdomain } = require('../services/subdomains');
const { validateSubdomain } = require('../names');
const { getEntitlements } = require('../entitlements');
const { limitError } = require('../services/limits');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const noteSlug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80;
const colors = ['blue', 'red', 'green', 'silver', 'amber', 'violet', 'golden', 'coral'];
const animals = ['jackal', 'hunter', 'otter', 'falcon', 'tiger', 'panda', 'fox', 'owl'];
function randomName() { return `${colors[crypto.randomInt(colors.length)]}-${animals[crypto.randomInt(animals.length)]}-${crypto.randomBytes(3).toString('hex')}`; }
function notebookUrl(workspace, slug) {
  return `${C.PROTO}://${workspace}.${C.BASE}${C.PPORT ? ':' + C.PPORT : ''}/${encodeURIComponent(slug)}`;
}
module.exports = function register(router, { q, transaction, requireDB, requireAuth, requireUUID, requireVerified, wrap }) {
  async function workspace(uid, query = q) {
    const { rows } = await query('SELECT id,slug,name FROM note_workspaces WHERE user_id=$1', [uid]);
    if (!rows[0]) throw fail('Create your notes workspace first', 404);
    return rows[0];
  }
  router.get('/notes/workspace', requireDB, requireAuth, wrap(async (req, res) => res.json({ workspace: await workspace(req.uid) })));
  router.post('/notes/workspace', requireDB, requireAuth, wrap(async (req, res) => {
    const result = await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
      const existing = await query('SELECT id,slug,name FROM note_workspaces WHERE user_id=$1', [req.uid]);
      if (existing.rows[0]) return existing.rows[0];
      const id = crypto.randomUUID();
      for (let attempt = 0; attempt < 5; attempt++) {
        const slug = randomName();
        try { await claimSubdomain(query, slug, 'workspace', id); } catch (error) { if (error.status === 409) continue; throw error; }
        const { rows } = await query('INSERT INTO note_workspaces (id,user_id,slug,name) VALUES ($1,$2,$3,$4) RETURNING id,slug,name', [id, req.uid, slug, slug.replaceAll('-', ' ')]);
        return rows[0];
      }
      throw fail('Unable to allocate a workspace name; retry', 409);
    });
    res.status(201).json({ workspace: result });
  }));
  router.patch('/notes/workspace', requireDB, requireAuth, wrap(async (req, res) => {
    const { slug, name } = req.body || {};
    const valid = validateSubdomain(slug);
    if (typeof slug !== 'string' || slug !== slug.toLowerCase().trim() || !valid.ok || typeof name !== 'string' || !name.trim() || name.length > 100) throw fail(valid.reason || 'Provide a name and lowercase workspace slug');
    const result = await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
      const current = await workspace(req.uid, query);
      await claimSubdomain(query, slug, 'workspace', current.id);
      const { rows } = await query('UPDATE note_workspaces SET name=$1,slug=$2,updated_at=now() WHERE id=$3 RETURNING id,slug,name', [name.trim(), slug, current.id]);
      return rows[0];
    });
    res.json({ workspace: result });
  }));
  router.get('/notes/notebooks', requireDB, requireAuth, wrap(async (req, res) => {
    const ws = await workspace(req.uid);
    const { rows } = await q('SELECT id,title,slug,revision,published,updated_at FROM notebooks WHERE workspace_id=$1 ORDER BY updated_at DESC', [ws.id]);
    res.json({ notebooks: rows.map(n => ({ ...n, url: notebookUrl(ws.slug, n.slug) })) });
  }));
  router.post('/notes/notebooks', requireDB, requireAuth, wrap(async (req, res) => {
    const title = req.body?.title;
    const slug = req.body?.slug || 'notebook-' + crypto.randomBytes(4).toString('hex');
    if (typeof title !== 'string' || !title.trim() || title.length > 200 || !noteSlug(slug)) throw fail('Provide a title and valid notebook slug');
    const result = await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
      const ws = await workspace(req.uid, query);
      const count = await query('SELECT COUNT(*)::int AS n FROM notebooks WHERE workspace_id=$1', [ws.id]);
      const { limits } = await getEntitlements(req.uid, query);
      if (count.rows[0].n >= limits.notebooks) throw limitError('notebooks', count.rows[0].n, limits.notebooks);
      const { rows } = await query('INSERT INTO notebooks (workspace_id,title,slug) VALUES ($1,$2,$3) RETURNING *', [ws.id, title.trim(), slug]);
      return { ...rows[0], url: notebookUrl(ws.slug, slug) };
    });
    res.status(201).json({ notebook: result });
  }));
  router.get('/notes/notebooks/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const ws = await workspace(req.uid);
    const { rows } = await q('SELECT * FROM notebooks WHERE id=$1 AND workspace_id=$2', [req.params.id, ws.id]);
    if (!rows[0]) throw fail('Notebook not found', 404);
    res.set('Cache-Control', 'no-store').json({ notebook: { ...rows[0], url: notebookUrl(ws.slug, rows[0].slug) } });
  }));
  router.put('/notes/notebooks/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { title, slug, body, revision } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || title.length > 200 || !noteSlug(slug) || typeof body !== 'string' || Buffer.byteLength(body) > C.MAX_NOTEBOOK_BYTES || !Number.isSafeInteger(revision) || revision < 1) throw fail('Invalid title, slug, body size or revision');
    const ws = await workspace(req.uid);
    const { rows } = await q('UPDATE notebooks SET title=$1,slug=$2,body=$3,revision=revision+1,updated_at=now() WHERE id=$4 AND workspace_id=$5 AND revision=$6 RETURNING *', [title.trim(), slug, body, req.params.id, ws.id, revision]);
    if (!rows[0]) throw fail('Notebook changed or is unavailable. Reload before saving; keep a copy of your edits.', 409);
    res.json({ notebook: { ...rows[0], url: notebookUrl(ws.slug, rows[0].slug) } });
  }));
  for (const action of ['publish', 'unpublish']) router.post(`/notes/notebooks/:id/${action}`, requireDB, requireAuth, requireUUID, requireVerified, wrap(async (req, res) => {
    const ws = await workspace(req.uid);
    const revision = req.body?.revision;
    if (!Number.isSafeInteger(revision)) throw fail('Expected current notebook revision');
    const { rows } = await q(`UPDATE notebooks SET published=$1,live_body=CASE WHEN $1 THEN body ELSE NULL END,
      live_title=CASE WHEN $1 THEN title ELSE NULL END,revision=revision+1,updated_at=now()
      WHERE id=$2 AND workspace_id=$3 AND revision=$4 RETURNING *`, [action === 'publish', req.params.id, ws.id, revision]);
    if (!rows[0]) throw fail('Notebook changed; reload before publishing', 409);
    res.json({ notebook: { ...rows[0], url: notebookUrl(ws.slug, rows[0].slug) } });
  }));
  router.delete('/notes/notebooks/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const ws = await workspace(req.uid);
    const { rowCount } = await q('DELETE FROM notebooks WHERE id=$1 AND workspace_id=$2', [req.params.id, ws.id]);
    if (!rowCount) throw fail('Notebook not found', 404);
    res.json({ ok: true });
  }));
};
module.exports.randomName = randomName;
module.exports.noteSlug = noteSlug;
module.exports.notebookUrl = notebookUrl;
