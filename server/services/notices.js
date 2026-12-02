'use strict';
/**
 * server/services/notices.js
 * Lifecycle emails. Each (user, kind, ref) is sent at most once; a failed send
 * is forgotten so the next run retries it. Without Gmail credentials the mail
 * is printed to the server log instead (local "mail catcher").
 */
const C = require('../config');
const { q } = require('../db');
const { esc } = require('./html');

const fmtDate = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const link = (path, label) => `<a href="${esc(C.SITE_URL + path)}" style="display:inline-block;margin-top:14px;padding:10px 18px;border-radius:8px;background:#6755f6;color:#fff;text-decoration:none">${esc(label)}</a>`;
const list = names => (names?.length ? `<ul>${names.slice(0, 20).map(n => `<li>${esc(n)}</li>`).join('')}${names.length > 20 ? `<li>…and ${names.length - 20} more</li>` : ''}</ul>` : '');

function layout(title, body) {
  return `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;color:#1d2133;line-height:1.55">
  <p style="font-weight:700;color:#6755f6;margin:0 0 12px">Biswa Artifacts</p>
  <h2 style="margin:0 0 12px">${esc(title)}</h2>${body}
  <p style="color:#8a90a6;font-size:12px;margin-top:28px">You get this email because it affects your account and your published sites.
  Questions? Reply to this email or write to ${esc(C.ADMIN_EMAIL || 'support')}.</p></div>`;
}

/** Templates. `d` carries dates/names; returns [subject, html]. */
const TEMPLATES = {
  plan_ending: d => [`Your ${d.plan} plan ends in ${d.days} day${d.days === 1 ? '' : 's'}`, layout(`Your plan ends on ${fmtDate(d.endsAt)}`,
    `<p>Your <b>${esc(d.plan)}</b> plan ends in <b>${d.days} day${d.days === 1 ? '' : 's'}</b>. Plans don’t renew automatically.</p>
     <p>Renew now to keep every site online and all your limits.</p>${link('/pricing', 'Renew my plan')}`)],
  grace_started: d => ['Your plan has ended: 5-day grace period', layout('Your plan has ended',
    `<p>Your <b>${esc(d.plan)}</b> plan ended on ${fmtDate(d.endsAt)}. Everything keeps working until <b>${fmtDate(d.graceEndsAt)}</b>.</p>
     <p>After that, sites above the free limit go offline, and extra artifacts are archived ${C.LIFECYCLE.archiveDays} days later.</p>${link('/pricing', 'Renew now')}`)],
  grace_last_day: d => ['Last day before your sites go offline', layout('Your sites go offline tomorrow',
    `<p>Your grace period ends on <b>${fmtDate(d.graceEndsAt)}</b>. Sites above the free plan’s limit will then be taken offline.</p>
     <p>You can choose which sites stay online in the app, or renew to keep them all.</p>${link('/billing', 'Renew or choose what to keep')}`)],
  unpublished: d => [`${d.names.length} site${d.names.length === 1 ? ' was' : 's were'} taken offline`, layout('Some sites were taken offline',
    `<p>Your plan no longer covers this many published sites, so these went offline (nothing was deleted):</p>${list(d.names)}
     <p>Renew and they come back online automatically.</p>${link('/pricing', 'Renew and restore')}`)],
  archive_scheduled: d => [`${d.count} artifact${d.count === 1 ? '' : 's'} will be archived on ${fmtDate(d.archiveAt)}`, layout('Some artifacts will be archived',
    `<p>You have <b>${d.count}</b> more artifact${d.count === 1 ? '' : 's'} than your plan allows. On <b>${fmtDate(d.archiveAt)}</b> the extra ones (least recently edited first, never ones you marked “keep”) will be archived and hidden.</p>
     <p>Renew, delete some, or download a copy of everything before then.</p>${link('/billing', 'Renew or download my work')}`)],
  archive_soon: d => ['Archiving in 3 days', layout('Your extra artifacts are archived in 3 days',
    `<p>On <b>${fmtDate(d.archiveAt)}</b> artifacts above your plan’s limit will be archived. Renew or export your work now.</p>${link('/billing', 'Renew or download my work')}`)],
  archived: d => [`${d.names.length} artifact${d.names.length === 1 ? ' was' : 's were'} archived`, layout('Artifacts archived',
    `<p>These artifacts were archived and are no longer in your account:</p>${list(d.names)}
     <p>They are kept until <b>${fmtDate(d.purgeAt)}</b>. Renew your plan and they come back automatically, or contact us to recover them. After that date they are deleted permanently.</p>${link('/pricing', 'Renew and restore')}`)],
  purged: d => [`${d.names.length} archived artifact${d.names.length === 1 ? ' was' : 's were'} deleted`, layout('Archived artifacts deleted',
    `<p>These archived artifacts reached the end of their ${C.LIFECYCLE.purgeDays}-day hold and were deleted permanently:</p>${list(d.names)}`)],
  addon_ending: d => [`${d.name} ends tomorrow`, layout(`${d.name} ends soon`,
    `<p>Your <b>${esc(d.name)}</b> add-on ends on <b>${fmtDate(d.endsAt)}</b>. Anything above your limits after that (for example an extra published site) is taken offline.</p>${link('/billing', 'Buy it again')}`)],
};

let mailer = null;
const mailConfigured = () => !!(C.E.GMAIL_USER && C.E.GMAIL_APP_PASSWORD);

/** Send one notice unless already sent. Returns true if a mail went out. */
async function notify(userId, kind, ref, data) {
  const template = TEMPLATES[kind];
  if (!template) throw new Error(`Unknown notice ${kind}`);
  const { rows } = await q(
    `INSERT INTO lifecycle_notices (user_id,kind,ref) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING user_id`,
    [userId, kind, String(ref)]);
  if (!rows[0]) return false;
  const { rows: users } = await q('SELECT email,email_verified FROM users WHERE id=$1', [userId]);
  const to = users[0]?.email;
  if (!to) return false;
  const [subject, html] = template(data);
  try {
    if (!mailConfigured()) {
      console.log(`[mail:dev] to=${to} subject="${subject}"`);
      return true;
    }
    mailer ??= require('../mail');
    await mailer.send(to, subject, html);
    return true;
  } catch (err) {
    console.error(`[notices] ${kind} to user ${userId} failed:`, err.message);
    await q('DELETE FROM lifecycle_notices WHERE user_id=$1 AND kind=$2 AND ref=$3', [userId, kind, String(ref)]).catch(() => {});
    return false;
  }
}

module.exports = { notify, TEMPLATES };
