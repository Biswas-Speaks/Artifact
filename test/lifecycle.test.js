'use strict';
/**
 * Plan expiry lifecycle: grace boundaries, email templates, ZIP export format.
 * No database or network (the full timeline runs in test/e2e).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');

process.env.DOTENV_CONFIG_PATH = '/dev/null';
process.env.JWT_SECRET = 'lifecycle-tests-only-not-a-real-secret';
process.env.SITE_URL = 'https://biswa.example';

const C = require('../server/config');
const { resolveEntitlements } = require('../server/entitlements');
const { TEMPLATES } = require('../server/services/notices');
const { buildZip, crc32, safeName } = require('../server/services/zip');

const DAY = 86_400_000;
const ago = days => new Date(Date.now() - days * DAY).toISOString();

test('defaults: 5-day grace, archive 10 days later, purge after 90', () => {
  assert.deepEqual(
    { g: C.LIFECYCLE.graceDays, a: C.LIFECYCLE.archiveDays, p: C.LIFECYCLE.purgeDays },
    { g: 5, a: 10, p: 90 });
  // Never runs or deletes unless explicitly turned on.
  assert.equal(C.LIFECYCLE.enabled, false);
  assert.equal(C.LIFECYCLE.purge, false);
});

test('grace boundaries: day 4.9 still paid, day 5.1 free, cancelled never in grace', () => {
  const sub = end => ({ status: 'active', plan_id: 'studio', current_period_end: end });
  const in4 = resolveEntitlements({}, sub(ago(4.9)));
  assert.equal(in4.planId, 'studio');
  assert.equal(in4.inGrace, true);
  assert.equal(resolveEntitlements({}, sub(ago(5.1))).planId, 'free');
  const live = resolveEntitlements({}, sub(ago(-3)));
  assert.equal(live.inGrace, false);
  assert.equal(live.graceEndsAt, null);
  assert.equal(resolveEntitlements({}, { ...sub(ago(1)), status: 'expired' }).active, false);
  // Legacy user-row expiry follows the same rule.
  assert.equal(resolveEntitlements({ plan_id: 'nano', subscription_expires: ago(2) }, undefined).inGrace, true);
});

test('every lifecycle email has a subject, a call to action and escapes names', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const data = {
    plan: 'Creator', days: 3, endsAt: new Date(), graceEndsAt: new Date(), names: [evil], count: 2,
    archiveAt: new Date(), purgeAt: new Date(), name: evil,
  };
  for (const [kind, template] of Object.entries(TEMPLATES)) {
    const [subject, html] = template(data);
    assert.ok(subject.length > 5, kind);
    assert.ok(!html.includes('<img src=x'), `${kind} escapes user text`);
    assert.match(html, /biswa\.example|Biswa Artifacts/, kind);
  }
  assert.match(TEMPLATES.plan_ending({ ...data, days: 1 })[0], /1 day$/);
});

/** Read entries back with a tiny independent ZIP parser. */
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.equal(crc32(data), crc, `crc ${name}`);
    out[name] = data.toString('utf8');
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

test('ZIP export: valid archive, compressed and stored entries, no path escape', () => {
  const files = readZip(buildZip([
    { name: 'README.txt', data: 'hello '.repeat(200) },
    { name: 'artifacts/site/index.html', data: '<h1>x</h1>' },
    { name: '../../etc/passwd', data: 'nope' },
    { name: 'notes/ünïcode.md', data: '# hi' },
  ]));
  assert.equal(files['README.txt'], 'hello '.repeat(200));
  assert.equal(files['artifacts/site/index.html'], '<h1>x</h1>');
  assert.equal(files['etc/passwd'], 'nope', 'parent segments are dropped');
  assert.equal(files['notes/ünïcode.md'], '# hi');
  assert.equal(safeName('My Site: v2/../x'), 'My-Site-v2-..-x');
  assert.equal(safeName('', 'fallback'), 'fallback');
});

test('status pages: every state renders, escapes names, no scripts, reduced motion', () => {
  const { PAGES, statusPage, KINDS } = require('../server/services/status-pages');
  const evil = '<script>alert(1)</script>';
  const pages = [PAGES.notFound(), PAGES.notPublished(evil), PAGES.offline(evil), PAGES.archived(evil), PAGES.review(evil), PAGES.removed()];
  for (const html of pages) {
    assert.match(html, /^<!doctype html>/);
    assert.ok(!/<script/i.test(html), 'no script tags (works under strict CSP)');
    assert.match(html, /prefers-reduced-motion/);
    assert.match(html, /prefers-color-scheme:dark/);
    assert.match(html, /name="viewport"/);
  }
  assert.match(PAGES.offline('Shop'), /This site is offline/);
  assert.match(PAGES.archived('Shop'), /archived/);
  assert.match(PAGES.notPublished('Shop'), /isn’t published yet/);
  assert.match(PAGES.removed(), /removed/i);
  assert.deepEqual(KINDS.sort(), ['archived', 'not-found', 'offline', 'removed', 'review', 'unpublished']);
  assert.match(statusPage({ kind: 'nope', title: 'x', message: 'y', actions: [{ href: 'javascript:x"', label: 'a' }] }), /href="javascript:x&quot;"/);
});
