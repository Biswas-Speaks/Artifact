'use strict';
/**
 * server/routes/visitors.js
 * Admin (full detail):
 *   GET /admin/visitors/summary   totals, daily series, top countries/referrers/devices/sites
 *   GET /admin/visitors/recent    latest visits with IP, location, device, referrer (cursor: before=<id>)
 *   GET /admin/visitors/export.csv  same filters, up to 100 000 rows
 * Creators (totals only, their own sites, bots excluded):
 *   GET /stats/artifacts          30-day views/uniques per owned artifact
 *   GET /artifacts/:id/stats      daily views/uniques for one owned artifact
 *
 * Filters: from, to (YYYY-MM-DD, IST days, max 366), site (subdomain or host),
 * kind (artifact|notebook|app), bots (exclude|include|only), country (ISO-2).
 */
const C = require('../config');
const analytics = require('../services/analytics');

const TZ = 'Asia/Kolkata';
const DAY = 86_400_000;
const isoDay = d => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10); // IST date

/** Build a WHERE clause from query filters. Pure, exported for tests. */
function parseFilters(query = {}, now = new Date()) {
  const dayRe = /^\d{4}-\d{2}-\d{2}$/;
  let to = dayRe.test(query.to) ? query.to : isoDay(now);
  let from = dayRe.test(query.from) ? query.from : isoDay(new Date(now.getTime() - 6 * DAY));
  if (from > to) [from, to] = [to, from];
  const span = (Date.parse(to) - Date.parse(from)) / DAY;
  if (!(span >= 0) || span > 365) from = isoDay(new Date(Date.parse(to) - 365 * DAY));

  const params = [from, to];
  const where = [`created_at >= ($1::date::timestamp AT TIME ZONE '${TZ}')`, `created_at < (($2::date + 1)::timestamp AT TIME ZONE '${TZ}')`];
  const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };

  const site = String(query.site || '').trim().toLowerCase();
  if (/^[a-z0-9.-]{1,120}$/.test(site)) {
    add('host = ?', site.includes('.') ? site : `${site}.${C.BASE}`);
  }
  if (['artifact', 'notebook', 'app'].includes(query.kind)) add('site_kind = ?', query.kind);
  const country = String(query.country || '').toUpperCase();
  if (/^([A-Z]{2}|TOR)$/.test(country)) add('country = ?', country);
  const bots = ['include', 'only'].includes(query.bots) ? query.bots : 'exclude';
  const noBots = [...where];
  if (bots === 'exclude') where.push('is_bot = FALSE');
  if (bots === 'only') where.push('is_bot = TRUE');
  return { from, to, bots, params, where: where.join(' AND '), whereAllAgents: noBots.join(' AND ') };
}

/** CSV cell: quoted, and spreadsheet formulas neutralised. */
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

module.exports = function register(router, { q, requireDB, requireAuth, requireAdmin, requireUUID, wrap }) {
  const admin = [requireDB, requireAuth, requireAdmin];

  router.get('/admin/visitors/summary', ...admin, wrap(async (req, res) => {
    await analytics.flush();
    const f = parseFilters(req.query);
    const top = (col, extra = '', limit = 10) => q(
      `SELECT ${col} AS label, COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
       FROM site_visits WHERE ${f.where} ${extra} GROUP BY 1 ORDER BY views DESC LIMIT ${limit}`, f.params);
    const [totals, agents, daily, countries, cities, referrers, browsers, os, devices, sites, paths, bots, utm] = await Promise.all([
      q(`SELECT COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors FROM site_visits WHERE ${f.where}`, f.params),
      q(`SELECT COUNT(*) FILTER (WHERE is_bot)::int AS bots, COUNT(*) FILTER (WHERE NOT is_bot)::int AS humans FROM site_visits WHERE ${f.whereAllAgents}`, f.params),
      q(`SELECT to_char(date_trunc('day', created_at AT TIME ZONE '${TZ}'), 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM site_visits WHERE ${f.where} GROUP BY 1 ORDER BY 1`, f.params),
      top("COALESCE(country, '??')"),
      top("COALESCE(city || ', ' || COALESCE(country,'??'), 'Unknown')", 'AND city IS NOT NULL'),
      top("COALESCE(ref_host, '(direct)')"),
      top('browser'), top('os'), top('device'),
      top('host'),
      top("host || path"),
      q(`SELECT bot_name AS label, COUNT(*)::int AS views FROM site_visits WHERE ${f.whereAllAgents} AND is_bot GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, f.params),
      top('utm_source', 'AND utm_source IS NOT NULL'),
    ]);
    // Fill days with no visits so charts have no gaps.
    const byDay = new Map(daily.rows.map(r => [r.day, r]));
    const series = [];
    for (let t = Date.parse(f.from); t <= Date.parse(f.to); t += DAY) {
      const day = new Date(t).toISOString().slice(0, 10);
      series.push(byDay.get(day) || { day, views: 0, visitors: 0 });
    }
    res.json({
      filters: { from: f.from, to: f.to, bots: f.bots },
      totals: { ...totals.rows[0], ...agents.rows[0] },
      daily: series,
      top: {
        countries: countries.rows, cities: cities.rows, referrers: referrers.rows, browsers: browsers.rows,
        os: os.rows, devices: devices.rows, sites: sites.rows, pages: paths.rows, bots: bots.rows, utm: utm.rows,
      },
      ipRetentionDays: analytics.IP_DAYS,
    });
  }));

  router.get('/admin/visitors/recent', ...admin, wrap(async (req, res) => {
    await analytics.flush();
    const f = parseFilters(req.query);
    const params = [...f.params];
    let cursor = '';
    if (/^\d{1,18}$/.test(String(req.query.before || ''))) { params.push(req.query.before); cursor = `AND id < $${params.length}`; }
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
    const { rows } = await q(
      `SELECT id, created_at, site_kind, host, path, host(ip) AS ip, country, region, city, browser, os, device,
              is_bot, bot_name, ref_host, ref_url, utm_source
       FROM site_visits WHERE ${f.where} ${cursor} ORDER BY id DESC LIMIT ${limit}`, params);
    res.json({ visits: rows, next: rows.length === limit ? rows[rows.length - 1].id : null });
  }));

  router.get('/admin/visitors/export.csv', ...admin, wrap(async (req, res) => {
    await analytics.flush();
    const f = parseFilters(req.query);
    const cols = ['created_at', 'site_kind', 'host', 'path', 'ip', 'country', 'region', 'city', 'browser', 'os', 'device', 'is_bot', 'bot_name', 'ref_host', 'ref_url', 'utm_source', 'visitor_hash'];
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="visitors-${f.from}-to-${f.to}.csv"`,
      'Cache-Control': 'no-store',
    });
    res.write('﻿' + cols.join(',') + '\n');
    let last = null, sent = 0;
    while (sent < 100_000) {
      const params = [...f.params];
      let cursor = '';
      if (last) { params.push(last); cursor = `AND id < $${params.length}`; }
      const { rows } = await q(
        `SELECT id, created_at, site_kind, host, path, host(ip) AS ip, country, region, city, browser, os, device,
                is_bot, bot_name, ref_host, ref_url, utm_source, visitor_hash
         FROM site_visits WHERE ${f.where} ${cursor} ORDER BY id DESC LIMIT 5000`, params);
      if (!rows.length) break;
      res.write(rows.map(r => cols.map(c => csvCell(r[c])).join(',')).join('\n') + '\n');
      sent += rows.length;
      last = rows[rows.length - 1].id;
      if (rows.length < 5000) break;
    }
    res.end();
  }));

  // ── Creators: totals only ──────────────────────────────────────────────────
  router.get('/stats/artifacts', requireDB, requireAuth, wrap(async (req, res) => {
    const { rows } = await q(
      `SELECT v.artifact_id AS id, COUNT(*)::int AS views, COUNT(DISTINCT v.visitor_hash)::int AS visitors,
              COUNT(*) FILTER (WHERE v.created_at >= date_trunc('day', NOW() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')::int AS today
       FROM site_visits v JOIN artifacts a ON a.id = v.artifact_id
       WHERE a.user_id = $1 AND v.is_bot = FALSE AND v.created_at >= NOW() - interval '30 days'
       GROUP BY 1`, [req.uid]);
    res.json({ days: 30, stats: rows });
  }));

  router.get('/artifacts/:id/stats', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
    const { rows: own } = await q('SELECT id FROM artifacts WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    if (!own[0]) return res.status(404).json({ error: 'Artifact not found' });
    const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
    const { rows } = await q(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE '${TZ}'), 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
       FROM site_visits WHERE artifact_id=$1 AND is_bot = FALSE AND created_at >= NOW() - ($2 || ' days')::interval
       GROUP BY 1 ORDER BY 1`, [req.params.id, String(days)]);
    const byDay = new Map(rows.map(r => [r.day, r]));
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const day = isoDay(new Date(Date.now() - i * DAY));
      series.push(byDay.get(day) || { day, views: 0, visitors: 0 });
    }
    const totals = series.reduce((t, d) => ({ views: t.views + d.views, visitors: t.visitors + d.visitors }), { views: 0, visitors: 0 });
    res.json({ days, totals, daily: series });
  }));
};

module.exports.parseFilters = parseFilters;
module.exports.csvCell = csvCell;
