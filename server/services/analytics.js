'use strict';
/**
 * server/services/analytics.js
 * Visitor tracking for published sites, notebooks and the main app.
 *
 *  - Page views are queued in memory and written in batches (one multi-row
 *    INSERT every few seconds), so serving a page never waits on the database.
 *  - Location comes from Cloudflare's headers (cf-ipcountry, and cf-ipcity /
 *    cf-region when "Add visitor location headers" is on), else from a local
 *    MMDB file (GEOIP_DB_PATH, e.g. DB-IP Lite or GeoLite2 City). No external
 *    lookup per visit.
 *  - Unique visitors use a hash of (day, IP, user agent) with a server secret:
 *    it changes every day, so visitors can't be followed across days.
 *  - Browsers sending Global Privacy Control or Do Not Track are counted
 *    without storing their IP.
 *  - Raw IPs are cleared after ANALYTICS_IP_DAYS (90) when ANALYTICS_IP_SCRUB=true
 *    (opt-in, like every automatic data change; see never-delete rule).
 */
const crypto = require('crypto');
const net = require('net');
const C = require('../config');
const db = require('../db');

const E = process.env;
const ENABLED = E.ANALYTICS_DISABLED !== 'true';
const IP_DAYS = Math.max(1, Number(E.ANALYTICS_IP_DAYS) || 90);
const SCRUB = E.ANALYTICS_IP_SCRUB === 'true';
const FLUSH_MS = 5000, FLUSH_AT = 250, MAX_QUEUE = 20_000;

// ── User agent ──────────────────────────────────────────────────────────────

const BOTS = [
  ['Googlebot', /googlebot|google-inspectiontool|googleother|adsbot-google|mediapartners-google/i],
  ['Bingbot', /bingbot|bingpreview|msnbot/i],
  ['DuckDuckBot', /duckduckbot|duckassistbot/i],
  ['YandexBot', /yandex(bot|images|metrika)/i],
  ['Baiduspider', /baiduspider/i],
  ['Applebot', /applebot/i],
  ['GPTBot', /gptbot|chatgpt-user|oai-searchbot/i],
  ['ClaudeBot', /claudebot|claude-web|anthropic-ai|claude-user|claude-searchbot/i],
  ['PerplexityBot', /perplexitybot|perplexity-user/i],
  ['CCBot', /ccbot/i],
  ['Bytespider', /bytespider/i],
  ['facebook', /facebookexternalhit|facebot|meta-externalagent/i],
  ['Twitterbot', /twitterbot/i],
  ['LinkedInBot', /linkedinbot/i],
  ['Slackbot', /slackbot|slack-imgproxy/i],
  ['Discordbot', /discordbot/i],
  ['TelegramBot', /telegrambot/i],
  ['WhatsApp', /whatsapp/i],
  ['AhrefsBot', /ahrefs/i],
  ['SemrushBot', /semrush/i],
  ['MJ12bot', /mj12bot/i],
  ['Uptime monitor', /uptimerobot|pingdom|statuscake|better ?uptime|site24x7|hetrixtools/i],
  ['HTTP client', /^(curl|wget|python-requests|python-urllib|go-http-client|axios|node-fetch|undici|okhttp|java\/|libwww-perl|httpie|postmanruntime|insomnia|aiohttp|scrapy|php\/|ruby)/i],
  ['Headless browser', /headlesschrome|phantomjs|puppeteer|playwright|selenium|lighthouse|chrome-lighthouse|pagespeed/i],
  ['Other bot', /bot\b|crawl|spider|slurp|scan|fetcher|monitor|preview|archiver|validator/i],
];

/** @returns {{browser:string, os:string, device:'desktop'|'mobile'|'tablet'|'bot'|'unknown', bot:string|null}} */
function parseUserAgent(uaRaw) {
  const ua = String(uaRaw || '').slice(0, 512);
  if (!ua) return { browser: 'Unknown', os: 'Unknown', device: 'bot', bot: 'No user agent' };
  for (const [name, re] of BOTS) if (re.test(ua)) return { browser: name, os: 'Bot', device: 'bot', bot: name };

  let os = 'Other';
  if (/windows nt/i.test(ua)) os = 'Windows';
  else if (/iphone|ipod/i.test(ua)) os = 'iOS';
  else if (/ipad/i.test(ua)) os = 'iPadOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/cros/i.test(ua)) os = 'ChromeOS';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Other';
  if (/edg(e|a|ios)?\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/ucbrowser/i.test(ua)) browser = 'UC Browser';
  else if (/yabrowser/i.test(ua)) browser = 'Yandex';
  else if (/vivaldi/i.test(ua)) browser = 'Vivaldi';
  else if (/brave/i.test(ua)) browser = 'Brave';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/chrome|crios|crmo/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua)) browser = 'Safari';

  let device = 'desktop';
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua)) device = 'tablet';
  else if (/mobi|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini/i.test(ua)) device = 'mobile';
  // iPadOS 13+ reports as Mac; it can't be told apart server-side without client hints.
  return { browser, os, device, bot: null };
}

// ── Location ────────────────────────────────────────────────────────────────

let mmdb = null;
let mmdbTried = false;
async function loadGeoDb() {
  if (mmdbTried) return mmdb;
  mmdbTried = true;
  if (!E.GEOIP_DB_PATH) return null;
  try {
    mmdb = await require('maxmind').open(E.GEOIP_DB_PATH);
    console.log('[analytics] location database loaded');
  } catch (err) { console.error('[analytics] could not open GEOIP_DB_PATH:', err.message); }
  return mmdb;
}

const headerText = (v, max = 80) => {
  if (!v) return null;
  let s = String(v);
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  s = s.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
  return s || null;
};

/** Country (ISO-2), region and city for a request. */
function locate(req, ip) {
  const h = req.headers;
  let country = String(h['cf-ipcountry'] || '').toUpperCase();
  // XX = unknown, T1 = Tor exit node.
  if (country === 'T1') country = 'TOR';
  if (!/^([A-Z]{2}|TOR)$/.test(country) || country === 'XX') country = null;
  let region = headerText(h['cf-region']), city = headerText(h['cf-ipcity']);
  if ((!country || !city) && mmdb && ip && net.isIP(ip)) {
    try {
      const r = mmdb.get(ip);
      if (r) {
        country = country || r.country?.iso_code || null;
        region = region || r.subdivisions?.[0]?.names?.en || null;
        city = city || r.city?.names?.en || null;
      }
    } catch { /* unknown */ }
  }
  return { country, region, city };
}

// ── Referrer ────────────────────────────────────────────────────────────────

/** Referrer as host + path only: query strings can hold tokens and personal data. */
function referrer(req, ownHost) {
  const raw = req.headers.referer || req.headers.referrer;
  if (!raw) return { refHost: null, refUrl: null };
  try {
    const u = new URL(String(raw).slice(0, 2048));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { refHost: null, refUrl: null };
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === ownHost) return { refHost: null, refUrl: null }; // internal navigation
    return { refHost: host.slice(0, 120), refUrl: (u.origin + u.pathname).slice(0, 300) };
  } catch { return { refHost: null, refUrl: null }; }
}

// ── Recording ───────────────────────────────────────────────────────────────

const clientIp = req => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || '').replace(/^::ffff:/, '');
  return net.isIP(ip) ? ip : null;
};
const visitorHash = (day, ip, ua) =>
  crypto.createHmac('sha256', C.IP_SALT).update(`${day}|${ip || ''}|${ua || ''}`).digest('hex').slice(0, 32);

let queue = [];
let dropped = 0;
let timer = null;

/**
 * Queue one page view. Never throws, never awaits the database.
 * @param {import('express').Request} req
 * @param {{kind:'artifact'|'notebook'|'app', host:string, path:string, artifactId?:string|null, status?:number}} site
 */
function track(req, site) {
  if (!ENABLED || req.method !== 'GET') return;
  try {
    if (queue.length >= MAX_QUEUE) { dropped++; return; }
    const ua = String(req.headers['user-agent'] || '').slice(0, 512);
    const ip = clientIp(req);
    const privacy = req.headers['sec-gpc'] === '1' || req.headers.dnt === '1';
    const agent = parseUserAgent(ua);
    const host = String(site.host || '').toLowerCase().slice(0, 120);
    const now = new Date();
    const utm = (() => { try { return new URL(req.originalUrl || req.url, 'http://x').searchParams.get('utm_source'); } catch { return null; } })();
    queue.push({
      created_at: now,
      site_kind: site.kind,
      artifact_id: site.artifactId || null,
      host,
      path: String(site.path || '/').slice(0, 300),
      ip: privacy ? null : ip,
      visitor_hash: visitorHash(now.toISOString().slice(0, 10), ip, ua),
      ...locate(req, ip),
      browser: agent.browser, os: agent.os, device: agent.device,
      is_bot: !!agent.bot, bot_name: agent.bot,
      ...referrer(req, host),
      utm_source: utm ? String(utm).slice(0, 80) : null,
      status: site.status || 200,
    });
    if (queue.length >= FLUSH_AT) setImmediate(flush);
  } catch (err) { console.error('[analytics] track:', err.message); }
}

const COLS = ['created_at', 'site_kind', 'artifact_id', 'host', 'path', 'ip', 'visitor_hash', 'country', 'region', 'city',
  'browser', 'os', 'device', 'is_bot', 'bot_name', 'ref_host', 'ref_url', 'utm_source', 'status'];
const KEY = { refHost: 'ref_host', refUrl: 'ref_url' };

let flushing = null;
/** Write queued visits in one statement per 500 rows. */
async function flush() {
  if (flushing || !queue.length || !db.isReady()) return flushing;
  const batch = queue.splice(0, queue.length);
  flushing = (async () => {
    for (let i = 0; i < batch.length; i += 500) {
      const rows = batch.slice(i, i + 500);
      const params = [];
      const values = rows.map(r => {
        const norm = Object.fromEntries(Object.entries(r).map(([k, v]) => [KEY[k] || k, v]));
        return '(' + COLS.map(c => { params.push(norm[c] ?? null); return `$${params.length}`; }).join(',') + ')';
      });
      try {
        await db.q(`INSERT INTO site_visits (${COLS.join(',')}) VALUES ${values.join(',')}`, params);
      } catch (err) {
        console.error('[analytics] flush failed, %d visits lost:', rows.length, err.message);
      }
    }
    if (dropped) { console.warn('[analytics] queue full, %d visits dropped', dropped); dropped = 0; }
  })().finally(() => { flushing = null; });
  return flushing;
}

/** Clear raw IPs older than the retention period (opt-in). */
async function scrubIps() {
  if (!SCRUB || !db.isReady()) return 0;
  const { rowCount } = await db.q(
    `UPDATE site_visits SET ip=NULL WHERE ip IS NOT NULL AND created_at < NOW() - ($1 || ' days')::interval`, [String(IP_DAYS)]);
  if (rowCount) console.log(`[analytics] cleared ${rowCount} IP addresses older than ${IP_DAYS} days`);
  return rowCount;
}

function start() {
  if (timer) return;
  void loadGeoDb();
  timer = setInterval(() => { void flush(); }, FLUSH_MS);
  timer.unref();
  if (SCRUB) {
    const scrub = () => scrubIps().catch(err => console.error('[analytics] scrub:', err.message));
    setTimeout(scrub, 90_000).unref();
    setInterval(scrub, 6 * 3600_000).unref();
  }
  const stop = () => { void flush(); };
  process.once('SIGTERM', stop);
  process.once('beforeExit', stop);
  console.log(`[analytics] ${ENABLED ? 'tracking on' : 'tracking off'}; IP clearing after ${IP_DAYS} days is ${SCRUB ? 'on' : 'off (set ANALYTICS_IP_SCRUB=true on the live server)'}`);
}

module.exports = { track, flush, start, scrubIps, parseUserAgent, locate, referrer, visitorHash, IP_DAYS, _queue: () => queue };
