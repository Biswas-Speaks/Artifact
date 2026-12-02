'use strict';
const crypto = require('crypto');
const { limitError } = require('../services/limits');
const { q, transaction } = require('../db');
const C = require('../config');
const { encryptKey, decryptKey, keyLast4 } = require('../ai/encrypt');
const { verifyKey, generate } = require('../ai/providers');
const { getEntitlements } = require('../entitlements');
const SYSTEM_PROMPT = require('../ai/systemPrompt');

// ── Per-user AI limits ──────────────────────────────────────────────────────
// Burst limit: AI_RATE_LIMIT requests per AI_RATE_WINDOW_MIN minutes, in
// memory (protects the provider from rapid repeats). Daily limit: the plan's
// aiPerDay rule, counted in the ai_usage table so it survives restarts.
const burstMap = new Map(); // uid → { count, windowStart }

function checkBurst(uid) {
  const now = Date.now();
  const windowMs = C.AI_RATE_WINDOW_MIN * 60 * 1000;
  const entry = burstMap.get(uid);
  if (!entry || now - entry.windowStart > windowMs) {
    burstMap.set(uid, { count: 1, windowStart: now });
    return { ok: true };
  }
  if (entry.count >= C.AI_RATE_LIMIT) {
    return { ok: false, error: `AI rate limit reached (${C.AI_RATE_LIMIT} requests per ${C.AI_RATE_WINDOW_MIN} minutes). Try again shortly.` };
  }
  entry.count++;
  return { ok: true };
}

/** Record one generation if the user is under their plan's daily AI rule. */
async function reserveDailyGeneration(uid) {
  return transaction(async query => {
    await query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [uid]);
    const { limits } = await getEntitlements(uid, query);
    const { rows } = await query(
      `SELECT COUNT(*)::int AS n FROM ai_usage WHERE user_id=$1 AND created_at > now() - INTERVAL '24 hours'`, [uid]);
    if (rows[0].n >= limits.aiPerDay) {
      return { ok: false, used: rows[0].n, max: limits.aiPerDay, error: `Daily AI limit reached (${limits.aiPerDay} generations per 24 hours on your plan). Upgrade or add an AI Pack for more.` };
    }
    await query('INSERT INTO ai_usage (user_id) VALUES ($1)', [uid]);
    await query(`DELETE FROM ai_usage WHERE user_id=$1 AND created_at < now() - INTERVAL '2 days'`, [uid]);
    return { ok: true, maxBytes: limits.artifactKB * 1024 };
  });
}

// ── Per-user AI concurrency lock ────────────────────────────────────────────
const aiInFlight = new Set(); // uid strings


/** AI credentials stay owner-only; generation commits atomically after provider I/O. */
module.exports = function register(router, { requireDB, requireAuth, requireUUID, wrap, badRequest, aiVerifyLimiter, draftHash, saveVersion }) {
/** GET /api/ai/settings — returns safe fields only (never the key). */
router.get('/ai/settings', requireDB, requireAuth, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT provider, model, key_last4, status, verified_at
     FROM   user_ai_settings WHERE user_id=$1`,
    [req.uid]
  );
  if (!rows[0]) return res.json({ connected: false });
  res.json({
    connected:  true,
    provider:   rows[0].provider,
    model:      rows[0].model,
    status:     rows[0].status,
    last4:      rows[0].key_last4,
    verifiedAt: rows[0].verified_at,
  });
}));

/**
 * POST /api/ai/verify — verify key with provider; return model list.
 * Does NOT store anything.
 */
router.post('/ai/verify', requireDB, requireAuth, aiVerifyLimiter, wrap(async (req, res) => {
  const { provider, apiKey } = req.body || {};
  if (!provider || !apiKey) return badRequest(res, 'provider and apiKey are required');
  if (!['gemini', 'openai', 'groq', 'openrouter'].includes(provider)) return badRequest(res, 'provider must be "gemini", "openai", "groq" or "openrouter"');

  const key = String(apiKey).trim();
  if (key.length < 10) return badRequest(res, 'API key looks too short');

  const result = await verifyKey(provider, key);
  if (!result.ok) return badRequest(res, result.error, 422);

  // Return model list and default — key is NOT stored here
  res.json({ ok: true, models: result.models, default: result.default });
}));

/**
 * PUT /api/ai/settings — re-verify, check model, encrypt and save.
 */
router.put('/ai/settings', requireDB, requireAuth, aiVerifyLimiter, wrap(async (req, res) => {
  const { provider, apiKey, model } = req.body || {};
  if (!provider || !apiKey || !model) return badRequest(res, 'provider, apiKey and model are required');
  if (!['gemini', 'openai', 'groq', 'openrouter'].includes(provider)) return badRequest(res, 'provider must be "gemini", "openai", "groq" or "openrouter"');

  const key = String(apiKey).trim();
  if (key.length < 10) return badRequest(res, 'API key looks too short');

  const result = await verifyKey(provider, key);
  if (!result.ok) return badRequest(res, result.error, 422);

  if (!result.models.includes(model)) {
    return badRequest(res, `Model "${model}" is not available for this key. Choose from: ${result.models.slice(0, 5).join(', ')}`);
  }

  const enc = encryptKey(key);
  const last4 = keyLast4(key);

  await q(`
    INSERT INTO user_ai_settings (user_id,provider,model,key_cipher,key_iv,key_tag,key_last4,key_version,status,verified_at,updated_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'verified',now(),now())
    ON CONFLICT (user_id) DO UPDATE SET
      provider=EXCLUDED.provider, model=EXCLUDED.model,
      key_cipher=EXCLUDED.key_cipher, key_iv=EXCLUDED.key_iv,
      key_tag=EXCLUDED.key_tag, key_last4=EXCLUDED.key_last4,
      key_version=EXCLUDED.key_version, status='verified',
      verified_at=now(), updated_at=now()
  `, [req.uid, provider, model, enc.cipher, enc.iv, enc.tag, last4, enc.version]);

  res.json({ ok: true, provider, model, last4, status: 'verified' });
}));

/**
 * PATCH /api/ai/settings — change model only (no key needed, but model must
 * be validated against the provider's current list using the stored key).
 */
router.patch('/ai/settings', requireDB, requireAuth, wrap(async (req, res) => {
  const { model } = req.body || {};
  if (!model) return badRequest(res, 'model is required');

  const { rows } = await q(
    `SELECT provider,key_cipher,key_iv,key_tag FROM user_ai_settings WHERE user_id=$1`,
    [req.uid]
  );
  if (!rows[0]) return badRequest(res, 'No AI key configured. Use PUT /api/ai/settings first.', 404);

  // Decrypt and re-verify to confirm model is still valid
  let plainKey;
  try {
    plainKey = decryptKey({ cipher: rows[0].key_cipher, iv: rows[0].key_iv, tag: rows[0].key_tag });
  } catch {
    return badRequest(res, 'Could not read stored key. Please re-enter your API key.', 500);
  }

  const result = await verifyKey(rows[0].provider, plainKey);
  if (!result.ok) {
    await q(`UPDATE user_ai_settings SET status='invalid', updated_at=now() WHERE user_id=$1`, [req.uid]);
    return badRequest(res, result.error, 422);
  }
  if (!result.models.includes(model)) {
    return badRequest(res, `Model "${model}" is not available. Choose from: ${result.models.slice(0, 5).join(', ')}`);
  }

  await q(`UPDATE user_ai_settings SET model=$1, updated_at=now() WHERE user_id=$2`, [model, req.uid]);
  res.json({ ok: true, model });
}));

/**
 * POST /api/ai/recheck — decrypt and re-verify the stored key; update status.
 */
router.post('/ai/recheck', requireDB, requireAuth, aiVerifyLimiter, wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT provider,model,key_cipher,key_iv,key_tag FROM user_ai_settings WHERE user_id=$1`,
    [req.uid]
  );
  if (!rows[0]) return badRequest(res, 'No AI key configured.', 404);

  let plainKey;
  try {
    plainKey = decryptKey({ cipher: rows[0].key_cipher, iv: rows[0].key_iv, tag: rows[0].key_tag });
  } catch {
    return badRequest(res, 'Could not decrypt stored key. Please re-enter your API key.', 500);
  }

  const result = await verifyKey(rows[0].provider, plainKey);
  const newStatus = result.ok ? 'verified' : 'invalid';
  await q(`UPDATE user_ai_settings SET status=$1, verified_at=CASE WHEN $1='verified' THEN now() ELSE verified_at END, updated_at=now() WHERE user_id=$2`,
    [newStatus, req.uid]);

  if (!result.ok) return badRequest(res, result.error, 422);
  res.json({ ok: true, status: 'verified', models: result.models });
}));

// ══════════════════════════════════════════════════════════════════
//  SIGN IN WITH OPENROUTER (OAuth PKCE) — no key to copy or paste
// ══════════════════════════════════════════════════════════════════
// 1. start: create a one-time state + PKCE verifier for this user, return the
//    openrouter.ai/auth URL. 2. OpenRouter redirects to /ai/openrouter/callback
//    with ?code&state. 3. finish: same user + unexpired state → exchange the code
//    for the user's own key (billed to their OpenRouter credit), verify it, and
//    store it encrypted like any other provider key.

const OPENROUTER_AUTH = 'https://openrouter.ai/auth';
const OPENROUTER_EXCHANGE = 'https://openrouter.ai/api/v1/auth/keys';
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256hex = (v) => crypto.createHash('sha256').update(v).digest('hex');

router.post('/ai/openrouter/start', requireDB, requireAuth, aiVerifyLimiter, wrap(async (req, res) => {
  if (req.apiToken) return badRequest(res, 'Sign in to the app to connect OpenRouter', 403);
  const state = crypto.randomBytes(24).toString('hex');
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  await q(`DELETE FROM openrouter_oauth WHERE user_id=$1 OR expires_at < now()`, [req.uid]);
  await q(`INSERT INTO openrouter_oauth (state_hash,user_id,verifier,expires_at) VALUES ($1,$2,$3,now()+INTERVAL '10 minutes')`,
    [sha256hex(state), req.uid, verifier]);
  const url = new URL(OPENROUTER_AUTH);
  url.searchParams.set('callback_url', `${C.SITE_URL}/ai/openrouter/callback`);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  url.searchParams.set('key_label', 'Biswa Artifacts');
  res.set('Cache-Control', 'no-store').json({ url: url.toString() });
}));

router.post('/ai/openrouter/finish', requireDB, requireAuth, aiVerifyLimiter, wrap(async (req, res) => {
  if (req.apiToken) return badRequest(res, 'Sign in to the app to connect OpenRouter', 403);
  const { code, state } = req.body || {};
  if (typeof code !== 'string' || !code || code.length > 2000 || typeof state !== 'string' || !/^[a-f0-9]{48}$/.test(state)) {
    return badRequest(res, 'The sign-in link is incomplete. Start again from AI Settings.');
  }
  // Single use, same user, not expired.
  const { rows } = await q(`DELETE FROM openrouter_oauth WHERE state_hash=$1 AND user_id=$2 AND expires_at>now() RETURNING verifier`,
    [sha256hex(state), req.uid]);
  if (!rows[0]) return badRequest(res, 'This sign-in expired or was started in another account. Start again from AI Settings.', 409);

  let key;
  try {
    const r = await fetch(OPENROUTER_EXCHANGE, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ code, code_verifier: rows[0].verifier, code_challenge_method: 'S256' }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || typeof d.key !== 'string') {
      return badRequest(res, r.status === 403 ? 'OpenRouter did not accept the sign-in (it may have expired). Try again.' : `OpenRouter sign-in failed (HTTP ${r.status}).`, 502);
    }
    key = d.key;
  } catch {
    return badRequest(res, 'Could not reach OpenRouter. Try again shortly.', 502);
  }

  const result = await verifyKey('openrouter', key);
  if (!result.ok) return badRequest(res, result.error, 422);
  const model = result.default;
  const enc = encryptKey(key);
  await q(`
    INSERT INTO user_ai_settings (user_id,provider,model,key_cipher,key_iv,key_tag,key_last4,key_version,status,verified_at,updated_at)
    VALUES ($1,'openrouter',$2,$3,$4,$5,$6,$7,'verified',now(),now())
    ON CONFLICT (user_id) DO UPDATE SET provider='openrouter', model=EXCLUDED.model,
      key_cipher=EXCLUDED.key_cipher, key_iv=EXCLUDED.key_iv, key_tag=EXCLUDED.key_tag, key_last4=EXCLUDED.key_last4,
      key_version=EXCLUDED.key_version, status='verified', verified_at=now(), updated_at=now()
  `, [req.uid, model, enc.cipher, enc.iv, enc.tag, keyLast4(key), enc.version]);
  res.set('Cache-Control', 'no-store').json({ ok: true, provider: 'openrouter', model, models: result.models.slice(0, 100) });
}));

/**
 * DELETE /api/ai/settings — remove stored key and settings.
 */
router.delete('/ai/settings', requireDB, requireAuth, wrap(async (req, res) => {
  await q('DELETE FROM user_ai_settings WHERE user_id=$1', [req.uid]);
  res.json({ ok: true });
}));

// ══════════════════════════════════════════════════════════════════
//  AI GENERATION — Part 3
// ══════════════════════════════════════════════════════════════════

const PAGE_NAME_RE  = /^[a-z0-9-]{1,40}\.html$/;
const UNSAFE_RE     = /\/api\/|document\.cookie|localStorage\.getItem|window\.parent\b|parent\.postMessage/;
const MAX_CONTEXT_BYTES = 60_000;

/**
 * Build the context string: artifact files + recent chat history.
 * Caps total at ~60 KB.
 */
function buildContext(artifact, messages) {
  const parts = [];

  // Current files
  const pages = Array.isArray(artifact.pages) ? artifact.pages : [];
  for (const p of pages) {
    const content = `=== FILE: ${p.n} ===\n${p.h}`;
    parts.push(content);
  }
  parts.push(`=== FILE: style.css ===\n${artifact.css || ''}`);
  parts.push(`=== FILE: script.js ===\n${artifact.js || ''}`);

  let ctx = parts.join('\n\n');
  if (ctx.length > MAX_CONTEXT_BYTES) {
    ctx = ctx.slice(0, MAX_CONTEXT_BYTES) + '\n\n[... context truncated to 60 KB — remaining files omitted]';
  }

  // Recent chat (last 6 messages)
  const recentMsgs = (messages || []).slice(-6);
  if (recentMsgs.length > 0) {
    const chatStr = recentMsgs.map(m => `${m.role === 'user' ? 'USER' : 'ASSISTANT'}: ${m.content}`).join('\n');
    ctx += `\n\n=== RECENT CHAT ===\n${chatStr}`;
  }

  return ctx;
}

/**
 * Validate and apply the structured JSON output from the AI.
 * Returns { ok, error, updatedArtifact } — never mutates the DB.
 */
function applyAiOutput(parsed, artifact, maxBytes = C.MAX_ARTIFACT_BYTES) {
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'Response is not a JSON object.' };
  if (typeof parsed.note !== 'string') return { ok: false, error: 'Response missing "note" field.' };
  if (!Array.isArray(parsed.files))    return { ok: false, error: 'Response missing "files" array.' };

  const note = String(parsed.note).slice(0, 200);
  if (parsed.files.length > 12) return { ok: false, error: 'Response specifies too many files (max 12).' };

  // Deep-clone current artifact state
  let pages = JSON.parse(JSON.stringify(artifact.pages));
  let css   = artifact.css || '';
  let js    = artifact.js  || '';

  const changedFiles = [];

  for (const fileOp of parsed.files) {
    const path   = String(fileOp.path   || '').trim();
    const action = String(fileOp.action || '').trim();

    // Validate path
    if (path !== 'style.css' && path !== 'script.js' && !PAGE_NAME_RE.test(path)) {
      return { ok: false, error: `Invalid file path: "${path}". Only .html page names, style.css, and script.js are allowed.` };
    }

    // Cannot delete index.html
    if (action === 'delete' && path === 'index.html') {
      return { ok: false, error: 'index.html cannot be deleted.' };
    }

    // Validate action
    if (!['create', 'replace', 'edit', 'delete'].includes(action)) {
      return { ok: false, error: `Unknown action "${action}" for file "${path}".` };
    }

    // Get current content
    let currentContent = '';
    if (path === 'style.css')  currentContent = css;
    else if (path === 'script.js') currentContent = js;
    else {
      const existing = pages.find(p => p.n === path);
      currentContent = existing ? existing.h : '';
    }

    // Apply action
    if (action === 'delete') {
      pages = pages.filter(p => p.n !== path);
      changedFiles.push(path);
      continue;
    }

    if (action === 'create' || action === 'replace') {
      let content = String(fileOp.content || '');

      // HTML pages: strip full-document wrapper if AI returned one despite instructions.
      // Extract the <body> inner content; if no <body> tag, strip just <!doctype>/<html>/<head>.
      if (PAGE_NAME_RE.test(path) && /<(!doctype|html|head|body)[^>]*>/i.test(content)) {
        const bodyMatch = content.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
        if (bodyMatch) {
          content = bodyMatch[1].trim();
        } else {
          // No <body> tag — strip doctype/html/head open+close tags and trim
          content = content
            .replace(/<!doctype[^>]*>/gi, '')
            .replace(/<\/?html[^>]*>/gi, '')
            .replace(/<\/?head[^>]*>/gi, '')
            .replace(/<\/?body[^>]*>/gi, '')
            .trim();
        }
      }

      // Security check
      if (UNSAFE_RE.test(content)) {
        return { ok: false, error: `File "${path}" contains references to platform APIs or cookies. Generation rejected.` };
      }

      if (path === 'style.css')       css = content;
      else if (path === 'script.js')  js  = content;
      else {
        const idx = pages.findIndex(p => p.n === path);
        if (idx >= 0) pages[idx] = { n: path, h: content };
        else          pages.push({ n: path, h: content });
      }
      changedFiles.push(path);
      continue;
    }

    if (action === 'edit') {
      if (!Array.isArray(fileOp.edits) || fileOp.edits.length === 0) {
        return { ok: false, error: `File "${path}": action "edit" requires a non-empty "edits" array.` };
      }
      let working = currentContent;
      for (const edit of fileOp.edits) {
        const find    = String(edit.find    || '');
        const replace = String(edit.replace || '');
        if (!find) return { ok: false, error: `File "${path}": edit has empty "find" string.` };

        // find must appear EXACTLY ONCE
        const firstIdx = working.indexOf(find);
        if (firstIdx === -1) {
          return { ok: false, error: `File "${path}": edit "find" string not found. The AI's edit does not match the current file content.` };
        }
        const secondIdx = working.indexOf(find, firstIdx + 1);
        if (secondIdx !== -1) {
          return { ok: false, error: `File "${path}": edit "find" string appears more than once. Edit is ambiguous.` };
        }
        working = working.slice(0, firstIdx) + replace + working.slice(firstIdx + find.length);
      }

      if (UNSAFE_RE.test(working)) {
        return { ok: false, error: `File "${path}" after edits contains references to platform APIs or cookies. Generation rejected.` };
      }

      if (path === 'style.css')       css = working;
      else if (path === 'script.js')  js  = working;
      else {
        const idx = pages.findIndex(p => p.n === path);
        if (idx >= 0)     pages[idx] = { n: path, h: working };
        else if (working) pages.push({ n: path, h: working });
      }
      changedFiles.push(path);
    }
  }

  // Ensure index.html always exists
  if (!pages.find(p => p.n === 'index.html')) {
    return { ok: false, error: 'index.html was removed by the AI output — operation rejected.' };
  }

  // Size check
  const totalBytes = pages.reduce((s, p) => s + Buffer.byteLength(p.h), 0) + Buffer.byteLength(css) + Buffer.byteLength(js);
  if (totalBytes > maxBytes) {
    return { ok: false, error: `Resulting artifact is too large (${Math.round(totalBytes / 1024)} KB, your plan allows ${Math.floor(maxBytes / 1024)} KB).` };
  }

  return { ok: true, note, changedFiles, pages, css, js };
}

/** POST /api/artifacts/:id/ai */
router.post('/artifacts/:id/ai', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  const { prompt = '' } = req.body || {};
  const cleanPrompt = String(prompt).trim();

  // Prompt validation
  if (!cleanPrompt || cleanPrompt.length < 1)    return badRequest(res, 'Prompt is required');
  if (cleanPrompt.length > 4000)                 return badRequest(res, 'Prompt is too long (max 4000 characters)');

  // Ownership check
  const { rows: artRows } = await q(
    `SELECT id,pages,css,js,name FROM artifacts WHERE id=$1 AND user_id=$2`,
    [req.params.id, req.uid]
  );
  if (!artRows[0]) return badRequest(res, 'Artifact not found', 404);
  const artifact = artRows[0];

  // AI config check
  const { rows: aiRows } = await q(
    `SELECT provider,model,key_cipher,key_iv,key_tag,status FROM user_ai_settings WHERE user_id=$1`,
    [req.uid]
  );
  if (!aiRows[0] || aiRows[0].status !== 'verified') {
    return res.status(409).json({ error: 'AI key not connected. Configure it in AI Settings.', code: 'AI_NOT_CONNECTED' });
  }

  // Concurrency lock — one in-flight generation per user
  if (aiInFlight.has(req.uid)) {
    return res.status(409).json({ error: 'A generation is already in progress. Wait for it to finish.', code: 'AI_IN_FLIGHT' });
  }

  // Rate limits: in-memory burst, then the plan's daily rule.
  const burst = checkBurst(req.uid);
  if (!burst.ok) return res.status(429).json({ error: burst.error });
  const daily = await reserveDailyGeneration(req.uid);
  if (!daily.ok) throw limitError('aiPerDay', daily.used, daily.max, daily.error, 429);

  // Decrypt key — map DB column names (key_cipher/key_iv/key_tag) to what decryptKey expects
  let plainKey;
  try {
    plainKey = decryptKey({
      cipher: aiRows[0].key_cipher,
      iv:     aiRows[0].key_iv,
      tag:    aiRows[0].key_tag,
    });
  } catch (err) {
    console.error('[ai] decrypt error for user', req.uid, ':', err.message);
    return badRequest(res, 'Could not read stored API key. Please re-enter it in AI Settings.', 500);
  }

  aiInFlight.add(req.uid);
  try {
  // Load recent chat messages
  const { rows: msgRows } = await q(
    `SELECT role,content FROM ai_messages WHERE artifact_id=$1 ORDER BY created_at ASC`,
    [req.params.id]
  );

  // Build context
  const contextText = buildContext(artifact, msgRows);


  // AbortController for 60s timeout
  const ac = new AbortController();
  const timeoutHandle = setTimeout(() => ac.abort(), 60_000);

  let genResult;
  try {
    genResult = await generate({
      provider:     aiRows[0].provider,
      model:        aiRows[0].model,
      apiKey:       plainKey,
      systemPrompt: SYSTEM_PROMPT,
      contextText,
      userPrompt:   cleanPrompt,
      signal:       ac.signal,
    });
  } finally {
    clearTimeout(timeoutHandle);
  }

  // Handle invalid key during generation
  if (!genResult.ok && genResult.invalidKey) {
    await q(`UPDATE user_ai_settings SET status='invalid', updated_at=now() WHERE user_id=$1`, [req.uid]);
    return res.status(422).json({ error: genResult.error + ' Your key has been marked invalid — please replace it in AI Settings.', code: 'AI_KEY_INVALID' });
  }

  if (!genResult.ok) {
    return badRequest(res, genResult.error, 502);
  }

  // Parse structured JSON
  let parsed;
  try {
    // Strip any accidental markdown code fences
    const raw = genResult.raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    parsed = JSON.parse(raw);
  } catch {
    return badRequest(res, 'AI returned invalid JSON. Please try again.', 502);
  }

  // Validate and apply changes (in memory only)
  const applied = applyAiOutput(parsed, artifact, daily.maxBytes);
  if (!applied.ok) return badRequest(res, applied.error, 422);

  const result = await transaction(async query => {
    const { rows: locked } = await query('SELECT user_id,pages,css,js FROM artifacts WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (locked[0]?.user_id !== req.uid) throw Object.assign(new Error('Ownership changed during generation'), { status: 409 });
    if (draftHash(locked[0].pages, locked[0].css, locked[0].js) !== draftHash(artifact.pages, artifact.css, artifact.js)) {
      throw Object.assign(new Error('Draft changed during generation. Reload and try again.'), { status: 409 });
    }
    const newHash = draftHash(applied.pages, applied.css, applied.js);
  // 1. Save snapshot of current draft (before changes) — source = 'manual' if no prior version
  const preVersionId = await saveVersion(req.params.id, 'manual', null, query);

  // 2. Apply changes to the draft
  await query(
    `UPDATE artifacts SET pages=$1,css=$2,js=$3,draft_hash=$4,updated_at=now() WHERE id=$5`,
    [JSON.stringify(applied.pages), applied.css, applied.js, newHash, req.params.id]
  );

  // 3. Save AI version
  const sizeBytes = applied.pages.reduce((s, p) => s + p.h.length, 0) + applied.css.length + applied.js.length;
  const { rows: aiVer } = await query(
    `INSERT INTO artifact_versions (artifact_id,pages,css,js,source,prompt,size_bytes,created_at,published_at)
     VALUES ($1,$2,$3,$4,'ai',$5,$6,now(),now()) RETURNING id`,
    [req.params.id, JSON.stringify(applied.pages), applied.css, applied.js, cleanPrompt, sizeBytes]
  );
  const versionId = aiVer[0]?.id;

  // Prune versions
  await query(`
    DELETE FROM artifact_versions WHERE artifact_id=$1
      AND id NOT IN (SELECT id FROM artifact_versions WHERE artifact_id=$1 ORDER BY created_at DESC LIMIT 30)
  `, [req.params.id]);

  // 4. Append chat messages
  await query(
    `INSERT INTO ai_messages (artifact_id,role,content,version_id) VALUES ($1,'user',$2,NULL)`,
    [req.params.id, cleanPrompt]
  );
  await query(
    `INSERT INTO ai_messages (artifact_id,role,content,version_id) VALUES ($1,'assistant',$2,$3)`,
    [req.params.id, applied.note, versionId]
  );

  // 5. Return updated artifact (fresh from DB)
  const { rows: fresh } = await query(
    `SELECT id,name,type,subdomain,status,review_status,(pw_hash IS NOT NULL) AS locked,
            updated_at,published_at,pages,css,js,
            CASE WHEN draft_hash IS DISTINCT FROM live_hash THEN true ELSE false END AS has_changes
     FROM artifacts WHERE id=$1`,
    [req.params.id]
  );

  return {
    note:         applied.note,
    changedFiles: applied.changedFiles,
    versionId,
    undoVersionId: preVersionId,
    artifact:     { ...fresh[0], access_role: 'owner', user_id: req.uid },
  };
  });
  res.json(result);
  } finally { aiInFlight.delete(req.uid); }
}));

// ── AI message history ──────────────────────────────────────────────────────

router.get('/artifacts/:id/ai/messages', requireDB, requireAuth, requireUUID, wrap(async (req, res) => {
  const { rows: own } = await q('SELECT id FROM artifacts WHERE id=$1 AND user_id=$2', [req.params.id, req.uid]);
  if (!own[0]) return badRequest(res, 'Artifact not found', 404);

  const { rows } = await q(
    `SELECT id,role,content,version_id,created_at FROM ai_messages WHERE artifact_id=$1 ORDER BY created_at ASC`,
    [req.params.id]
  );
  res.json({ messages: rows });
}));


};
