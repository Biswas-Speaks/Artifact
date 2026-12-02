'use strict';
/**
 * server/routes/contact.js
 *   POST  /contact                    public contact form (rate-limited, Turnstile, honeypot)
 *   GET   /admin/contact?status=new   admin inbox
 *   PATCH /admin/contact/:id          mark handled / new
 */
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const C = require('../config');
const mail = require('../mail');
const { esc } = require('../services/html');
const { clean } = require('../services/profile');
const { verifyTurnstile } = require('../services/turnstile');

const TOPICS = Object.freeze({
  general: 'General question',
  billing: 'Billing or payments',
  refund: 'Refund request',
  technical: 'Technical problem',
  'ai-connection': 'Connecting an AI assistant',
  abuse: 'Report abuse',
  privacy: 'Privacy or data request',
  partnership: 'Partnership or press',
});

const hashIp = ip => crypto.createHmac('sha256', C.IP_SALT).update(String(ip || '')).digest('hex').slice(0, 32);
const isEmail = v => typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** Validate a submission. Pure, exported for tests. */
function validateContact(body = {}) {
  const name = clean(body.name, 80);
  const email = String(body.email ?? '').trim().toLowerCase();
  const topic = String(body.topic ?? '');
  const message = clean(body.message, 4000, { multiline: true });
  if (!name) return { ok: false, error: 'Please tell us your name' };
  if (!isEmail(email)) return { ok: false, error: 'Enter a valid email address so we can reply' };
  if (!Object.hasOwn(TOPICS, topic)) return { ok: false, error: 'Choose what your message is about' };
  if (message.length < 10) return { ok: false, error: 'Please write a little more (at least 10 characters)' };
  return { ok: true, value: { name, email, topic, message } };
}

module.exports = function register(router, { q, requireDB, requireAuth, requireAdmin, requireUUID, wrap, sessionUser }) {
  const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, validate: false,
    keyGenerator: req => 'contact:' + (req.headers['cf-connecting-ip'] || req.ip),
    message: { error: 'You have sent several messages already. Please wait an hour, or email us directly.' },
  });

  router.post('/contact', requireDB, contactLimiter, wrap(async (req, res) => {
    const body = req.body || {};
    // Honeypot: real people never see or fill this field. Pretend success.
    if (typeof body.company_site === 'string' && body.company_site.trim()) return res.json({ ok: true });
    const ip = req.headers['cf-connecting-ip'] || req.ip;
    const captcha = await verifyTurnstile(body.turnstileToken, ip);
    if (!captcha.ok) return res.status(400).json({ error: 'Verification failed. Please try again.' });
    const v = validateContact(body);
    if (!v.ok) return res.status(400).json({ error: v.error });

    const session = await sessionUser(req.cookies?.sid).catch(() => null);
    const { name, email, topic, message } = v.value;
    const { rows } = await q(
      `INSERT INTO contact_messages (user_id,name,email,topic,message,ip_hash)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,created_at`,
      [session?.id || null, name, email, topic, message, hashIp(ip)]);

    // Notify the team; the message is already saved, so a mail failure is not the sender's problem.
    const html = `<p><b>${esc(TOPICS[topic])}</b> from ${esc(name)} &lt;${esc(email)}&gt;${session ? ' (signed in)' : ''}</p>
      <pre style="white-space:pre-wrap;font:14px/1.5 system-ui">${esc(message)}</pre>
      <p><a href="${esc(C.SITE_URL)}/admin?tab=messages">Open the inbox</a> · Reference ${esc(rows[0].id)}</p>`;
    if (C.ADMIN_EMAIL) {
      Promise.resolve(mail.send(C.ADMIN_EMAIL, `[Contact] ${TOPICS[topic]}: ${name}`.slice(0, 140), html))
        .catch(err => console.error('[contact] mail failed:', err.message));
    }
    res.json({ ok: true, reference: rows[0].id.slice(0, 8).toUpperCase() });
  }));

  router.get('/admin/contact', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
    const status = ['new', 'handled'].includes(req.query.status) ? req.query.status : null;
    const { rows } = await q(
      `SELECT c.id,c.name,c.email,c.topic,c.message,c.status,c.created_at,c.handled_at,u.username
       FROM contact_messages c LEFT JOIN users u ON u.id=c.user_id
       WHERE ($1::text IS NULL OR c.status=$1) ORDER BY c.created_at DESC LIMIT 200`, [status]);
    const { rows: counts } = await q(`SELECT COUNT(*) FILTER (WHERE status='new')::int AS new FROM contact_messages`);
    res.json({ messages: rows.map(m => ({ ...m, topicLabel: TOPICS[m.topic] || m.topic })), unread: counts[0].new });
  }));

  router.patch('/admin/contact/:id', requireDB, requireAuth, requireAdmin, requireUUID, wrap(async (req, res) => {
    const status = req.body?.status === 'new' ? 'new' : 'handled';
    const { rows } = await q(
      `UPDATE contact_messages SET status=$1, handled_at=CASE WHEN $1='handled' THEN NOW() ELSE NULL END
       WHERE id=$2 RETURNING id,status,handled_at`, [status, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Message not found' });
    res.json(rows[0]);
  }));
};

module.exports.TOPICS = TOPICS;
module.exports.validateContact = validateContact;
