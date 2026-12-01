'use strict';

/**
 * Cloudflare Turnstile server-side verification.
 * When TURNSTILE_SECRET is unset, checks are disabled (development).
 * Any verification error fails closed.
 */

const C = require('../config');

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

async function verifyTurnstile(token, ip) {
  if (!C.TURNSTILE_SECRET) return { ok: true };
  if (typeof token !== 'string' || !token || token.length > 2048) return { ok: false };
  try {
    const body = new URLSearchParams({ secret: C.TURNSTILE_SECRET, response: token, remoteip: ip || '' });
    const resp = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await resp.json();
    return { ok: data.success === true };
  } catch (err) {
    console.error('[turnstile] verification error:', err.message);
    return { ok: false };
  }
}

module.exports = { verifyTurnstile };
