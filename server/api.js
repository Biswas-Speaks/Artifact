/**
 * server/api.js
 * REST API router — mounted at /api by server/app.js.
 *
 * Sections:
 *   Auth          POST /auth/login  /auth/logout  /auth/signup  /auth/forgot  /auth/reset
 *   Verification  POST /auth/resend-verification
 *   Session       GET  /me          GET /config
 *   Subdomains    GET  /subdomain-check
 *   Artifacts     CRUD + publish / unpublish / versions / revert
 *   Files         Cloudflare R2 presigned-URL upload flow  (Part 1: status + quota)
 *   Images        Cloudinary direct upload                 (Part 1: bytes + quota)
 *   Usage         GET  /usage                              (Part 1)
 *   AI Settings   GET/POST/PUT/PATCH/DELETE /ai/settings   (Part 3)
 *                 POST /ai/verify   POST /ai/recheck
 *   AI Generate   POST /artifacts/:id/ai                   (Part 3)
 *   Settings      Profile + password change
 *   Admin         User management + artifact moderation + reports
 */

'use strict';

const express    = require('express');
const bcrypt     = require('bcryptjs');
const crypto     = require('crypto');
const rateLimit  = require('express-rate-limit');

const { q, isReady, transaction } = require('./db');
const C                          = require('./config');
const { limitError, errorExtras } = require('./services/limits');
const { lifecycleStatus } = require('./services/lifecycle');
const { getEntitlements } = require('./entitlements');
const { artifactAccess } = require('./services/artifact-access');
const { userWrite } = require('./middleware/user-write');
const { claimSubdomain } = require('./services/subdomains');
const mail                       = require('./mail');
const TPL                        = require('./templates');
const { validateSubdomain }      = require('./names');
const { encryptKey, decryptKey } = require('./ai/encrypt');

const router = express.Router();

// ── Shared helpers ──────────────────────────────────────────────────────────

const wrap        = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const badRequest  = (res, msg, code = 400) => res.status(code).json({ error: msg });
const UUID_RE     = /^[0-9a-f-]{36}$/i;
const sha256      = (s) => crypto.createHash('sha256').update(s).digest('hex');
const requireUUID = (req, res, next) =>
  UUID_RE.test(req.params.id) ? next() : badRequest(res, 'Invalid id', 404);

const { esc } = require('./services/html');
const profile = require('./services/profile');

/** Columns safe to return to the signed-in user. */
const PUBLIC_USER_COLS = 'id,username,email,full_name,role,must_change_password,email_verified,trusted,banned,is_admin,bio,phone,company,location,website,avatar_version';

const isEmail    = (v) => typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isPassword = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 200;

const requireDB = (_req, res, next) => {
  if (isReady()) return next();
  res.status(503).json({ error: 'Database not ready yet. Please try again shortly.' });
};

// ── Auth middleware ─────────────────────────────────────────────────────────

const { requireAuth, sessionUser, setSessionCookie } = require('./middleware/auth');
const { verifyTurnstile } = require('./services/turnstile');
const { submitReport, VALID_REASONS } = require('./services/reports');
const { consumeEmailToken } = require('./services/email-tokens');

const requireAdmin = wrap(async (req, res, next) => {
  const { rows } = await q('SELECT is_admin FROM users WHERE id=$1', [req.uid]);
  if (!rows[0]?.is_admin) return badRequest(res, 'Admin only', 403);
  next();
});

const requireVerified = wrap(async (req, res, next) => {
  const { rows } = await q('SELECT email_verified FROM users WHERE id=$1', [req.uid]);
  if (!rows[0]?.email_verified) {
    return res.status(403).json({ error: 'Please verify your email address before publishing.', code: 'EMAIL_UNVERIFIED' });
  }
  next();
});

// ── Rate limiters ───────────────────────────────────────────────────────────

const clientIp = (req) => req.headers['cf-connecting-ip'] || req.ip;
const makeLimit = (windowMs, limit, msg, keyGenerator = clientIp) => rateLimit({
  windowMs, limit,
  standardHeaders: true, legacyHeaders: false, validate: false,
  keyGenerator,
  message: { error: msg || 'Too many attempts. Try again later.' },
});

const authLimiter         = makeLimit(15 * 60 * 1000, 40);
const reportLimiter       = makeLimit(60 * 60 * 1000, 5,  'Too many reports from this IP. Try later.');
const resendLimiter       = makeLimit(60 * 60 * 1000, 3,  'Too many resend requests. Try later.');
const subdomainCheckLimit = makeLimit(60 * 1000,       60, 'Too many checks. Slow down.');
// Per account (publishing needs sign-in), so people behind one network don't block each other.
const publishLimiter      = makeLimit(60 * 1000,       10, 'Too many publish requests. Try later.', req => 'u:' + (req.uid || clientIp(req)));
const aiVerifyLimiter     = makeLimit(60 * 1000,       10, 'Too many AI verify attempts. Try later.');

// ── Draft hash ──────────────────────────────────────────────────────────────

const draftHash = (pages, css, js) =>
  crypto.createHash('sha1')
    .update(JSON.stringify(pages) + css + js)
    .digest('hex')
    .slice(0, 16);

// ══════════════════════════════════════════════════════════════════
//  PUBLIC ENDPOINTS
// ══════════════════════════════════════════════════════════════════

router.get('/openapi.json', (_req, res) => res.json(require('./services/integration-schema').openapi(C.SITE_URL)));

/** Public integration catalogue for the developer docs page. */
router.get('/integration', (_req, res) => {
  const { tools, SCOPES, AI_INSTRUCTIONS } = require('./services/integration-schema');
  res.set('Cache-Control', 'public, max-age=300').json({
    siteUrl: C.SITE_URL,
    mcpUrl: `${C.SITE_URL}/mcp`,
    openapiUrl: `${C.SITE_URL}/api/openapi.json`,
    oauth: {
      metadata: `${C.SITE_URL}/.well-known/oauth-authorization-server`,
      authorize: `${C.SITE_URL}/oauth/authorize`, token: `${C.SITE_URL}/oauth/token`, register: `${C.SITE_URL}/oauth/register`,
    },
    scopes: SCOPES,
    tools: tools.map(t => ({ name: t.name, method: t.method, path: t.path, scope: t.scope, description: t.description,
      readOnly: t.annotations.readOnlyHint, destructive: t.annotations.destructiveHint, inputSchema: t.inputSchema })),
    instructions: AI_INSTRUCTIONS,
  });
});

router.get('/config', (_req, res) =>
  res.json({
    base:             C.BASE,
    proto:            C.PROTO,
    port:             C.PPORT,
    signup:           true,
    turnstileSiteKey: C.TURNSTILE_SITE_KEY,
    approvalMode:     C.APPROVAL_MODE,
    // Free-tier quotas; signed-in users get their effective limits from /usage.
    quotas: {
      maxPublished:      C.PLAN_BY_ID.free.published,
      maxArtifacts:      C.PLAN_BY_ID.free.artifacts,
      maxArtifactBytes:  C.MAX_ARTIFACT_BYTES,
      maxImages:         C.PLAN_BY_ID.free.images,
      maxImageStorageMb: C.PLAN_BY_ID.free.imageMB,
      maxFileStorageMb:  C.PLAN_BY_ID.free.fileMB,
    },
  })
);

router.get('/me', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!isReady()) return res.json({ user: null });
  const session = await sessionUser(req.cookies?.sid);
  if (!session) return res.json({ user: null });
  const { rows } = await q(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id=$1`, [session.id]);
  res.json({ user: rows[0] || null });
}));

// ── Subdomain availability check ────────────────────────────────────────────

router.get('/subdomain-check', requireDB, subdomainCheckLimit, wrap(async (req, res) => {
  const name = String(req.query.name || '').toLowerCase().trim();
  const v = validateSubdomain(name, false);
  if (!v.ok) return res.json({ available: false, reason: v.reason });

  // Artifacts and notebook workspaces share one subdomain namespace.
  const excludeId = UUID_RE.test(req.query.exclude || '') ? req.query.exclude : null;
  const { rows } = await q(
    `SELECT id FROM artifacts WHERE subdomain=$1 AND ($2::uuid IS NULL OR id<>$2::uuid)
     UNION ALL SELECT id FROM note_workspaces WHERE slug=$1`,
    [name, excludeId]
  );
  if (rows.length > 0) return res.json({ available: false, reason: 'That subdomain is already taken' });
  res.json({ available: true });
}));

// ── Authentication ──────────────────────────────────────────────────────────

router.post('/auth/signup', requireDB, authLimiter, wrap(async (req, res) => {
  if (!!C.TURNSTILE_SECRET !== !!C.TURNSTILE_SITE_KEY) return badRequest(res, 'Signup verification is not configured correctly', 503);
  const captcha = await verifyTurnstile(req.body?.turnstileToken, req.ip);
  if (!captcha.ok) return badRequest(res, 'Verification failed or expired. Please retry.', 400);
  const { username = '', email = '', password = '', full_name = '' } = req.body || {};
  if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) return badRequest(res, 'Username: 3–30 characters, letters/numbers/. _ -');
  if (!isEmail(email))                           return badRequest(res, 'Enter a valid email address');
  if (!isPassword(password))                     return badRequest(res, 'Password must be 8–200 characters');

  const hash = await bcrypt.hash(String(password), 10);
  let user;
  try {
    const { rows } = await q(
      `INSERT INTO users (username,email,password_hash,full_name,active,email_verified)
       VALUES ($1,$2,$3,$4,TRUE,FALSE)
       RETURNING ${PUBLIC_USER_COLS}`,
      [username.toLowerCase(), email.toLowerCase(), hash, String(full_name).slice(0, 80)]
    );
    user = rows[0];
  } catch (err) {
    if (err.code === '23505') return badRequest(res, 'Username or email already exists', 409);
    throw err;
  }

  sendVerificationEmail(user.id, user.email).catch(err => console.error('[mail] verification:', err.message));
  setSessionCookie(res, user.id);
  res.json({ user });
}));

router.post('/auth/login', requireDB, authLimiter, wrap(async (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const { rows } = await q(
    `SELECT ${PUBLIC_USER_COLS},password_hash,active,session_version
     FROM   users WHERE username=$1 OR email=$1`,
    [String(username).toLowerCase().trim()]
  );
  const user = rows[0];
  if (!user || !(await bcrypt.compare(String(password), user.password_hash))) return badRequest(res, 'Wrong username or password', 401);
  if (!user.active) return badRequest(res, 'Your account has been deactivated. Contact admin.', 403);
  if (user.banned)  return badRequest(res, 'Your account has been suspended.', 403);

  if (user.email_verified && C.ADMIN_EMAIL && user.email.toLowerCase() === C.ADMIN_EMAIL && !user.is_admin) {
    await q(`UPDATE users SET role='admin',is_admin=TRUE,trusted=TRUE,email_verified=TRUE WHERE id=$1`, [user.id]);
    user.role = 'admin'; user.is_admin = true; user.trusted = true; user.email_verified = true;
  }
  if ((user.role === 'admin') !== user.is_admin) {
    const synced = user.role === 'admin';
    await q(`UPDATE users SET is_admin=$1 WHERE id=$2`, [synced, user.id]);
    user.is_admin = synced;
  }

  setSessionCookie(res, user.id, user.session_version);
  res.json({ user: { id: user.id, username: user.username, email: user.email, full_name: user.full_name,
    role: user.role, must_change_password: user.must_change_password, email_verified: user.email_verified,
    trusted: user.trusted, banned: user.banned, is_admin: user.is_admin } });
}));

router.post('/auth/logout', (_req, res) => { res.clearCookie('sid'); res.json({ ok: true }); });

router.post('/auth/forgot', requireDB, authLimiter, wrap(async (req, res) => {
  const email = String((req.body || {}).email || '').toLowerCase();
  const { rows } = await q('SELECT id FROM users WHERE email=$1', [email]);
  if (rows[0]) {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256(token);
    await q('DELETE FROM reset_tokens WHERE user_id=$1', [rows[0].id]);
    await q(`INSERT INTO reset_tokens (token_hash,user_id,expires_at) VALUES ($1,$2,now()+INTERVAL '30 minutes')`,
      [tokenHash, rows[0].id]);
    const resetLink = `${C.SITE_URL}/reset?token=${token}`;
    mail.send(email, 'Reset your Biswa Artifacts password',
      `<p>Click below to set a new password. The link expires in 30 minutes.</p>
       <p><a href="${resetLink}" style="background:#6d5df6;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Reset password</a></p>
       <p style="color:#888">If you did not request this, you can ignore this email.</p>`
    ).catch(err => console.error('[mail] forgot:', err.message));
  }
  res.json({ ok: true });
}));

router.post('/auth/reset', requireDB, authLimiter, wrap(async (req, res) => {
  const { token = '', password = '' } = req.body || {};
  if (!isPassword(password)) return badRequest(res, 'Password must be 8–200 characters');
  const hash = await bcrypt.hash(password, 10);
  // Consume the token and change the password atomically; signs out other sessions.
  const ok = await transaction(async query => {
    const { rows } = await query(
      'DELETE FROM reset_tokens WHERE token_hash=$1 AND expires_at>now() RETURNING user_id',
      [sha256(String(token))]
    );
    if (!rows[0]) return false;
    await query('UPDATE users SET password_hash=$1,must_change_password=FALSE,session_version=session_version+1 WHERE id=$2',
      [hash, rows[0].user_id]);
    await query('DELETE FROM reset_tokens WHERE user_id=$1', [rows[0].user_id]);
    return true;
  });
  if (!ok) return badRequest(res, 'This reset link is invalid or has expired');
  res.json({ ok: true });
}));

// ── Email verification ──────────────────────────────────────────────────────

async function sendVerificationEmail(userId, email) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(token);
  await q('DELETE FROM email_tokens WHERE user_id=$1', [userId]);
  await q(`INSERT INTO email_tokens (token_hash,user_id,expires_at) VALUES ($1,$2,now()+INTERVAL '24 hours')`,
    [tokenHash, userId]);
  const link = `${C.SITE_URL}/verify?token=${token}`;
  return mail.send(email, 'Confirm your Biswa Artifacts email',
    `<div style="font-family:system-ui;max-width:480px;margin:auto;padding:32px">
      <h2>✦ Confirm your email</h2>
      <p>Click the button below to verify your email address. The link expires in 24 hours.</p>
      <p><a href="${esc(link)}" style="background:#6d5df6;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;display:inline-block">Confirm email →</a></p>
      <p style="color:#888;font-size:13px">If you did not sign up for Biswa Artifacts, you can ignore this.</p>
    </div>`
  );
}

router.get('/verify-token', requireDB, wrap(async (req, res) => {
  const token = String(req.query.token || '');
  if (!token) return badRequest(res, 'Missing token');
  if (!(await consumeEmailToken(token))) return badRequest(res, 'This verification link is invalid or has expired');
  res.json({ ok: true });
}));

router.post('/auth/resend-verification', requireDB, requireAuth, resendLimiter, wrap(async (req, res) => {
  const { rows } = await q('SELECT email,email_verified FROM users WHERE id=$1', [req.uid]);
  if (!rows[0]) return badRequest(res, 'User not found', 404);
  if (rows[0].email_verified) return badRequest(res, 'Email already verified');
  await sendVerificationEmail(req.uid, rows[0].email);
  res.json({ ok: true });
}));

// ══════════════════════════════════════════════════════════════════
//  ARTIFACTS
// ══════════════════════════════════════════════════════════════════

const ARTIFACT_COLS = `
  id, name, type, subdomain, status, review_status,
  (pw_hash IS NOT NULL) AS locked,
  updated_at, published_at, keep_online, (lifecycle_unpublished_at IS NOT NULL AND status='draft') AS offline_by_plan,
  CASE WHEN draft_hash IS DISTINCT FROM live_hash THEN true ELSE false END AS has_changes
`;

router.get('/artifacts', requireDB, requireAuth, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT ${ARTIFACT_COLS}, user_id, CASE WHEN user_id=$1 THEN 'owner' ELSE (SELECT role FROM artifact_collaborators WHERE artifact_id=artifacts.id AND user_id=$1) END AS access_role FROM artifacts WHERE user_id=$1 OR id IN (SELECT artifact_id FROM artifact_collaborators WHERE user_id=$1) ORDER BY updated_at DESC`,
    [req.uid]
  );
  const owned = rows.filter(r => r.user_id === req.uid);
  const publishedCount = owned.filter(r => r.status === 'published' || r.review_status === 'pending').length;
  const { limits } = await getEntitlements(req.uid);
  const maxPublished = limits.published;
  const maxTotal = limits.artifacts;
  res.json({ items: rows, quota: { published: publishedCount, maxPublished, total: owned.length, maxTotal } });
}));

router.post('/artifacts', requireDB, requireAuth, userWrite(async (req, res, q, afterCommit) => {
  // Validate input before checking quota, so errors explain the real problem.
  const { name = 'Untitled', type = 'web' } = req.body || {};
  if (typeof name !== 'string') return badRequest(res, 'name must be a string');
  if (typeof type !== 'string' || !Object.hasOwn(TPL, type)) return badRequest(res, `Unknown artifact type "${type}". Use one of: ${Object.keys(TPL).join(', ')}`);
  const { limits } = await getEntitlements(req.uid, q);
  const maxArtifacts = limits.artifacts;
  const { rows: cnt } = await q('SELECT COUNT(*) AS n FROM artifacts WHERE user_id=$1', [req.uid]);
  if (Number(cnt[0].n) >= maxArtifacts) throw limitError('artifacts', Number(cnt[0].n), maxArtifacts);

  const template = TPL[type]();
  const hash = draftHash(template.pages, template.css, template.js);
  const { rows } = await q(
    `INSERT INTO artifacts (user_id,name,type,pages,css,js,draft_hash) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [req.uid, String(name).slice(0, 80) || 'Untitled', type, JSON.stringify(template.pages), template.css, template.js, hash]
  );
  res.json({ id: rows[0].id });
}));

router.get('/artifacts/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  const access = await artifactAccess(req.params.id, req.uid);
  const { rows } = await q(
    `SELECT ${ARTIFACT_COLS}, user_id, pages, css, js FROM artifacts WHERE id=$1`, [req.params.id]
  );
  rows[0] ? res.json({ ...rows[0], access_role: access.access_role }) : badRequest(res, 'Artifact not found', 404);
}));

router.put('/artifacts/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  await artifactAccess(req.params.id, req.uid, 'write');
  // name, css and js are optional: omitted fields keep their current value.
  const { name, pages, css, js } = req.body || {};
  const problem = validateArtifactBody({ name, pages, css, js });
  if (problem) return badRequest(res, problem);

  const { rows: current } = await q('SELECT user_id,name,css,js FROM artifacts WHERE id=$1', [req.params.id]);
  if (!current[0]) return badRequest(res, 'Artifact not found', 404);
  const next = {
    name: name === undefined ? current[0].name : (name.trim().slice(0, 80) || current[0].name),
    css: css === undefined ? current[0].css : css,
    js: js === undefined ? current[0].js : js,
  };

  // Plan rule: maximum artifact size (owner's plan applies, also for editors).
  const totalBytes = pages.reduce((s, p) => s + Buffer.byteLength(p.h), 0) + Buffer.byteLength(next.css) + Buffer.byteLength(next.js);
  const { limits } = await getEntitlements(current[0].user_id);
  if (totalBytes > limits.artifactKB * 1024) throw limitError('artifactKB', Math.ceil(totalBytes / 1024), limits.artifactKB, `Artifact too large (${Math.ceil(totalBytes / 1024)} KB; this plan allows ${limits.artifactKB} KB). Make it smaller or upgrade your plan.`, 413);

  const cleanPages = pages.map(p => ({ n: p.n, h: p.h }));
  const hash = draftHash(cleanPages, next.css, next.js);
  const { rowCount } = await q(
    `UPDATE artifacts SET name=$1,pages=$2,css=$3,js=$4,draft_hash=$5,updated_at=now() WHERE id=$6 AND (user_id=$7 OR EXISTS (SELECT 1 FROM artifact_collaborators WHERE artifact_id=artifacts.id AND user_id=$7 AND role='editor'))`,
    [next.name, JSON.stringify(cleanPages), next.css, next.js, hash, req.params.id, req.uid]
  );
  rowCount ? res.json({ ok: true }) : badRequest(res, 'Artifact not found', 404);
}));

// ── Publish ──────────────────────────────────────────────────────────────────

router.post('/artifacts/:id/publish', requireDB, requireAuth, requireVerified, publishLimiter, requireUUID, userWrite(async (req, res, q, afterCommit) => {
  const { subdomain = '', protect = false, password = '' } = req.body || {};
  const sub = String(subdomain).toLowerCase().trim();

  const { rows: userRow } = await q('SELECT is_admin FROM users WHERE id=$1', [req.uid]);
  const isAdmin = !!userRow[0]?.is_admin;
  const v = validateSubdomain(sub, isAdmin);
  if (!v.ok) return badRequest(res, v.reason);

  await claimSubdomain(q, sub, 'artifact', req.params.id);
  const { rows: cur } = await q(
    `SELECT id,pages,css,js,pw_hash,status,review_status,subdomain AS current_sub FROM artifacts WHERE id=$1 AND user_id=$2 FOR UPDATE`,
    [req.params.id, req.uid]
  );
  if (!cur[0]) return badRequest(res, 'Artifact not found', 404);

  const entitlement = await getEntitlements(req.uid, q);
  if (cur[0].status !== 'published' && cur[0].review_status !== 'pending') {
    const maxPublished = entitlement.limits.published;
    const publishedNow = await countPublished(q, req.uid);
    if (publishedNow >= maxPublished) throw limitError('published', publishedNow, maxPublished, `Published site limit reached (${publishedNow} of ${maxPublished}). Unpublish one, upgrade your plan or add a Publish Boost.`);
  }

  let pwHash = null;
  if (protect && !entitlement.passwordSharing && !isAdmin && !(cur[0].pw_hash && !password)) {
    return badRequest(res, 'Password-protected sharing requires a paid plan.', 402);
  }
  if (protect && password && (typeof password !== 'string' || password.length < 4 || password.length > 200)) {
    return badRequest(res, 'Site password must be 4–200 characters');
  }
  if (protect) {
    if (password)            pwHash = await bcrypt.hash(String(password), 10);
    else if (cur[0].pw_hash) pwHash = cur[0].pw_hash;
    else                     return badRequest(res, 'A password is required when protect is true');
  }

  const { rows: userTrust } = await q('SELECT trusted FROM users WHERE id=$1', [req.uid]);
  const isTrusted = isAdmin || !!userTrust[0]?.trusted;
  const isFirstPublish = cur[0].status !== 'published';
  const needsReview = !isTrusted && C.APPROVAL_MODE === 'manual' && isFirstPublish;
  const newReviewStatus = needsReview ? 'pending' : 'approved';
  const newStatus = needsReview ? 'draft' : 'published';

  if (!isFirstPublish) await saveVersion(req.params.id, 'manual', null, q);

  try {
    await q(
      `UPDATE artifacts SET subdomain=$1,status=$2,review_status=$3,pw_hash=$4,
              live_pages=pages,live_css=css,live_js=js,live_hash=draft_hash,
              published_at=CASE WHEN $2='published' THEN now() ELSE published_at END,
              lifecycle_unpublished_at=NULL,updated_at=now()
       WHERE id=$5 AND user_id=$6`,
      [sub, newStatus, newReviewStatus, pwHash, req.params.id, req.uid]
    );
  } catch (err) {
    if (err.code === '23505') return badRequest(res, 'That subdomain is already taken', 409);
    throw err;
  }

  if (!needsReview && isFirstPublish) await q('UPDATE users SET trusted=TRUE WHERE id=$1', [req.uid]);

  if (needsReview && C.ADMIN_EMAIL) {
    afterCommit(() => mail.send(C.ADMIN_EMAIL, 'New artifact awaiting review — Biswa Artifacts',
      `<p>Artifact ID: <code>${esc(req.params.id)}</code><br>Subdomain: <code>${esc(sub)}</code></p>
       <p><a href="${esc(C.SITE_URL)}/admin">Review →</a></p>`
    ));
    return res.json({ ok: true, pending: true, subdomain: sub });
  }

  res.json({ ok: true, subdomain: sub, locked: !!pwHash, review_status: newReviewStatus });
}));

router.post('/artifacts/:id/unpublish', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  await artifactAccess(req.params.id, req.uid, 'owner');
  // A deliberate unpublish is never undone by the plan lifecycle.
  await q(`UPDATE artifacts SET status='draft',review_status='approved',lifecycle_unpublished_at=NULL WHERE id=$1 AND user_id=$2`, [req.params.id, req.uid]);
  res.json({ ok: true });
}));

// ── Version history ─────────────────────────────────────────────────────────

const PAGE_NAME_RE = /^[a-z0-9-]{1,40}\.html$/;

/** Validate an artifact update body; returns a precise message or null. */
function validateArtifactBody({ name, pages, css, js }) {
  if (name !== undefined && typeof name !== 'string') return 'name must be a string';
  if (css !== undefined && typeof css !== 'string') return 'css must be a string';
  if (js !== undefined && typeof js !== 'string') return 'js must be a string';
  if (!Array.isArray(pages)) return 'pages must be an array of {"n": "<name>.html", "h": "<body HTML>"}';
  if (pages.length < 1 || pages.length > 30) return 'pages must contain 1–30 pages';
  const seen = new Set();
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (!p || typeof p !== 'object') return `pages[${i}] must be an object with "n" and "h"`;
    if (typeof p.n !== 'string' || !PAGE_NAME_RE.test(p.n)) return `pages[${i}].n must match ^[a-z0-9-]{1,40}\\.html$ (got ${JSON.stringify(p.n)})`;
    if (typeof p.h !== 'string') return `pages[${i}].h must be a string of HTML`;
    if (seen.has(p.n)) return `pages[${i}].n "${p.n}" is duplicated`;
    seen.add(p.n);
  }
  if (!seen.has('index.html')) return 'pages must include index.html';
  return null;
}

/** Artifacts that occupy a publish slot: live or awaiting first-publish review. */
async function countPublished(query, uid) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM artifacts WHERE user_id=$1 AND (status='published' OR review_status='pending')`, [uid]);
  return rows[0].n;
}

/** Save the current draft as a version snapshot (max 30 per artifact). */
async function saveVersion(artifactId, source, prompt = null, q = require('./db').q) {
  const { rows } = await q(`SELECT pages,css,js FROM artifacts WHERE id=$1`, [artifactId]);
  if (!rows[0]) return null;

  const sizeBytes = JSON.stringify(rows[0].pages).length + (rows[0].css || '').length + (rows[0].js || '').length;

  const { rows: inserted } = await q(
    `INSERT INTO artifact_versions (artifact_id,pages,css,js,source,prompt,size_bytes,created_at,published_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,clock_timestamp(),clock_timestamp()) RETURNING id`,
    [artifactId, JSON.stringify(rows[0].pages), rows[0].css || '', rows[0].js || '', source, prompt, sizeBytes]
  );

  // Prune to newest 30
  await q(`
    DELETE FROM artifact_versions
    WHERE  artifact_id=$1
      AND  id NOT IN (
        SELECT id FROM artifact_versions WHERE artifact_id=$1
        ORDER BY created_at DESC LIMIT 30
      )
  `, [artifactId]);

  return inserted[0]?.id || null;
}

router.get('/artifacts/:id/versions', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  await artifactAccess(req.params.id, req.uid);

  const { rows } = await q(
    `SELECT id, source, prompt, size_bytes, created_at
     FROM   artifact_versions
     WHERE  artifact_id=$1
     ORDER  BY created_at DESC`,
    [req.params.id]
  );
  res.json({ versions: rows });
}));

/** Restore a version into the draft — saves current draft first. */
router.post('/artifacts/:id/versions/:vid/restore', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.vid)) return badRequest(res, 'Invalid version id', 404);

  await transaction(async query => {
    // Lock the artifact and re-check access so a concurrent removal is honoured.
    await query('SELECT id FROM artifacts WHERE id=$1 FOR UPDATE', [req.params.id]);
    await artifactAccess(req.params.id, req.uid, 'write', query);
    const { rows: ver } = await query(
      'SELECT pages,css,js FROM artifact_versions WHERE id=$1 AND artifact_id=$2',
      [req.params.vid, req.params.id]
    );
    if (!ver[0]) throw Object.assign(new Error('Version not found'), { status: 404 });
    await saveVersion(req.params.id, 'rollback', null, query); // keep the current draft
    const hash = draftHash(ver[0].pages, ver[0].css, ver[0].js);
    await query(
      `UPDATE artifacts SET pages=$1,css=$2,js=$3,draft_hash=$4,updated_at=now() WHERE id=$5`,
      [JSON.stringify(ver[0].pages), ver[0].css, ver[0].js, hash, req.params.id]
    );
  });
  res.json({ ok: true });
}));

router.post('/artifacts/:id/revert', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT live_pages,live_css,live_js,live_hash FROM artifacts WHERE id=$1 AND user_id=$2`,
    [req.params.id, req.uid]
  );
  if (!rows[0]) return badRequest(res, 'Artifact not found', 404);
  if (!rows[0].live_pages) return badRequest(res, 'No live version to revert to');
  await q(
    `UPDATE artifacts SET pages=live_pages,css=live_css,js=live_js,draft_hash=live_hash,updated_at=now() WHERE id=$1 AND user_id=$2`,
    [req.params.id, req.uid]
  );
  res.json({ ok: true });
}));

router.delete('/artifacts/:id', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  await artifactAccess(req.params.id, req.uid, 'owner');
  await transaction(async (query) => {
    await query('DELETE FROM artifacts WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
    await query('DELETE FROM secret_proxy_routes WHERE artifact_id=$1 AND user_id=$2', [req.params.id, req.uid]);
  });
  res.json({ ok: true });
}));

// ══════════════════════════════════════════════════════════════════
//  USAGE — Part 1
// ══════════════════════════════════════════════════════════════════

router.get('/usage', requireDB, requireAuth, wrap(async (req, res) => {
  const [counts, entitlement] = await Promise.all([
    q(`SELECT
         (SELECT COUNT(*) FROM artifacts WHERE user_id=$1 AND (status='published' OR review_status='pending'))::int AS published,
         (SELECT COUNT(*) FROM artifacts WHERE user_id=$1)::int AS artifacts,
         (SELECT COUNT(*) FROM diagrams  WHERE user_id=$1)::int AS diagrams,
         (SELECT COUNT(*) FROM images    WHERE user_id=$1)::int AS images,
         (SELECT COALESCE(SUM(bytes),0) FROM images WHERE user_id=$1)::bigint AS image_bytes,
         (SELECT COALESCE(SUM(size),0)  FROM files  WHERE user_id=$1 AND status='ready')::bigint AS file_bytes`, [req.uid]),
    getEntitlements(req.uid),
  ]);
  const used = counts.rows[0];
  const { limits, planId, active } = entitlement;
  res.json({
    plan:      { id: planId, active, inGrace: entitlement.inGrace, graceEndsAt: entitlement.graceEndsAt, expiresAt: entitlement.expiresAt },
    published: { used: used.published, max: limits.published },
    artifacts: { used: used.artifacts, max: limits.artifacts },
    diagrams:  { used: used.diagrams,  max: limits.diagrams },
    images:    { used: used.images, max: limits.images, usedBytes: Number(used.image_bytes), maxBytes: limits.imageMB * 1024 * 1024 },
    files:     { usedBytes: Number(used.file_bytes), maxBytes: limits.fileMB * 1024 * 1024 },
    limits,
    passwordSharing: entitlement.passwordSharing,
    lifecycle: await lifecycleStatus(req.uid, entitlement),
  });
}));

// ══════════════════════════════════════════════════════════════════
//  FILES — Cloudflare R2  (Part 1: status + real-size confirm)
// ══════════════════════════════════════════════════════════════════

require('./routes/storage')(router, { requireDB, requireAuth, requireUUID, wrap, badRequest });

// ══════════════════════════════════════════════════════════════════
//  AI SETTINGS — Part 3
// ══════════════════════════════════════════════════════════════════

require('./routes/ai')(router, { requireDB, requireAuth, requireUUID, wrap, badRequest, aiVerifyLimiter, draftHash, saveVersion });

// ══════════════════════════════════════════════════════════════════
//  USER SETTINGS
// ══════════════════════════════════════════════════════════════════

router.get('/settings', requireDB, requireAuth, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id,username,email,full_name,role,must_change_password,email_verified,trusted,is_admin FROM users WHERE id=$1`,
    [req.uid]
  );
  rows[0] ? res.json(rows[0]) : badRequest(res, 'User not found', 404);
}));

router.put('/settings/username', requireDB, requireAuth, wrap(async (req, res) => {
  const username = req.body?.username;
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) return badRequest(res, 'Username must contain 3–30 letters, numbers, dots, underscores or hyphens');
  await q('UPDATE users SET username=$1 WHERE id=$2', [username.toLowerCase(), req.uid]);
  res.json({ ok: true, username: username.toLowerCase() });
}));

router.put('/settings/profile', requireDB, requireAuth, wrap(async (req, res) => {
  const { full_name = '', email = '' } = req.body || {};
  if (!isEmail(email)) return badRequest(res, 'Enter a valid email address');
  const nextEmail = email.toLowerCase().trim();
  // Optional details (bio, phone, company, location, website); keys a client
  // does not send are left unchanged.
  const details = profile.profileFields(req.body || {});
  if (!details.ok) return badRequest(res, details.error);
  const extra = Object.entries(details.fields);
  let user;
  try {
    // A changed address must be re-verified. Admin promotion and publishing
    // both depend on email_verified, so it can never carry over to a new address.
    const { rows } = await q(
      `UPDATE users SET full_name=$1,email=$2,
              email_verified=CASE WHEN email=$2 THEN email_verified ELSE FALSE END
              ${extra.map(([k], i) => `,${k}=$${i + 4}`).join('')}
       WHERE id=$3 RETURNING ${PUBLIC_USER_COLS}`,
      [profile.clean(full_name, profile.LIMITS.full_name), nextEmail, req.uid, ...extra.map(([, v]) => v)]
    );
    user = rows[0];
  } catch (err) {
    if (err.code === '23505') return badRequest(res, 'That email is already in use', 409);
    throw err;
  }
  if (!user) return badRequest(res, 'User not found', 404);
  if (!user.email_verified) sendVerificationEmail(user.id, user.email).catch(err => console.error('[mail] verification:', err.message));
  res.json(user);
}));

// ── Profile picture: stored in Postgres, at most 300 KB, PNG/JPEG/WebP only ──
const avatarLimiter = makeLimit(60 * 60 * 1000, 30, 'Too many picture changes. Try again later.', req => 'u:' + (req.uid || clientIp(req)));

router.put('/settings/avatar', requireDB, requireAuth, avatarLimiter,
  express.raw({ type: () => true, limit: profile.AVATAR_MAX_BYTES }),
  wrap(async (req, res) => {
    const mime = profile.sniffImage(req.body);
    if (!mime) return badRequest(res, 'Upload a PNG, JPEG or WebP picture', 415);
    const { rows } = await transaction(async (query) => {
      await query(`INSERT INTO user_avatars (user_id,mime,data) VALUES ($1,$2,$3)
                   ON CONFLICT (user_id) DO UPDATE SET mime=EXCLUDED.mime,data=EXCLUDED.data,updated_at=NOW()`,
                  [req.uid, mime, req.body]);
      return query('UPDATE users SET avatar_version=avatar_version+1 WHERE id=$1 RETURNING avatar_version', [req.uid]);
    });
    res.json({ ok: true, avatar_version: rows[0].avatar_version });
  }));

router.delete('/settings/avatar', requireDB, requireAuth, avatarLimiter, wrap(async (req, res) => {
  await transaction(async (query) => {
    await query('DELETE FROM user_avatars WHERE user_id=$1', [req.uid]);
    await query('UPDATE users SET avatar_version=0 WHERE id=$1', [req.uid]);
  });
  res.json({ ok: true, avatar_version: 0 });
}));

// Public so <img> works everywhere a user appears. Served inertly: sniffed
// type, nosniff, no scripts, cached for a year when the URL is versioned.
router.get('/avatars/:id', requireDB, requireUUID, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT a.mime,a.data,a.updated_at FROM user_avatars a JOIN users u ON u.id=a.user_id
     WHERE a.user_id=$1 AND u.banned=FALSE`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'No picture' });
  res.set({
    'Content-Type': rows[0].mime,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': 'inline',
    'Cross-Origin-Resource-Policy': 'same-site',
    'Cache-Control': req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
    'Last-Modified': new Date(rows[0].updated_at).toUTCString(),
  });
  res.send(rows[0].data);
}));

router.put('/settings/password', requireDB, requireAuth, authLimiter, wrap(async (req, res) => {
  const { current_password = '', new_password = '' } = req.body || {};
  if (!isPassword(new_password)) return badRequest(res, 'New password must be 8–200 characters');

  const { rows } = await q('SELECT password_hash,must_change_password FROM users WHERE id=$1', [req.uid]);
  if (!rows[0]) return badRequest(res, 'User not found', 404);

  if (!rows[0].must_change_password) {
    const ok = await bcrypt.compare(String(current_password), rows[0].password_hash);
    if (!ok) return badRequest(res, 'Current password is incorrect', 401);
  }

  const hash = await bcrypt.hash(new_password, 10);
  // Bump the session version: other devices are signed out, this one stays signed in.
  const { rows: updated } = await q(
    'UPDATE users SET password_hash=$1,must_change_password=FALSE,session_version=session_version+1 WHERE id=$2 RETURNING session_version',
    [hash, req.uid]);
  setSessionCookie(res, req.uid, updated[0].session_version);
  res.json({ ok: true });
}));

// ══════════════════════════════════════════════════════════════════
//  ADMIN
// ══════════════════════════════════════════════════════════════════

router.get('/admin/users', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id,username,email,full_name,role,active,trusted,banned,
            email_verified,is_admin,created_at,plan_id,subscription_expires,max_published,max_artifacts,max_storage_mb,max_file_mb,max_images,max_diagrams,watermark_exempt
     FROM   users ORDER BY created_at ASC`
  );
  res.json({ users: rows });
}));

router.post('/admin/users', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const { username = '', email = '', full_name = '', role = 'user' } = req.body || {};
  if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) return badRequest(res, 'Username: 3–30 characters, letters/numbers/. _ -');
  if (!isEmail(email))                            return badRequest(res, 'Enter a valid email address');
  if (!['user','admin'].includes(role))           return badRequest(res, 'Role must be "user" or "admin"');

  const tempPassword = crypto.randomBytes(8).toString('hex');
  const hash = await bcrypt.hash(tempPassword, 10);
  let newUser;
  try {
    const { rows } = await q(
      `INSERT INTO users (username,email,password_hash,full_name,role,active,must_change_password,email_verified,is_admin,trusted)
       VALUES ($1,$2,$3,$4,$5,TRUE,TRUE,TRUE,$6,$7) RETURNING id,username,email,full_name,role,active,email_verified`,
      [username.toLowerCase(), email.toLowerCase(), hash, String(full_name).slice(0, 80), role, role==='admin', role==='admin']
    );
    newUser = rows[0];
  } catch (err) {
    if (err.code === '23505') return badRequest(res, 'Username or email already exists', 409);
    throw err;
  }
  mail.send(email, 'Your Biswa Artifacts Account',
    `<div style="font-family:system-ui;max-width:480px;margin:auto;padding:32px;background:#0a0c14;color:#eef0f8;border-radius:16px">
      <h2>✦ Biswa Artifacts</h2><p style="color:#97a0b8">Your account has been created.</p>
      <p>Username: <strong>${esc(newUser.username)}</strong><br>Temp Password: <code>${esc(tempPassword)}</code></p>
      <a href="${esc(C.SITE_URL)}/login" style="display:inline-block;background:linear-gradient(135deg,#6d5df6,#e84fb0);color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:600">Sign in →</a>
    </div>`
  ).catch(err => console.error('[mail] welcome:', err.message));
  res.json(newUser);
}));

router.patch('/admin/users/:id/active', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  if (req.params.id === req.uid) return badRequest(res, 'You cannot deactivate your own account');
  const { active } = req.body || {};
  const { rows } = await q('UPDATE users SET active=$1 WHERE id=$2 RETURNING id,username,active', [!!active, req.params.id]);
  rows[0] ? res.json(rows[0]) : badRequest(res, 'User not found', 404);
}));

router.patch('/admin/users/:id/ban', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  if (req.params.id === req.uid) return badRequest(res, 'You cannot ban yourself');
  const { banned = true } = req.body || {};
  const { rowCount } = await q('UPDATE users SET banned=$1 WHERE id=$2', [!!banned, req.params.id]);
  if (!rowCount) return badRequest(res, 'User not found', 404);
  if (banned) await q(`UPDATE artifacts SET status='suspended' WHERE user_id=$1 AND status='published'`, [req.params.id]);
  res.json({ ok: true });
}));

router.delete('/admin/users/:id', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  if (req.params.id === req.uid) return badRequest(res, 'You cannot delete your own account');
  // Queue remote objects for durable deletion before the rows cascade away.
  const found = await transaction(async query => {
    const { rows } = await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!rows[0]) return false;
    await query(`INSERT INTO storage_cleanup (provider,object_key)
      SELECT 'r2',key FROM files WHERE user_id=$1
      UNION ALL SELECT 'cloudinary',public_id FROM images WHERE user_id=$1
      UNION ALL SELECT 'cloudinary',public_id FROM upload_reservations WHERE user_id=$1
      ON CONFLICT DO NOTHING`, [req.params.id]);
    await query('DELETE FROM users WHERE id=$1', [req.params.id]);
    return true;
  });
  if (!found) return badRequest(res, 'User not found', 404);
  res.json({ ok: true });
}));

router.patch('/admin/users/:id/limits', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  const { max_published, max_artifacts, max_storage_mb, max_file_mb, max_images, max_diagrams, watermark_exempt } = req.body || {};
  // Blank/null clears an override (plan default applies); 0 is a real limit.
  const toInt = (v) => (v === null || v === '' || v === undefined) ? null : Math.min(1_000_000, Math.max(0, parseInt(v, 10) || 0));
  const wmExempt = watermark_exempt === true;
  const { rows } = await q(
    `UPDATE users SET max_published=$1,max_artifacts=$2,max_storage_mb=$3,max_file_mb=$4,max_images=$5,max_diagrams=$6,watermark_exempt=$7 WHERE id=$8
     RETURNING id,max_published,max_artifacts,max_storage_mb,max_file_mb,max_images,max_diagrams,watermark_exempt`,
    [toInt(max_published), toInt(max_artifacts), toInt(max_storage_mb), toInt(max_file_mb), toInt(max_images), toInt(max_diagrams), wmExempt, req.params.id]
  );
  if (!rows[0]) return badRequest(res, 'User not found', 404);
  res.json({ ok: true, ...rows[0] });
}));

router.patch('/admin/users/:id/role', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  if (req.params.id === req.uid) return badRequest(res, 'You cannot change your own role');
  const { role } = req.body || {};
  if (!['user','admin'].includes(role)) return badRequest(res, 'Role must be "user" or "admin"');
  const isAdmin = role === 'admin';
  const { rows } = await q(`UPDATE users SET role=$1,is_admin=$2 WHERE id=$3 RETURNING id,role,is_admin`, [role, isAdmin, req.params.id]);
  if (!rows[0]) return badRequest(res, 'User not found', 404);
  res.json({ ok: true, ...rows[0] });
}));

router.patch('/admin/users/:id/trust', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  const { trusted = true } = req.body || {};
  const { rows } = await q(`UPDATE users SET trusted=$1 WHERE id=$2 RETURNING id,trusted`, [!!trusted, req.params.id]);
  if (!rows[0]) return badRequest(res, 'User not found', 404);
  res.json({ ok: true, trusted: rows[0].trusted });
}));

router.get('/admin/artifacts', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const { rows } = await q(`
    SELECT a.id,a.name,a.type,a.subdomain,a.status,a.review_status,a.updated_at,a.published_at,u.username,u.email
    FROM artifacts a JOIN users u ON u.id=a.user_id ORDER BY a.updated_at DESC LIMIT 200
  `);
  res.json({ artifacts: rows });
}));

/**
 * Make an artifact live on behalf of an admin (approve or restore). Uses the
 * owner's row lock and publish quota, exactly like a user publish. An artifact
 * that already holds a publish slot (pending review or suspended-while-live)
 * does not need a new one.
 */
async function adminMakeLive(artifactId, { approve }) {
  return transaction(async query => {
    const { rows: found } = await query('SELECT user_id FROM artifacts WHERE id=$1', [artifactId]);
    if (!found[0]) throw Object.assign(new Error('Artifact not found'), { status: 404 });
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [found[0].user_id]);
    const { rows } = await query(
      'SELECT user_id,status,review_status,subdomain,live_pages FROM artifacts WHERE id=$1 FOR UPDATE', [artifactId]);
    const art = rows[0];
    if (!art || art.user_id !== found[0].user_id) throw Object.assign(new Error('Artifact changed; retry'), { status: 409 });
    if (!art.subdomain) throw Object.assign(new Error('Artifact has no subdomain; the owner must publish it first'), { status: 409 });
    if (approve && art.review_status !== 'pending') throw Object.assign(new Error('Artifact is not awaiting review'), { status: 409 });
    if (!approve && art.status !== 'suspended') throw Object.assign(new Error('Only suspended artifacts can be restored'), { status: 409 });
    if (!approve && !art.live_pages) throw Object.assign(new Error('Artifact has no published content to restore'), { status: 409 });
    if (!approve) {
      const { limits } = await getEntitlements(art.user_id, query);
      if (await countPublished(query, art.user_id) >= limits.published) {
        throw Object.assign(new Error(`Owner is at their published limit (${limits.published}). Raise their limit first.`), { status: 409 });
      }
    }
    await query(
      `UPDATE artifacts SET status='published',review_status='approved',
              published_at=COALESCE(published_at,now()),
              live_pages=COALESCE(live_pages,pages),live_css=COALESCE(live_css,css),
              live_js=COALESCE(live_js,js),live_hash=COALESCE(live_hash,draft_hash)
       WHERE id=$1`, [artifactId]);
    if (approve) await query('UPDATE users SET trusted=TRUE WHERE id=$1', [art.user_id]);
  });
}

router.post('/admin/artifacts/:id/approve', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  await adminMakeLive(req.params.id, { approve: true });
  res.json({ ok: true });
}));

router.post('/admin/artifacts/:id/suspend', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  const { rowCount } = await q(`UPDATE artifacts SET status='suspended',review_status='approved' WHERE id=$1`, [req.params.id]);
  if (!rowCount) return badRequest(res, 'Artifact not found', 404);
  res.json({ ok: true });
}));

router.post('/admin/artifacts/:id/restore', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  await adminMakeLive(req.params.id, { approve: false });
  res.json({ ok: true });
}));

router.delete('/admin/artifacts/:id', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  await q('DELETE FROM artifacts WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

router.get('/admin/reports', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const { rows } = await q(`
    SELECT r.id,r.reason,r.message,r.created_at,r.status,
           a.id AS artifact_id,a.name AS artifact_name,a.subdomain
    FROM reports r JOIN artifacts a ON a.id=r.artifact_id
    ORDER BY r.created_at DESC LIMIT 500
  `);
  res.json({ reports: rows });
}));

router.patch('/admin/reports/:id/close', requireDB, requireAuth, requireUUID, requireAdmin, wrap(async (req, res) => {
  await q(`UPDATE reports SET status='closed' WHERE id=$1`, [req.params.id]);
  res.json({ ok: true });
}));

router.get('/admin/pending', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const { rows } = await q(`
    SELECT a.id,a.name,a.type,a.subdomain,a.updated_at,u.username,u.email
    FROM artifacts a JOIN users u ON u.id=a.user_id
    WHERE a.review_status='pending' ORDER BY a.updated_at ASC
  `);
  res.json({ artifacts: rows });
}));

// ══════════════════════════════════════════════════════════════════
//  REPORT (public — artifact subdomains POST here)
// ══════════════════════════════════════════════════════════════════

router.post('/report', requireDB, reportLimiter, wrap(async (req, res) => {
  const { reason = '', message = '', 'cf-turnstile-response': turnstileToken = '' } = req.body || {};
  if (!UUID_RE.test(String(req.body?.artifactId || ''))) return badRequest(res, 'Bad request');
  if (!VALID_REASONS.includes(reason)) return badRequest(res, 'Invalid reason');
  const result = await submitReport({
    artifactId: req.body.artifactId, reason, message, turnstileToken,
    ip: req.headers['cf-connecting-ip'] || req.ip || '',
  });
  if (!result.ok) return badRequest(res, result.error, result.status);
  res.json({ ok: true });
}));

require('./routes/notes')(router, { q, transaction, requireDB, requireAuth, requireUUID, requireVerified, wrap });
require('./routes/notebook-sharing')(router, { q, transaction, requireDB, requireAuth, requireUUID, wrap });
require('./routes/lifecycle')(router, { q, transaction, requireDB, requireAuth, requireAdmin, requireUUID, wrap });
require('./routes/contact')(router, { q, requireDB, requireAuth, requireAdmin, requireUUID, wrap, sessionUser });
require('./routes/visitors')(router, { q, requireDB, requireAuth, requireAdmin, requireUUID, wrap });
require('./routes/proxy')(router, { q, requireDB, requireAuth, requireUUID, wrap });
require('./routes/tokens')(router, { q, transaction, requireDB, requireAuth, requireUUID, wrap });
require('./routes/help')(router, { q, requireDB, requireAuth, wrap });
require('./routes/oauth').registerApi(router, { requireDB, requireAuth, requireVerified, wrap });

require('./routes/library')(router, { q, transaction, requireDB, requireAuth, requireAdmin, requireUUID, wrap, encryptKey, decryptKey, UUID_RE, getEntitlements });

require('./routes/secrets')(router, { q, transaction, requireDB, requireAuth, requireAdmin, requireUUID, wrap, encryptKey, decryptKey, UUID_RE, getEntitlements });

require('./routes/collaboration')(router, { q, transaction, requireDB, requireAuth, requireAdmin, requireUUID, wrap, encryptKey, decryptKey, UUID_RE, getEntitlements });

// ── Admin watermark settings ───────────────────────────────────────────────
router.get('/admin/watermark', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const { rows } = await q(`SELECT id, text, enabled, force_all, updated_at FROM watermark_settings WHERE id=1`);
  res.json({ watermark: rows[0] || { id: 1, text: 'biswa.io', enabled: true, force_all: false } });
}));

router.patch('/admin/watermark', requireDB, requireAuth, requireAdmin, wrap(async (req, res) => {
  const text = String(req.body?.text || 'biswa.io').slice(0, 100);
  const enabled = req.body?.enabled !== false;
  const force_all = !!req.body?.force_all;
  const { rows } = await q(
    `UPDATE watermark_settings SET text=$1,enabled=$2,force_all=$3,updated_at=now() WHERE id=1
     RETURNING id, text, enabled, force_all`,
    [text, enabled, force_all]
  );
  res.json({ ok: true, ...rows[0] });
}));

// ── 404 + error handler ─────────────────────────────────────────────────────

router.use((_req, res) => badRequest(res, 'API endpoint not found', 404));

// eslint-disable-next-line no-unused-vars
router.use((err, _req, res, _next) => {
  if (err.code === '23505') return badRequest(res, 'That name is already in use', 409);
  if (err.code === 'LIMIT_FILE_SIZE') return badRequest(res, `Image too large (max ${C.MAX_IMAGE_BYTES / (1024 * 1024)} MB)`);
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message, ...errorExtras(err) });
  console.error('[api] unhandled error:', err);
  badRequest(res, 'An unexpected error occurred', 500);
});

module.exports = router;
