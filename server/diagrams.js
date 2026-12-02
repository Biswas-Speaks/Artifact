/**
 * server/diagrams.js
 * Diagrams API (owner-only) and public read-only share links.
 *
 * Authenticated (mounted at /api/diagrams):
 *   GET    /quota            count, plan limit and watermark flag
 *   GET    /                 list your diagrams
 *   POST   /                 create (plan diagram limit, validated data)
 *   GET    /:id              read one (with watermark + share settings)
 *   PUT    /:id              update title and/or data (validated)
 *   DELETE /:id              delete
 *   PUT    /:id/share        enable/disable the public link, allow downloads
 *
 * Public (mounted at /api/public/diagrams):
 *   GET    /:shareId         read-only diagram for an enabled share link
 *
 * Data format and limits: services/diagram-schema.js.
 */

'use strict';

const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { q, isReady } = require('./db');
const C = require('./config');
const { userWrite } = require('./middleware/user-write');
const { getEntitlements, getWatermark } = require('./entitlements');
const { limitError } = require('./services/limits');
const { normalizeDiagram } = require('./services/diagram-schema');
const { requireAuth } = require('./middleware/auth');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const UUID_RE = /^[0-9a-f-]{36}$/i;
const SHARE_RE = /^[A-Za-z0-9_-]{22}$/;

const requireDB = (_req, res, next) => (isReady() ? next() : res.status(503).json({ error: 'Database not ready yet.' }));
const requireId = (req, _res, next) => (UUID_RE.test(req.params.id) ? next() : next(fail('Diagram not found', 404)));

function cleanTitle(value, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') throw fail('title must be a string');
  return value.trim().slice(0, 200) || 'Untitled diagram';
}
const shareUrl = (shareId) => `${C.SITE_URL}/d/${shareId}`;

router.use(requireDB, requireAuth);

router.get('/quota', wrap(async (req, res) => {
  const { limits, planId } = await getEntitlements(req.uid);
  const { rows } = await q('SELECT COUNT(*)::int AS count FROM diagrams WHERE user_id=$1', [req.uid]);
  const wm = await getWatermark(req.uid);
  res.json({ count: rows[0].count, limit: limits.diagrams, plan: planId, watermark: wm.watermark, watermarkText: wm.text });
}));

router.get('/', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id, title, share_enabled, created_at, updated_at,
            jsonb_array_length(COALESCE(data->'nodes','[]'::jsonb)) AS node_count
     FROM diagrams WHERE user_id=$1 ORDER BY updated_at DESC`, [req.uid]);
  res.json({ diagrams: rows });
}));

router.get('/:id', requireId, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id, title, data, share_id, share_enabled, share_allow_download, created_at, updated_at
     FROM diagrams WHERE id=$1 AND user_id=$2`, [req.params.id, req.uid]);
  const d = rows[0];
  if (!d) throw fail('Diagram not found', 404);
  const wm = await getWatermark(req.uid);
  let data;
  try { data = normalizeDiagram(d.data); } catch { data = { version: 2, nodes: [], edges: [] }; }
  res.json({
    id: d.id, title: d.title, data, created_at: d.created_at, updated_at: d.updated_at,
    watermark: wm.watermark, watermarkText: wm.text,
    share: { enabled: d.share_enabled, allowDownload: d.share_allow_download, url: d.share_id ? shareUrl(d.share_id) : null },
  });
}));

router.post('/', userWrite(async (req, res, query) => {
  const { limits } = await getEntitlements(req.uid, query);
  const { rows: countRows } = await query('SELECT COUNT(*)::int AS count FROM diagrams WHERE user_id=$1', [req.uid]);
  if (countRows[0].count >= limits.diagrams) {
    throw limitError('diagrams', countRows[0].count, limits.diagrams);
  }
  const title = cleanTitle(req.body?.title, 'Untitled diagram');
  const data = normalizeDiagram(req.body?.data);
  const { rows } = await query(
    `INSERT INTO diagrams (user_id, title, data) VALUES ($1, $2, $3) RETURNING id, title, created_at, updated_at`,
    [req.uid, title, JSON.stringify(data)]);
  res.status(201).json(rows[0]);
}));

router.put('/:id', requireId, wrap(async (req, res) => {
  const sets = [];
  const vals = [req.params.id, req.uid];
  if (req.body?.title !== undefined) { vals.push(cleanTitle(req.body.title)); sets.push(`title=$${vals.length}`); }
  if (req.body?.data !== undefined) { vals.push(JSON.stringify(normalizeDiagram(req.body.data))); sets.push(`data=$${vals.length}`); }
  if (!sets.length) throw fail('Send a title and/or data to update');
  const { rows } = await q(
    `UPDATE diagrams SET ${sets.join(', ')}, updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id, title, updated_at`, vals);
  if (!rows[0]) throw fail('Diagram not found', 404);
  res.json(rows[0]);
}));

router.delete('/:id', requireId, wrap(async (req, res) => {
  const { rowCount } = await q('DELETE FROM diagrams WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
  if (!rowCount) throw fail('Diagram not found', 404);
  res.json({ ok: true });
}));

/** Turn the public read-only link on/off. The link id is stable once created. */
router.put('/:id/share', requireId, wrap(async (req, res) => {
  if (req.apiToken) throw fail('Sharing is managed in the app', 403);
  const enabled = req.body?.enabled === true;
  const allowDownload = req.body?.allowDownload !== false;
  const { rows } = await q(
    `UPDATE diagrams SET share_enabled=$3, share_allow_download=$4,
            share_id=COALESCE(share_id, $5), updated_at=updated_at
     WHERE id=$1 AND user_id=$2 RETURNING share_id, share_enabled, share_allow_download`,
    [req.params.id, req.uid, enabled, allowDownload, crypto.randomBytes(16).toString('base64url')]);
  if (!rows[0]) throw fail('Diagram not found', 404);
  res.json({ enabled: rows[0].share_enabled, allowDownload: rows[0].share_allow_download, url: shareUrl(rows[0].share_id) });
}));

// ── Public share links ───────────────────────────────────────────────────────

const publicRouter = express.Router();
const publicLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false, validate: false,
  keyGenerator: req => req.headers['cf-connecting-ip'] || req.ip, message: { error: 'Too many requests' } });

publicRouter.get('/:shareId', requireDB, publicLimit, wrap(async (req, res) => {
  if (!SHARE_RE.test(req.params.shareId)) throw fail('This link is not available', 404);
  const { rows } = await q(
    `SELECT d.title, d.data, d.share_allow_download, d.updated_at, d.user_id
     FROM diagrams d JOIN users u ON u.id=d.user_id
     WHERE d.share_id=$1 AND d.share_enabled=TRUE AND u.active=TRUE AND u.banned=FALSE`, [req.params.shareId]);
  const d = rows[0];
  if (!d) throw fail('This link is not available', 404);
  const wm = await getWatermark(d.user_id);
  let data;
  try { data = normalizeDiagram(d.data); } catch { data = { version: 2, nodes: [], edges: [] }; }
  // Never expose owner identity or node metadata notes on public links.
  data.nodes = data.nodes.map(({ meta, ...n }) => (meta?.ip || meta?.model ? { ...n, meta: { ip: meta.ip, model: meta.model } } : n));
  res.set('Cache-Control', 'no-store').json({
    title: d.title, data, updatedAt: d.updated_at, allowDownload: d.share_allow_download,
    watermark: wm.watermark, watermarkText: wm.text,
  });
}));

module.exports = router;
module.exports.publicRouter = publicRouter;
