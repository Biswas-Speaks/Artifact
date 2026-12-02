'use strict';
/** Profile details and picture validation (no database). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../server/services/profile');

test('phone is optional, normalised, and length-checked', () => {
  assert.deepEqual(P.normalisePhone(''), { ok: true, value: '' });
  assert.deepEqual(P.normalisePhone(' +91 98765-43210 '), { ok: true, value: '+919876543210' });
  assert.deepEqual(P.normalisePhone('(022) 2345 6789'), { ok: true, value: '02223456789' });
  assert.equal(P.normalisePhone('12345').ok, false);
  assert.equal(P.normalisePhone('+1234567890123456').ok, false);
  assert.equal(P.normalisePhone('call me').ok, false);
  assert.equal(P.normalisePhone('+91 98765<script>').ok, false);
});

test('website: https added, only http(s), no credentials', () => {
  assert.equal(P.normaliseWebsite('biswa.io').value, 'https://biswa.io/');
  assert.equal(P.normaliseWebsite('http://x.dev/a?b=1').value, 'http://x.dev/a?b=1');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x.com', 'https://user:pw@x.com', 'localhost', 'https://'])
    assert.equal(P.normaliseWebsite(bad).ok, false, bad);
  assert.equal(P.normaliseWebsite('').value, '');
});

test('text fields: trimmed, capped, control and bidi characters removed', () => {
  assert.equal(P.clean('  Ada\u0000 ‮Lovelace\t ', 80), 'Ada Lovelace');
  assert.equal(P.clean('a'.repeat(500), 80).length, 80);
  assert.equal(P.clean('line 1\r\n\r\n\r\n\r\nline 2', 280, { multiline: true }), 'line 1\n\nline 2');
  const r = P.profileFields({ bio: 'hi', company: ' ACME ', phone: '', website: 'x.io' });
  assert.deepEqual(r, { ok: true, fields: { bio: 'hi', company: 'ACME', phone: '', website: 'https://x.io/' } });
  assert.deepEqual(P.profileFields({}), { ok: true, fields: {} }, 'missing keys are left unchanged');
  assert.equal(P.profileFields({ phone: 'abc' }).ok, false);
});

test('pictures are identified by bytes; SVG, GIF and HTML are refused', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12)]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
  assert.equal(P.sniffImage(png), 'image/png');
  assert.equal(P.sniffImage(jpg), 'image/jpeg');
  assert.equal(P.sniffImage(webp), 'image/webp');
  assert.equal(P.sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>')), null);
  assert.equal(P.sniffImage(Buffer.from('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000')), null);
  assert.equal(P.sniffImage(Buffer.from('<html><body>hi</body></html>')), null);
  assert.equal(P.sniffImage(Buffer.alloc(3)), null);
  assert.equal(P.sniffImage('not a buffer'), null);
});

test('contact form: required fields, known topics, length and cleanup', () => {
  process.env.JWT_SECRET ||= 'contact-tests-only-not-a-real-secret';
  const { validateContact, TOPICS } = require('../server/routes/contact');
  const good = { name: ' Ada ', email: 'Ada@Example.com ', topic: 'refund', message: 'Please refund payment pay_123.' };
  assert.deepEqual(validateContact(good), { ok: true, value: { name: 'Ada', email: 'ada@example.com', topic: 'refund', message: 'Please refund payment pay_123.' } });
  assert.equal(validateContact({ ...good, name: '' }).ok, false);
  assert.equal(validateContact({ ...good, email: 'nope' }).ok, false);
  assert.equal(validateContact({ ...good, topic: 'constructor' }).ok, false, 'prototype keys are not topics');
  assert.equal(validateContact({ ...good, topic: 'hacking' }).ok, false);
  assert.equal(validateContact({ ...good, message: 'hi' }).ok, false);
  assert.equal(validateContact({ ...good, message: 'x'.repeat(9000) }).value.message.length, 4000);
  assert.ok(Object.keys(TOPICS).includes('privacy'));
});
