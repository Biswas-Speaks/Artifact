'use strict';

/** Library content is public only after publication; all authoring requires admin. */
module.exports = function register(router, { q, requireDB, requireAuth, requireAdmin, requireUUID, wrap }) {
  const fields = 'id,title,slug,excerpt,banner_url,tags,view_count,created_at,updated_at';
  const validate = (req, res, next) => {
    const b = req.body || {};
    if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 200 ||
        typeof b.slug !== 'string' || !/^[a-z0-9-]{2,80}$/.test(b.slug) ||
        typeof b.html_content !== 'string' || !b.html_content.trim() || Buffer.byteLength(b.html_content) > 500000 ||
        !Array.isArray(b.tags) || b.tags.length > 20 || b.tags.some(t => typeof t !== 'string' || t.length > 50) ||
        typeof b.published !== 'boolean' ||
        (b.excerpt != null && (typeof b.excerpt !== 'string' || b.excerpt.length > 1000)) ||
        (b.banner_url && (typeof b.banner_url !== 'string' || !/^https?:\/\//.test(b.banner_url) || b.banner_url.length > 2048))) {
      return res.status(400).json({ error: 'Provide a title, valid slug, HTML, tags and publication status. Banner must be an HTTP(S) URL.' });
    }
    next();
  };
  router.get('/library', requireDB, wrap(async (req, res) => {
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const { rows } = await q(`SELECT ${fields} FROM library_posts WHERE published=TRUE
      AND (title ILIKE $1 OR excerpt ILIKE $1) AND ($2::text IS NULL OR $2=ANY(tags))
      ORDER BY created_at DESC LIMIT $3 OFFSET $4`, [`%${String(req.query.q || '').slice(0, 200)}%`, typeof req.query.tag === 'string' ? req.query.tag.slice(0, 50) : null, limit, offset]);
    res.json({ posts: rows });
  }));
  router.get('/library/:slug', requireDB, wrap(async (req, res) => {
    const { rows } = await q(`UPDATE library_posts SET view_count=view_count+1 WHERE slug=$1 AND published=TRUE RETURNING ${fields},html_content`, [req.params.slug]);
    if (!rows[0]) return res.status(404).json({ error: 'Post not found' });
    res.json({ post: rows[0] });
  }));
  router.get('/admin/library', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const { rows } = await q(`SELECT ${fields},html_content,published FROM library_posts ORDER BY updated_at DESC LIMIT 50 OFFSET $1`, [offset]);
    res.json({ posts: rows });
  }));
  const values = b => [b.title.trim(), b.slug, b.excerpt || '', b.banner_url || '', b.html_content, b.tags, b.published];
  const save = (create) => wrap(async (req, res) => {
    try {
      const { rows } = create
        ? await q(`INSERT INTO library_posts (title,slug,excerpt,banner_url,html_content,tags,published,author_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [...values(req.body), req.uid])
        : await q(`UPDATE library_posts SET title=$1,slug=$2,excerpt=$3,banner_url=$4,html_content=$5,tags=$6,published=$7,updated_at=now() WHERE id=$8 RETURNING *`, [...values(req.body), req.params.id]);
      if (!rows[0]) return res.status(404).json({ error: 'Post not found' });
      res.status(create ? 201 : 200).json({ post: rows[0] });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That slug is already in use' });
      throw error;
    }
  });
  router.post('/library', requireDB, requireAuth, requireAdmin, validate, save(true));
  router.put('/library/:id', requireDB, requireAuth, requireAdmin, requireUUID, validate, save(false));
  router.delete('/library/:id', requireDB, requireAuth, requireAdmin, requireUUID, wrap(async (req, res) => {
    await q('DELETE FROM library_posts WHERE id=$1', [req.params.id]); res.json({ ok: true });
  }));
};
