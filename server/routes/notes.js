'use strict';
const crypto = require('crypto');
const C = require('../config');
const { claimSubdomain } = require('../services/subdomains');
const { validateSubdomain } = require('../names');
const { getEntitlements } = require('../entitlements');
const { limitError } = require('../services/limits');
const noteStyle = require('../services/note-style');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const noteSlug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80;
const colors = ['blue', 'red', 'green', 'silver', 'amber', 'violet', 'golden', 'coral'];
const animals = ['jackal', 'hunter', 'otter', 'falcon', 'tiger', 'panda', 'fox', 'owl'];
function randomName() { return `${colors[crypto.randomInt(colors.length)]}-${animals[crypto.randomInt(animals.length)]}-${crypto.randomBytes(3).toString('hex')}`; }
function notebookUrl(workspace, slug) {
  return `${C.PROTO}://${workspace}.${C.BASE}${C.PPORT ? ':' + C.PPORT : ''}/${encodeURIComponent(slug)}`;
}
const ROLES = Object.freeze({ viewer: 1, commenter: 2, editor: 3, owner: 4 });
const MEMBER_ROLES = ['viewer', 'commenter', 'editor'];
const atLeast = (role, needed) => (ROLES[role] || 0) >= ROLES[needed];

/**
 * A notebook plus the caller's role on it: 'owner' (the workspace owner),
 * or the member role. Anyone else gets 404, so a notebook's existence is not
 * revealed. Notebooks of banned or deactivated owners are unavailable.
 */
async function notebookAccess(query, id, uid, needed = 'viewer') {
  const { rows } = await query(
    `SELECT n.*, w.slug AS ws_slug, w.user_id AS owner_id, m.role AS member_role
     FROM notebooks n JOIN note_workspaces w ON w.id=n.workspace_id
     JOIN users o ON o.id=w.user_id AND o.active=TRUE AND o.banned=FALSE
     LEFT JOIN notebook_members m ON m.notebook_id=n.id AND m.user_id=$2
     WHERE n.id=$1`, [id, uid]);
  const row = rows[0];
  const role = row && (row.owner_id === uid ? 'owner' : row.member_role);
  if (!role) throw fail('Notebook not found', 404);
  if (!atLeast(role, needed)) {
    throw fail({ commenter: 'You can view this notebook but not comment on it', editor: 'You can comment on this notebook but not edit it', owner: 'Only the notebook owner can do that' }[needed], 403);
  }
  return { row, role };
}
function present(row, role) {
  const { ws_slug, owner_id, member_role, ...notebook } = row;
  void member_role;
  return { ...notebook, role, owner_id, url: notebookUrl(ws_slug, row.slug) };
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
    const { rows } = await q(`SELECT n.id,n.title,n.slug,n.revision,n.published,n.updated_at,
        (SELECT COUNT(*)::int FROM notebook_members m WHERE m.notebook_id=n.id) AS members
      FROM notebooks n WHERE n.workspace_id=$1 ORDER BY n.updated_at DESC`, [ws.id]);
    res.json({ notebooks: rows.map(n => ({ ...n, role: 'owner', url: notebookUrl(ws.slug, n.slug) })) });
  }));
  /** Notebooks other people shared with me (works without a workspace of my own). */
  router.get('/notes/shared', requireDB, requireAuth, wrap(async (req, res) => {
    const { rows } = await q(`SELECT n.id,n.title,n.slug,n.revision,n.published,n.updated_at,m.role,w.slug AS ws_slug,
        o.username AS owner_username, o.full_name AS owner_name
      FROM notebook_members m JOIN notebooks n ON n.id=m.notebook_id
      JOIN note_workspaces w ON w.id=n.workspace_id
      JOIN users o ON o.id=w.user_id AND o.active=TRUE AND o.banned=FALSE
      WHERE m.user_id=$1 ORDER BY n.updated_at DESC LIMIT 500`, [req.uid]);
    res.json({ notebooks: rows.map(({ ws_slug, ...n }) => ({ ...n, url: notebookUrl(ws_slug, n.slug) })) });
  }));
  router.post('/notes/notebooks', requireDB, requireAuth, wrap(async (req, res) => {
    const title = req.body?.title;
    const slug = req.body?.slug || 'notebook-' + crypto.randomBytes(4).toString('hex');
    const template = req.body?.template;
    if (typeof title !== 'string' || !title.trim() || title.length > 200 || !noteSlug(slug)) throw fail('Provide a title and valid notebook slug');
    if (template !== undefined && (typeof template !== 'string' || template.length > 64)) throw fail('Unknown template');
    const result = await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
      const ws = await workspace(req.uid, query);
      const count = await query('SELECT COUNT(*)::int AS n FROM notebooks WHERE workspace_id=$1', [ws.id]);
      const { limits } = await getEntitlements(req.uid, query);
      if (count.rows[0].n >= limits.notebooks) throw limitError('notebooks', count.rows[0].n, limits.notebooks);
      // Starting text and page style from a built-in or one of my own templates.
      let body = '', style = null;
      if (template) {
        const { builtinTemplate } = await noteStyle.load();
        const builtin = builtinTemplate(template);
        if (builtin) { body = builtin.body; style = await noteStyle.resolveStyle(query, req.uid, builtin.style); }
        else if (/^[0-9a-f-]{36}$/.test(template)) {
          const own = await query('SELECT body,page_style FROM notebook_templates WHERE id=$1 AND user_id=$2', [template, req.uid]);
          if (!own.rows[0]) throw fail('Template not found', 404);
          body = own.rows[0].body;
          style = own.rows[0].page_style ? await noteStyle.resolveStyle(query, req.uid, own.rows[0].page_style, own.rows[0].page_style) : null;
        } else throw fail('Unknown template');
      }
      const { rows } = await query('INSERT INTO notebooks (workspace_id,title,slug,updated_by,body,page_style) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [ws.id, title.trim(), slug, req.uid, body, style]);
      return present({ ...rows[0], ws_slug: ws.slug, owner_id: req.uid }, 'owner');
    });
    res.status(201).json({ notebook: result });
  }));
  router.get('/notes/notebooks/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { row, role } = await notebookAccess(q, req.params.id, req.uid);
    res.set('Cache-Control', 'no-store').json({ notebook: present(row, role) });
  }));
  /** Cheap "has it changed?" check so open editors notice other people's saves. */
  router.get('/notes/notebooks/:id/head', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { row } = await notebookAccess(q, req.params.id, req.uid);
    const { rows } = await q('SELECT username, full_name FROM users WHERE id=$1', [row.updated_by]);
    res.set('Cache-Control', 'no-store').json({ revision: row.revision, updated_at: row.updated_at,
      updated_by: row.updated_by && rows[0] ? { id: row.updated_by, username: rows[0].username, full_name: rows[0].full_name } : null });
  }));
  router.put('/notes/notebooks/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { title, slug, body, revision } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || title.length > 200 || !noteSlug(slug) || typeof body !== 'string' || Buffer.byteLength(body) > C.MAX_NOTEBOOK_BYTES || !Number.isSafeInteger(revision) || revision < 1) throw fail('Invalid title, slug, body size or revision');
    const { row, role } = await notebookAccess(q, req.params.id, req.uid, 'editor');
    // The URL name belongs to the owner's public site.
    if (role !== 'owner' && slug !== row.slug) throw fail('Only the owner can change the notebook URL', 403);
    const { rows } = await q('UPDATE notebooks SET title=$1,slug=$2,body=$3,revision=revision+1,updated_at=now(),updated_by=$6 WHERE id=$4 AND revision=$5 RETURNING *', [title.trim(), slug, body, req.params.id, revision, req.uid]);
    if (!rows[0]) throw fail('Someone else saved this notebook. Reload before saving; keep a copy of your edits.', 409);
    res.json({ notebook: present({ ...rows[0], ws_slug: row.ws_slug, owner_id: row.owner_id }, role) });
  }));
  /** Page style: owner and editors change it, everyone with access sees it. */
  router.patch('/notes/notebooks/:id/style', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { row, role } = await notebookAccess(q, req.params.id, req.uid, 'editor');
    const style = await noteStyle.resolveStyle(q, req.uid, req.body?.style, row.page_style);
    const { rows } = await q('UPDATE notebooks SET page_style=$1 WHERE id=$2 RETURNING *', [style, req.params.id]);
    res.json({ notebook: present({ ...rows[0], ws_slug: row.ws_slug, owner_id: row.owner_id }, role) });
  }));

  /** My own templates (built-ins ship with the app in shared/note-templates.mjs). */
  router.get('/notes/templates', requireDB, requireAuth, wrap(async (req, res) => {
    const { rows } = await q('SELECT id,name,body,page_style,created_at FROM notebook_templates WHERE user_id=$1 ORDER BY created_at DESC', [req.uid]);
    res.set('Cache-Control', 'no-store').json({ templates: rows });
  }));
  router.post('/notes/templates', requireDB, requireAuth, wrap(async (req, res) => {
    const { name, body } = noteStyle.checkTemplate(req.body || {}, C.MAX_NOTEBOOK_BYTES);
    const template = await transaction(async query => {
      await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.uid]);
      const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM notebook_templates WHERE user_id=$1', [req.uid]);
      if (n >= noteStyle.MAX_TEMPLATES) throw fail(`You can keep up to ${noteStyle.MAX_TEMPLATES} templates. Delete one first.`, 409);
      const style = await noteStyle.resolveStyle(query, req.uid, req.body?.style ?? null, null, { dropForeignImage: true });
      const { rows } = await query('INSERT INTO notebook_templates (user_id,name,body,page_style) VALUES ($1,$2,$3,$4) RETURNING id,name,body,page_style,created_at', [req.uid, name, body, style]);
      return rows[0];
    });
    res.status(201).json({ template });
  }));
  router.delete('/notes/templates/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { rowCount } = await q('DELETE FROM notebook_templates WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    if (!rowCount) throw fail('Template not found', 404);
    res.json({ ok: true });
  }));

  for (const action of ['publish', 'unpublish']) router.post(`/notes/notebooks/:id/${action}`, requireDB, requireAuth, requireUUID, requireVerified, wrap(async (req, res) => {
    await notebookAccess(q, req.params.id, req.uid, 'owner');
    const ws = await workspace(req.uid);
    const revision = req.body?.revision;
    if (!Number.isSafeInteger(revision)) throw fail('Expected current notebook revision');
    const { rows } = await q(`UPDATE notebooks SET published=$1,live_body=CASE WHEN $1 THEN body ELSE NULL END,
      live_title=CASE WHEN $1 THEN title ELSE NULL END,
      live_style=CASE WHEN $1 AND COALESCE((page_style->>'publish')::boolean, TRUE) THEN page_style ELSE NULL END,revision=revision+1,updated_at=now()
      WHERE id=$2 AND workspace_id=$3 AND revision=$4 RETURNING *`, [action === 'publish', req.params.id, ws.id, revision]);
    if (!rows[0]) throw fail('Notebook changed; reload before publishing', 409);
    res.json({ notebook: present({ ...rows[0], ws_slug: ws.slug, owner_id: req.uid }, 'owner') });
  }));
  router.delete('/notes/notebooks/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    await notebookAccess(q, req.params.id, req.uid, 'owner');
    const ws = await workspace(req.uid);
    const { rowCount } = await q('DELETE FROM notebooks WHERE id=$1 AND workspace_id=$2', [req.params.id, ws.id]);
    if (!rowCount) throw fail('Notebook not found', 404);
    res.json({ ok: true });
  }));
};
module.exports.randomName = randomName;
module.exports.notebookAccess = notebookAccess;
module.exports.ROLES = ROLES;
module.exports.MEMBER_ROLES = MEMBER_ROLES;
module.exports.noteSlug = noteSlug;
module.exports.notebookUrl = notebookUrl;
