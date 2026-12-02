'use strict';
/**
 * server/services/profile.js
 * Validation for profile details and profile pictures. Pure functions, so the
 * rules are unit-tested without a database.
 */

const LIMITS = { full_name: 80, bio: 280, company: 80, location: 80, website: 200 };
const AVATAR_MAX_BYTES = 300 * 1024;

/** Collapse whitespace and drop control characters (keeps newlines in bio). */
function clean(value, max, { multiline = false } = {}) {
  let s = String(value ?? '').normalize('NFC');
  s = multiline
    ? s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n')
    : s.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ');
  return s.trim().slice(0, max);
}

/** Optional phone: digits with an optional leading +, 7\u201315 digits (E.164 length). */
function normalisePhone(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { ok: true, value: '' };
  if (!/^\+?[\d\s().-]+$/.test(raw)) return { ok: false, error: 'Phone number can only contain digits, spaces, dashes, brackets and a leading +' };
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return { ok: false, error: 'Enter a phone number with 7\u201315 digits, including the country code' };
  return { ok: true, value: (raw.startsWith('+') ? '+' : '') + digits };
}

/** Optional website: http(s) only, adds https:// when no scheme is given. */
function normaliseWebsite(value) {
  let raw = String(value ?? '').trim();
  if (!raw) return { ok: true, value: '' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = 'https://' + raw;
  let url;
  try { url = new URL(raw); } catch { return { ok: false, error: 'Enter a valid website address' }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, error: 'Website must start with http:// or https://' };
  if (url.username || url.password) return { ok: false, error: 'Website must not contain a username or password' };
  if (!url.hostname.includes('.')) return { ok: false, error: 'Enter a valid website address' };
  const out = url.href;
  if (out.length > LIMITS.website) return { ok: false, error: `Website must be at most ${LIMITS.website} characters` };
  return { ok: true, value: out };
}

/**
 * Validate the optional profile fields of a settings update. Missing keys are
 * left out of the result (so older clients don't wipe them).
 * @returns {{ ok: true, fields: Record<string,string> } | { ok: false, error: string }}
 */
function profileFields(body = {}) {
  const fields = {};
  if ('bio' in body) fields.bio = clean(body.bio, LIMITS.bio, { multiline: true });
  if ('company' in body) fields.company = clean(body.company, LIMITS.company);
  if ('location' in body) fields.location = clean(body.location, LIMITS.location);
  if ('phone' in body) {
    const r = normalisePhone(body.phone);
    if (!r.ok) return r;
    fields.phone = r.value;
  }
  if ('website' in body) {
    const r = normaliseWebsite(body.website);
    if (!r.ok) return r;
    fields.website = r.value;
  }
  return { ok: true, fields };
}

/**
 * Identify a picture by its bytes, never by the declared type. Only raster
 * formats that browsers render inertly are allowed (SVG can carry scripts).
 * @returns {'image/png'|'image/jpeg'|'image/webp'|null}
 */
function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

module.exports = { LIMITS, AVATAR_MAX_BYTES, clean, normalisePhone, normaliseWebsite, profileFields, sniffImage };
