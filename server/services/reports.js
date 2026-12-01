'use strict';

/**
 * Abuse reports for published artifacts — shared by POST /api/report and the
 * report form served on artifact subdomains (/__report).
 * Three distinct reporter IPs with open reports suspend the artifact.
 */

const crypto = require('crypto');
const C = require('../config');
const { q } = require('../db');
const mail = require('../mail');
const { verifyTurnstile } = require('./turnstile');
const { esc } = require('./html');

const VALID_REASONS = Object.freeze(['spam', 'phishing', 'malware', 'misinformation', 'illegal', 'harassment', 'other']);
const AUTO_SUSPEND_THRESHOLD = 3;

const hashIp = (ip) => crypto.createHmac('sha256', C.IP_SALT).update(String(ip || '')).digest('hex').slice(0, 32);

/** @returns {Promise<{ok:true}|{ok:false,error:string,status:number}>} */
async function submitReport({ artifactId, reason, message, turnstileToken, ip }) {
  if (!VALID_REASONS.includes(reason)) return { ok: false, error: 'Please select a reason.', status: 400 };
  const captcha = await verifyTurnstile(turnstileToken, ip);
  if (!captcha.ok) return { ok: false, error: 'Bot check failed. Please try again.', status: 403 };

  const { rows: art } = await q('SELECT name,subdomain FROM artifacts WHERE id=$1', [artifactId]);
  if (!art[0]) return { ok: false, error: 'Artifact not found', status: 404 };

  await q('INSERT INTO reports (artifact_id,reason,message,reporter_ip_hash) VALUES ($1,$2,$3,$4)',
    [artifactId, reason, String(message || '').slice(0, 500), hashIp(ip)]);
  const { rows } = await q(
    `SELECT COUNT(DISTINCT reporter_ip_hash)::int AS n FROM reports WHERE artifact_id=$1 AND status='open'`, [artifactId]);
  if (rows[0].n >= AUTO_SUSPEND_THRESHOLD) {
    await q(`UPDATE artifacts SET status='suspended' WHERE id=$1 AND status='published'`, [artifactId]);
  }

  if (C.ADMIN_EMAIL) {
    mail.send(C.ADMIN_EMAIL, `Report received: ${art[0].name} — Biswa Artifacts`,
      `<p>New report. Artifact: ${esc(art[0].name)} (${esc(art[0].subdomain)}.${esc(C.BASE)})<br>Reason: ${esc(reason)}</p>
       <p><a href="${esc(C.SITE_URL)}/admin">Review →</a></p>`
    ).catch(e => console.error('[mail] report notify:', e.message));
  }
  return { ok: true };
}

module.exports = { submitReport, VALID_REASONS, hashIp };
