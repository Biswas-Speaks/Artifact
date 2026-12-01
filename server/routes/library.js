'use strict';

/**
 * Library / knowledge base.
 *
 * Posts are public only after publication; authoring requires admin.
 * Content is either Markdown (rendered with the shared XSS-safe renderer in the
 * page) or HTML (rendered inside a sandboxed iframe with no same-origin
 * access). An optional `demo_url` embeds a live published artifact.
 *
 *   GET    /api/library?q=&tag=&category=&limit=&offset=   published posts
 *   GET    /api/library/:slug                              one post + related
 *   GET    /api/admin/library                              all posts (admin)
 *   POST   /api/library  ·  PUT /api/library/:id  ·  DELETE /api/library/:id  (admin)
 */

const CATEGORIES = Object.freeze(['guide', 'tutorial', 'integration', 'ideas', 'news']);
const FORMATS = Object.freeze(['markdown', 'html']);

module.exports = function register(router, { q, requireDB, requireAuth, requireAdmin, requireUUID, wrap }) {
  const fields = 'id,title,slug,excerpt,banner_url,tags,category,content_format,demo_url,view_count,created_at,updated_at,length(html_content) AS content_length';

  const validate = (req, res, next) => {
    const b = req.body || {};
    const bad = (msg) => res.status(400).json({ error: msg });
    if (typeof b.title !== 'string' || !b.title.trim() || b.title.length > 200) return bad('Title is required (max 200 characters)');
    if (typeof b.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug) || b.slug.length > 80) return bad('Slug: lowercase words joined by single hyphens (max 80)');
    if (typeof b.html_content !== 'string' || !b.html_content.trim() || Buffer.byteLength(b.html_content) > 500_000) return bad('Content is required (max 500 KB)');
    if (!Array.isArray(b.tags) || b.tags.length > 20 || b.tags.some(t => typeof t !== 'string' || t.length > 50)) return bad('Tags: up to 20 strings of 50 characters');
    if (typeof b.published !== 'boolean') return bad('published must be true or false');
    if (b.excerpt != null && (typeof b.excerpt !== 'string' || b.excerpt.length > 1000)) return bad('Excerpt: max 1000 characters');
    if (b.banner_url && (typeof b.banner_url !== 'string' || !/^https?:\/\//.test(b.banner_url) || b.banner_url.length > 2048)) return bad('Banner must be an http(s) URL');
    if (b.demo_url && (typeof b.demo_url !== 'string' || !/^https?:\/\//.test(b.demo_url) || b.demo_url.length > 2048)) return bad('Demo link must be an http(s) URL');
    if (b.category !== undefined && !CATEGORIES.includes(b.category)) return bad(`Category must be one of: ${CATEGORIES.join(', ')}`);
    if (b.content_format !== undefined && !FORMATS.includes(b.content_format)) return bad('Format must be markdown or html');
    next();
  };

  router.get('/library', requireDB, wrap(async (req, res) => {
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const search = `%${String(req.query.q || '').slice(0, 200).replace(/[%_\\]/g, '\\$&')}%`;
    const tag = typeof req.query.tag === 'string' ? req.query.tag.slice(0, 50) : null;
    const category = CATEGORIES.includes(req.query.category) ? req.query.category : null;
    const { rows } = await q(`SELECT ${fields} FROM library_posts WHERE published=TRUE
      AND (title ILIKE $1 OR excerpt ILIKE $1)
      AND ($2::text IS NULL OR $2=ANY(tags)) AND ($5::text IS NULL OR category=$5)
      ORDER BY created_at DESC LIMIT $3 OFFSET $4`, [search, tag, limit, offset, category]);
    const { rows: counts } = await q(`SELECT category, COUNT(*)::int AS n FROM library_posts WHERE published=TRUE GROUP BY category`);
    res.json({ posts: rows, categories: Object.fromEntries(counts.map(r => [r.category, r.n])) });
  }));

  router.get('/library/:slug', requireDB, wrap(async (req, res) => {
    if (!/^[a-z0-9-]{1,80}$/.test(req.params.slug)) return res.status(404).json({ error: 'Post not found' });
    const { rows } = await q(`UPDATE library_posts SET view_count=view_count+1 WHERE slug=$1 AND published=TRUE RETURNING ${fields},html_content`, [req.params.slug]);
    if (!rows[0]) return res.status(404).json({ error: 'Post not found' });
    const post = rows[0];
    const { rows: related } = await q(`SELECT id,title,slug,excerpt,category FROM library_posts
      WHERE published=TRUE AND id<>$1 AND (category=$2 OR tags && $3::text[])
      ORDER BY (tags && $3::text[]) DESC, created_at DESC LIMIT 3`, [post.id, post.category, post.tags || []]);
    res.json({ post, related });
  }));

  router.get('/admin/library', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const { rows } = await q(`SELECT ${fields},html_content,published FROM library_posts ORDER BY updated_at DESC LIMIT 50 OFFSET $1`, [offset]);
    res.json({ posts: rows });
  }));

  const values = b => [b.title.trim(), b.slug, b.excerpt || '', b.banner_url || '', b.html_content, b.tags.map(t => t.trim()).filter(Boolean),
    b.published, b.category || 'guide', b.content_format || 'html', b.demo_url || null];
  const save = (create) => wrap(async (req, res) => {
    try {
      const { rows } = create
        ? await q(`INSERT INTO library_posts (title,slug,excerpt,banner_url,html_content,tags,published,category,content_format,demo_url,author_id)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [...values(req.body), req.uid])
        : await q(`UPDATE library_posts SET title=$1,slug=$2,excerpt=$3,banner_url=$4,html_content=$5,tags=$6,published=$7,
                   category=$8,content_format=$9,demo_url=$10,updated_at=now() WHERE id=$11 RETURNING *`, [...values(req.body), req.params.id]);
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

module.exports.CATEGORIES = CATEGORIES;
