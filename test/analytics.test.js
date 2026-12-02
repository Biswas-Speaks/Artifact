'use strict';
/** Visitor tracking: user agents, location headers, referrers, filters, CSV safety. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET ||= 'analytics-tests-only-not-a-real-secret';
process.env.BASE_DOMAIN = 'biswa.io';
const A = require('../server/services/analytics');
const { parseFilters, csvCell } = require('../server/routes/visitors');

test('user agents: browsers, OS, devices and bots', () => {
  const ua = s => A.parseUserAgent(s);
  assert.deepEqual(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'),
    { browser: 'Chrome', os: 'Windows', device: 'desktop', bot: null });
  assert.deepEqual(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'),
    { browser: 'Safari', os: 'iOS', device: 'mobile', bot: null });
  assert.equal(ua('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36').browser, 'Samsung Internet');
  assert.equal(ua('Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 Chrome/131.0 Safari/537.36').device, 'tablet');
  assert.equal(ua('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0').browser, 'Edge');
  assert.equal(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 14.1; rv:133.0) Gecko/20100101 Firefox/133.0').os, 'macOS');
  for (const [s, name] of [
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Googlebot'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'GPTBot'],
    ['Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'ClaudeBot'],
    ['curl/8.5.0', 'HTTP client'], ['python-requests/2.32.3', 'HTTP client'],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0 Safari/537.36', 'Headless browser'],
    ['WhatsApp/2.23.20.0', 'WhatsApp'], ['', 'No user agent'],
  ]) { const r = ua(s); assert.equal(r.device, 'bot', s); assert.equal(r.bot, name, s); }
});

test('location from Cloudflare headers; unknown and Tor handled; header text cleaned', () => {
  const req = h => ({ headers: h });
  assert.deepEqual(A.locate(req({ 'cf-ipcountry': 'in', 'cf-ipcity': 'Bengaluru', 'cf-region': 'Karnataka' }), '1.2.3.4'),
    { country: 'IN', region: 'Karnataka', city: 'Bengaluru' });
  assert.equal(A.locate(req({ 'cf-ipcountry': 'XX' }), null).country, null);
  assert.equal(A.locate(req({ 'cf-ipcountry': 'T1' }), null).country, 'TOR');
  assert.equal(A.locate(req({ 'cf-ipcountry': '<script>' }), null).country, null);
  assert.equal(A.locate(req({ 'cf-ipcountry': 'DE', 'cf-ipcity': 'M%C3%BCnchen' }), null).city, 'München');
  assert.equal(A.locate(req({ 'cf-ipcity': 'a\u0000b\u001Fc' }), null).city, 'abc');
});

test('referrer keeps host + path only and ignores internal links', () => {
  const r = (ref, host = 'shop.biswa.io') => A.referrer({ headers: { referer: ref } }, host);
  assert.deepEqual(r('https://www.google.com/search?q=secret+stuff'), { refHost: 'google.com', refUrl: 'https://www.google.com/search' });
  assert.deepEqual(r('https://shop.biswa.io/about.html'), { refHost: null, refUrl: null });
  assert.deepEqual(r('javascript:alert(1)'), { refHost: null, refUrl: null });
  assert.deepEqual(r('not a url'), { refHost: null, refUrl: null });
  assert.equal(r('https://t.co/abc?token=1').refUrl, 'https://t.co/abc');
});

test('visitor hash changes daily and never contains the IP', () => {
  const a = A.visitorHash('2026-12-01', '1.2.3.4', 'UA'), b = A.visitorHash('2026-12-02', '1.2.3.4', 'UA');
  assert.notEqual(a, b);
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.ok(!a.includes('1.2.3.4'));
});

test('filters: defaults, swapped and over-long ranges, site/country/bots are parameterised', () => {
  const now = new Date('2026-12-02T06:00:00Z');
  const d = parseFilters({}, now);
  assert.equal(d.to, '2026-12-02'); assert.equal(d.from, '2026-11-26'); assert.equal(d.bots, 'exclude');
  assert.match(d.where, /is_bot = FALSE/);
  const swapped = parseFilters({ from: '2026-12-02', to: '2026-11-01' }, now);
  assert.equal(swapped.from, '2026-11-01');
  const long = parseFilters({ from: '2020-01-01', to: '2026-12-02' }, now);
  assert.equal(long.from, '2025-12-02', 'capped at 366 days');
  const f = parseFilters({ site: 'shop', country: 'in', bots: 'only', kind: 'artifact' }, now);
  assert.deepEqual(f.params.slice(2), ['shop.biswa.io', 'artifact', 'IN']);
  assert.match(f.where, /is_bot = TRUE/);
  const evil = parseFilters({ site: "x' OR 1=1 --", country: "IN'; DROP", kind: 'x', bots: 'drop' }, now);
  assert.equal(evil.params.length, 2, 'invalid filters are ignored, never concatenated');
  assert.ok(!evil.where.includes("'1"));
});

test('CSV cells are quoted and spreadsheet formulas neutralised', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+91 call'), `"'+91 call"`);
  assert.equal(csvCell('-2'), `"'-2"`);
  assert.equal(csvCell('@SUM(1)'), `"'@SUM(1)"`);
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(true), 'true');
});
