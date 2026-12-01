/**
 * server/diagrams.js
 * REST API router for Biswa Diagrams — CRUD operations with quota enforcement.
 *
 * Routes:
 *   GET    /                    — list current user's diagrams
 *   GET    /quota               — diagram count + limit info
 *   POST   /                    — create a new diagram (quota checked)
 *   GET    /:id                 — get a single diagram
 *   PUT    /:id                 — update diagram title/data
 *   DELETE /:id                 — delete a diagram
 *
 * All routes require auth (JWT cookie).
 */

'use strict';

const express = require('express');
const { q, isReady } = require('./db');
const { userWrite } = require('./middleware/user-write');
const { getEntitlements, getWatermark } = require('./entitlements');

const router = express.Router();

// ── Helpers ──────────────────────────────────────────────────────────────

const wrap       = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const badRequest = (res, msg, code = 400) => res.status(code).json({ error: msg });

const requireDB = (_req, res, next) => {
  if (isReady()) return next();
  res.status(503).json({ error: 'Database not ready yet.' });
};

const { requireAuth } = require('./middleware/auth');

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * Determine the effective diagram limit for a user.
 * Priority: admin override (max_diagrams) > subscription plan > free tier.
 */
async function getDiagramLimit(uid) {
  const e = await getEntitlements(uid);
  return { limit: e.limits.diagrams, plan: e.planId };
}
const shouldWatermark = getWatermark;

// ── Routes ────────────────────────────────────────────────────────────────

router.use(requireDB, requireAuth);

/**
 * GET /quota — return diagram count, limit, and watermark info.
 */
router.get('/quota', wrap(async (req, res) => {
  const { limit, plan } = await getDiagramLimit(req.uid);
  const { rows } = await q(`SELECT COUNT(*)::int AS count FROM diagrams WHERE user_id=$1`, [req.uid]);
  const wm = await shouldWatermark(req.uid);
  res.json({
    count: rows[0]?.count || 0,
    limit,
    plan,
    watermark: wm.watermark,
    watermarkText: wm.text,
  });
}));

/**
 * GET / — list all diagrams for the current user.
 */
router.get('/', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id, title, created_at, updated_at
     FROM diagrams WHERE user_id=$1
     ORDER BY updated_at DESC`,
    [req.uid]
  );
  res.json({ diagrams: rows });
}));

/**
 * GET /:id — get a single diagram with full data.
 */
router.get('/:id', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return badRequest(res, 'Invalid id', 404);
  const { rows } = await q(
    `SELECT id, title, data, created_at, updated_at
     FROM diagrams WHERE id=$1 AND user_id=$2`,
    [req.params.id, req.uid]
  );
  if (!rows[0]) return badRequest(res, 'Diagram not found', 404);
  const wm = await shouldWatermark(req.uid);
  res.json({ ...rows[0], watermark: wm.watermark, watermarkText: wm.text });
}));

/**
 * POST / — create a new diagram (quota enforced).
 * Body: { title?, data? }
 */
router.post('/', userWrite(async (req, res, q) => {
  const { limits } = await getEntitlements(req.uid, q);
  const limit = limits.diagrams;
  const { rows: countRows } = await q(`SELECT COUNT(*)::int AS count FROM diagrams WHERE user_id=$1`, [req.uid]);
  const count = countRows[0]?.count || 0;
  if (count >= limit) {
    return badRequest(res, `Diagram limit reached (${limit}). Upgrade your plan to create more.`, 402);
  }

  const title = String(req.body?.title || 'Untitled diagram').slice(0, 200);
  let data = req.body?.data;
  if (!data || typeof data !== 'object') data = { nodes: [], edges: [] };

  const { rows } = await q(
    `INSERT INTO diagrams (user_id, title, data)
     VALUES ($1, $2, $3)
     RETURNING id, title, created_at, updated_at`,
    [req.uid, title, JSON.stringify(data)]
  );
  res.status(201).json(rows[0]);
}));

/**
 * PUT /:id — update a diagram's title and/or data.
 * Body: { title?, data? }
 */
router.put('/:id', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return badRequest(res, 'Invalid id', 404);
  const title = req.body?.title !== undefined ? String(req.body.title).slice(0, 200) : undefined;
  let data    = req.body?.data !== undefined ? req.body.data : undefined;

  const sets = [];
  const vals = [req.params.id, req.uid];
  let idx = 3;
  if (title !== undefined) { sets.push(`title=$${idx++}`); vals.push(title); }
  if (data !== undefined)   { sets.push(`data=$${idx++}`); vals.push(JSON.stringify(data)); }
  if (sets.length === 0) return badRequest(res, 'Nothing to update');
  sets.push(`updated_at=now()`);

  const { rows } = await q(
    `UPDATE diagrams SET ${sets.join(', ')} WHERE id=$1 AND user_id=$2 RETURNING id, title, updated_at`,
    vals
  );
  if (!rows[0]) return badRequest(res, 'Diagram not found', 404);
  res.json(rows[0]);
}));

/**
 * DELETE /:id — delete a diagram.
 */
router.delete('/:id', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return badRequest(res, 'Invalid id', 404);
  const { rowCount } = await q(
    `DELETE FROM diagrams WHERE id=$1 AND user_id=$2`,
    [req.params.id, req.uid]
  );
  if (rowCount === 0) return badRequest(res, 'Diagram not found', 404);
  res.json({ ok: true });
}));

module.exports = router;
