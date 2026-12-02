/**
 * server/db.js
 * PostgreSQL connection pool (Neon-compatible) and schema initialiser.
 *
 * Exports:
 *   q(text, params?) → Promise<QueryResult>  — execute a parameterised query
 *   init()           → Promise<void>          — create/migrate tables on startup
 */

'use strict';

const { Pool } = require('pg');

// sslmode in DATABASE_URL takes precedence (e.g. sslmode=disable for a local
// database). DB_SSL_REJECT_UNAUTHORIZED=true enables strict certificate checks.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:  { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' },
  max:  Number(process.env.DB_POOL_MAX) || 10,
  idleTimeoutMillis: 20_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => console.error('[db] idle client error:', err.message));

const q = (text, params) => pool.query(text, params);

async function init() {
  // ── Compatibility check ────────────────────────────────────────────────
  const { rows: [tableRow] } = await q(`SELECT to_regclass('public.users') AS t`);

  if (tableRow.t) {
    const { rows: cols } = await q(`
      SELECT column_name FROM information_schema.columns
      WHERE  table_schema='public' AND table_name='users' AND column_name='username'
    `);
    if (cols.length === 0) {
      throw new Error('Unsupported legacy users schema. Back up the database and migrate it explicitly; automatic table deletion is disabled.');
    }
  }

  // ── Users ─────────────────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      username             TEXT        UNIQUE NOT NULL,
      email                TEXT        UNIQUE NOT NULL,
      password_hash        TEXT        NOT NULL,
      full_name            TEXT        NOT NULL DEFAULT '',
      role                 TEXT        NOT NULL DEFAULT 'user',
      active               BOOLEAN     NOT NULL DEFAULT TRUE,
      must_change_password BOOLEAN     NOT NULL DEFAULT FALSE,
      email_verified       BOOLEAN     NOT NULL DEFAULT FALSE,
      trusted              BOOLEAN     NOT NULL DEFAULT FALSE,
      banned               BOOLEAN     NOT NULL DEFAULT FALSE,
      is_admin             BOOLEAN     NOT NULL DEFAULT FALSE,
      created_at           TIMESTAMPTZ DEFAULT now()
    )
  `);
  for (const sql of [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name            TEXT    NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS role                 TEXT    NOT NULL DEFAULT 'user'`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS active               BOOLEAN NOT NULL DEFAULT TRUE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified       BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS trusted              BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS banned               BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin             BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS max_published    INTEGER`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS max_artifacts    INTEGER`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS max_storage_mb   INTEGER`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS max_images       INTEGER`,
    // Diagrams + subscription columns
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS max_diagrams     INTEGER`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS watermark_exempt BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_id          TEXT    NOT NULL DEFAULT 'free'`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_expires TIMESTAMPTZ`,
    // Separate admin override for R2 file storage (max_storage_mb covers images).
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS max_file_mb      INTEGER`,
    // Bumped on password change/reset so older session cookies stop working.
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version  INTEGER NOT NULL DEFAULT 0`,
  ]) await q(sql);

  // ── Email tokens ──────────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS email_tokens (
      token_hash  TEXT        PRIMARY KEY,
      user_id     UUID        REFERENCES users(id) ON DELETE CASCADE,
      expires_at  TIMESTAMPTZ NOT NULL,
      used        BOOLEAN     NOT NULL DEFAULT FALSE
    )
  `);

  // ── Reset tokens ───────────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS reset_tokens (
      token_hash  TEXT        PRIMARY KEY,
      user_id     UUID        REFERENCES users(id) ON DELETE CASCADE,
      expires_at  TIMESTAMPTZ NOT NULL
    )
  `);

  // ── Artifacts ──────────────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS artifacts (
      id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id        UUID        REFERENCES users(id) ON DELETE CASCADE,
      name           TEXT        NOT NULL,
      type           TEXT        NOT NULL,
      pages          JSONB       NOT NULL,
      css            TEXT        NOT NULL DEFAULT '',
      js             TEXT        NOT NULL DEFAULT '',
      subdomain      TEXT        UNIQUE,
      status         TEXT        NOT NULL DEFAULT 'draft',
      pw_hash        TEXT,
      review_status  TEXT        NOT NULL DEFAULT 'approved',
      live_pages     JSONB,
      live_css       TEXT,
      live_js        TEXT,
      draft_hash     TEXT,
      live_hash      TEXT,
      published_at   TIMESTAMPTZ,
      created_at     TIMESTAMPTZ DEFAULT now(),
      updated_at     TIMESTAMPTZ DEFAULT now()
    )
  `);
  for (const sql of [
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS review_status TEXT        NOT NULL DEFAULT 'approved'`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS live_pages    JSONB`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS live_css      TEXT`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS live_js       TEXT`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS draft_hash    TEXT`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS live_hash     TEXT`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS published_at  TIMESTAMPTZ`,
  ]) await q(sql);

  await q(`
    UPDATE artifacts SET live_pages=pages, live_css=css, live_js=js,
           live_hash=draft_hash, published_at=COALESCE(published_at,updated_at)
    WHERE  status='published' AND live_pages IS NULL
  `);

  // ── Artifact versions — extended with AI fields ────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS artifact_versions (
      id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      artifact_id  UUID        REFERENCES artifacts(id) ON DELETE CASCADE,
      pages        JSONB       NOT NULL,
      css          TEXT        NOT NULL DEFAULT '',
      js           TEXT        NOT NULL DEFAULT '',
      source       TEXT        NOT NULL DEFAULT 'manual',
      prompt       TEXT,
      size_bytes   INTEGER     NOT NULL DEFAULT 0,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      published_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  for (const sql of [
    `ALTER TABLE artifact_versions ADD COLUMN IF NOT EXISTS source       TEXT    NOT NULL DEFAULT 'manual'`,
    `ALTER TABLE artifact_versions ADD COLUMN IF NOT EXISTS prompt       TEXT`,
    `ALTER TABLE artifact_versions ADD COLUMN IF NOT EXISTS size_bytes   INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE artifact_versions ADD COLUMN IF NOT EXISTS created_at   TIMESTAMPTZ NOT NULL DEFAULT now()`,
  ]) await q(sql);
  await q(`CREATE INDEX IF NOT EXISTS artifact_versions_artifact_id_idx ON artifact_versions(artifact_id, created_at DESC)`);

  // ── Reports ───────────────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS reports (
      id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      artifact_id      UUID        REFERENCES artifacts(id) ON DELETE CASCADE,
      reason           TEXT        NOT NULL,
      message          TEXT        NOT NULL DEFAULT '',
      reporter_ip_hash TEXT        NOT NULL,
      created_at       TIMESTAMPTZ DEFAULT now(),
      status           TEXT        NOT NULL DEFAULT 'open'
    )
  `);
  await q(`CREATE INDEX IF NOT EXISTS reports_artifact_id_idx ON reports(artifact_id)`);

  // ── Files (Cloudflare R2) — add status column ──────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS files (
      id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     UUID        REFERENCES users(id) ON DELETE CASCADE,
      key         TEXT        NOT NULL,
      name        TEXT        NOT NULL,
      size        BIGINT      DEFAULT 0,
      mime        TEXT,
      confirmed   BOOLEAN     NOT NULL DEFAULT TRUE,
      status      TEXT        NOT NULL DEFAULT 'ready',
      created_at  TIMESTAMPTZ DEFAULT now()
    )
  `);
  await q(`ALTER TABLE files ADD COLUMN IF NOT EXISTS confirmed BOOLEAN NOT NULL DEFAULT TRUE`);
  await q(`ALTER TABLE files ADD COLUMN IF NOT EXISTS status    TEXT    NOT NULL DEFAULT 'ready'`);
  // Backfill existing rows
  await q(`UPDATE files SET status='ready'   WHERE confirmed=TRUE  AND (status IS NULL OR status='')`);
  await q(`UPDATE files SET status='pending' WHERE confirmed=FALSE AND (status IS NULL OR status='')`);

  // ── Images (Cloudinary) — add bytes column ─────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS images (
      id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     UUID        REFERENCES users(id) ON DELETE CASCADE,
      public_id   TEXT        NOT NULL,
      name        TEXT        NOT NULL,
      url         TEXT        NOT NULL,
      bytes       BIGINT      NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ DEFAULT now()
    )
  `);
  await q(`ALTER TABLE images ADD COLUMN IF NOT EXISTS bytes BIGINT NOT NULL DEFAULT 0`);

  // ── User AI settings (BYOK) ────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS user_ai_settings (
      user_id       UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      provider      TEXT        NOT NULL,
      model         TEXT        NOT NULL,
      key_cipher    TEXT        NOT NULL,
      key_iv        TEXT        NOT NULL,
      key_tag       TEXT        NOT NULL,
      key_last4     TEXT        NOT NULL DEFAULT '',
      key_version   INTEGER     NOT NULL DEFAULT 1,
      status        TEXT        NOT NULL DEFAULT 'verified',
      verified_at   TIMESTAMPTZ,
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  // ── AI messages (prompts + assistant notes only — never keys) ──────────
  await q(`
    CREATE TABLE IF NOT EXISTS ai_messages (
      id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      artifact_id  UUID        REFERENCES artifacts(id) ON DELETE CASCADE,
      role         TEXT        NOT NULL,
      content      TEXT        NOT NULL,
      version_id   UUID,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await q(`CREATE INDEX IF NOT EXISTS ai_messages_artifact_id_idx ON ai_messages(artifact_id, created_at ASC)`);

  // ── Diagrams (Biswa Diagrams) ─────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS diagrams (
      id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     UUID        REFERENCES users(id) ON DELETE CASCADE,
      title       TEXT        NOT NULL DEFAULT 'Untitled diagram',
      data        JSONB       NOT NULL DEFAULT '{"nodes":[],"edges":[]}'::jsonb,
      created_at  TIMESTAMPTZ DEFAULT now(),
      updated_at  TIMESTAMPTZ DEFAULT now()
    )
  `);
  await q(`CREATE INDEX IF NOT EXISTS diagrams_user_id_idx ON diagrams(user_id, updated_at DESC)`);
  // Public read-only share links (off by default).
  for (const sql of [
    `ALTER TABLE diagrams ADD COLUMN IF NOT EXISTS share_id TEXT UNIQUE`,
    `ALTER TABLE diagrams ADD COLUMN IF NOT EXISTS share_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE diagrams ADD COLUMN IF NOT EXISTS share_allow_download BOOLEAN NOT NULL DEFAULT TRUE`,
  ]) await q(sql);

  // ── Subscriptions ──────────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id         UUID        REFERENCES users(id) ON DELETE CASCADE,
      plan_id         TEXT        NOT NULL DEFAULT 'free',
      status          TEXT        NOT NULL DEFAULT 'active',  -- active | expired | cancelled
      razorpay_sub_id TEXT,
      current_period_end TIMESTAMPTZ,
      created_at      TIMESTAMPTZ DEFAULT now(),
      updated_at      TIMESTAMPTZ DEFAULT now()
    )
  `);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_id_active_idx ON subscriptions(user_id) WHERE status='active'`);

  // ── Payments (Razorpay) ─────────────────────────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS payments (
      id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id         UUID        REFERENCES users(id) ON DELETE CASCADE,
      subscription_id UUID        REFERENCES subscriptions(id) ON DELETE CASCADE,
      plan_id         TEXT        NOT NULL,
      razorpay_order_id   TEXT,
      razorpay_payment_id TEXT,
      razorpay_signature  TEXT,
      amount          INTEGER     NOT NULL,  -- in paise
      currency        TEXT        NOT NULL DEFAULT 'INR',
      status          TEXT        NOT NULL DEFAULT 'created', -- created | paid | failed
      created_at      TIMESTAMPTZ DEFAULT now()
    )
  `);
  await q(`CREATE INDEX IF NOT EXISTS payments_user_id_idx ON payments(user_id, created_at DESC)`);

  // ── Billing: typed payments, add-on catalog, stacked user add-ons ─────────
  for (const sql of [
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'plan'`,  // plan | addon
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS addon_id TEXT`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS item_name TEXT`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS method TEXT`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS failure_reason TEXT`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_amount INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`,
    `ALTER TABLE payments ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb`,  // add-on snapshot at order time
    `ALTER TABLE payments ALTER COLUMN plan_id DROP NOT NULL`,
  ]) await q(sql);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS payments_order_idx ON payments(razorpay_order_id) WHERE razorpay_order_id IS NOT NULL`);
  await q(`CREATE TABLE IF NOT EXISTS addons (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL CHECK (price >= 0), duration_days INTEGER NOT NULL CHECK (duration_days > 0),
    kind TEXT NOT NULL DEFAULT 'quota', grants JSONB NOT NULL DEFAULT '{}'::jsonb,
    active BOOLEAN NOT NULL DEFAULT TRUE, sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  // Seed defaults once; admin edits are never overwritten.
  const C = require('./config');
  for (const [i, a] of C.DEFAULT_ADDONS.entries()) {
    await q(`INSERT INTO addons (id,name,description,price,duration_days,kind,grants,sort_order)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [a.id, a.name, a.description, a.price, a.days, a.kind, JSON.stringify(a.grants), i]);
  }
  await q(`CREATE TABLE IF NOT EXISTS user_addons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addon_id TEXT NOT NULL, name TEXT NOT NULL, grants JSONB NOT NULL DEFAULT '{}'::jsonb,
    payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active',  -- active | refunded | revoked
    starts_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL,
    granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS user_addons_user_idx ON user_addons(user_id, expires_at DESC)`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS user_addons_payment_idx ON user_addons(payment_id) WHERE payment_id IS NOT NULL`);

  // ── Profile details + picture (picture bytes live in their own table so
  //    user lookups stay small; avatar_version busts browser caches) ──
  for (const sql of [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS bio            TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS phone          TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS company        TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS location       TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS website        TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_version INTEGER NOT NULL DEFAULT 0`,
  ]) await q(sql);
  await q(`CREATE TABLE IF NOT EXISTS user_avatars (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mime TEXT NOT NULL, data BYTEA NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);

  // ── Visitor tracking (written in batches by services/analytics.js) ──
  await q(`CREATE TABLE IF NOT EXISTS site_visits (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    site_kind TEXT NOT NULL, artifact_id UUID, host TEXT NOT NULL, path TEXT NOT NULL,
    ip INET, visitor_hash TEXT NOT NULL,
    country TEXT, region TEXT, city TEXT,
    browser TEXT, os TEXT, device TEXT, is_bot BOOLEAN NOT NULL DEFAULT FALSE, bot_name TEXT,
    ref_host TEXT, ref_url TEXT, utm_source TEXT, status SMALLINT NOT NULL DEFAULT 200)`);
  await q(`CREATE INDEX IF NOT EXISTS site_visits_time_idx ON site_visits(created_at DESC)`);
  await q(`CREATE INDEX IF NOT EXISTS site_visits_artifact_idx ON site_visits(artifact_id, created_at DESC) WHERE artifact_id IS NOT NULL`);
  await q(`CREATE INDEX IF NOT EXISTS site_visits_host_idx ON site_visits(host, created_at DESC)`);

  // ── Contact form messages (IP kept only as a salted hash) ──
  await q(`CREATE TABLE IF NOT EXISTS contact_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL, email TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL,
    ip_hash TEXT, status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','handled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), handled_at TIMESTAMPTZ)`);
  await q(`CREATE INDEX IF NOT EXISTS contact_messages_status_idx ON contact_messages(status, created_at DESC)`);

  // ── Plan expiry lifecycle: keep choices, offline marks, archive, audit, notices ──
  for (const sql of [
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS keep_online BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS lifecycle_unpublished_at TIMESTAMPTZ`,
    `ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS lifecycle_exempt BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS over_artifacts_since TIMESTAMPTZ`,
  ]) await q(sql);
  // Archived artifacts leave the artifacts table entirely (no query can reach
  // them by accident); the full row and its history are kept here until purge.
  await q(`CREATE TABLE IF NOT EXISTS archived_artifacts (
    id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, subdomain TEXT, artifact JSONB NOT NULL,
    versions JSONB NOT NULL DEFAULT '[]'::jsonb, collaborators JSONB NOT NULL DEFAULT '[]'::jsonb,
    comments JSONB NOT NULL DEFAULT '[]'::jsonb, reason TEXT NOT NULL DEFAULT 'plan_expired',
    archived_at TIMESTAMPTZ NOT NULL DEFAULT now(), purge_after TIMESTAMPTZ NOT NULL
  )`);
  await q(`CREATE INDEX IF NOT EXISTS archived_artifacts_user_idx ON archived_artifacts(user_id, archived_at DESC)`);
  await q(`CREATE INDEX IF NOT EXISTS archived_artifacts_purge_idx ON archived_artifacts(purge_after)`);
  await q(`CREATE TABLE IF NOT EXISTS lifecycle_events (
    id BIGSERIAL PRIMARY KEY, user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    artifact_id UUID, artifact_name TEXT, action TEXT NOT NULL, detail JSONB NOT NULL DEFAULT '{}'::jsonb,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS lifecycle_events_time_idx ON lifecycle_events(created_at DESC)`);
  await q(`CREATE INDEX IF NOT EXISTS lifecycle_events_user_idx ON lifecycle_events(user_id, created_at DESC)`);
  // One row per email sent, so hourly runs never send the same notice twice.
  await q(`CREATE TABLE IF NOT EXISTS lifecycle_notices (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, ref TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (user_id, kind, ref)
  )`);

  // ── Watermark settings (admin-configurable) ────────────────────────────
  await q(`
    CREATE TABLE IF NOT EXISTS watermark_settings (
      id          INTEGER     PRIMARY KEY DEFAULT 1,
      text        TEXT        NOT NULL DEFAULT 'biswa.io',
      enabled     BOOLEAN     NOT NULL DEFAULT TRUE,
      force_all   BOOLEAN     NOT NULL DEFAULT FALSE,
      updated_at  TIMESTAMPTZ DEFAULT now()
    )
  `);
  await q(`INSERT INTO watermark_settings (id, text, enabled, force_all)
           VALUES (1, 'biswa.io', TRUE, FALSE)
           ON CONFLICT (id) DO NOTHING`);

  // ── Library posts (blog/knowledge-base articles) ───────────────────────
  try {
    await q(`
      CREATE TABLE IF NOT EXISTS library_posts (
        id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        title        TEXT        NOT NULL,
        slug         TEXT        UNIQUE NOT NULL,
        excerpt      TEXT,
        banner_url   TEXT,
        html_content TEXT        NOT NULL DEFAULT '',
        tags         TEXT[]      DEFAULT '{}',
        published    BOOLEAN     NOT NULL DEFAULT FALSE,
        author_id    UUID        REFERENCES users(id) ON DELETE SET NULL,
        view_count   INTEGER     NOT NULL DEFAULT 0,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await q(`CREATE INDEX IF NOT EXISTS library_posts_published_idx ON library_posts(published, created_at DESC)`);
    await q(`CREATE INDEX IF NOT EXISTS library_posts_slug_idx ON library_posts(slug)`);
    // Knowledge base: category, Markdown/HTML format and optional live demo link.
    for (const sql of [
      `ALTER TABLE library_posts ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'guide'`,
      `ALTER TABLE library_posts ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'html'`,
      `ALTER TABLE library_posts ADD COLUMN IF NOT EXISTS demo_url TEXT`,
    ]) await q(sql);
    console.log('[db] library_posts ready');
  } catch (err) {
    console.error('[db] library_posts migration error:', err.message);
    throw err;
  }

  // ── User secrets (encrypted key/value store per user) ──────────────────
  try {
    await q(`
      CREATE TABLE IF NOT EXISTS user_secrets (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name            TEXT        NOT NULL,
        encrypted_value TEXT        NOT NULL,
        note            TEXT,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, name)
      )
    `);
    await q(`CREATE INDEX IF NOT EXISTS user_secrets_user_idx ON user_secrets(user_id)`);
    console.log('[db] user_secrets ready');
  } catch (err) {
    console.error('[db] user_secrets migration error:', err.message);
    throw err;
  }

  // ── Secret Proxy. No FK to artifacts on purpose: archiving moves the artifact
  //    row out and back, and its proxy settings must survive that. Routes are
  //    removed when the owner deletes the artifact or its archive is purged.
  await q(`CREATE TABLE IF NOT EXISTS secret_proxy_routes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    artifact_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    secret_id UUID REFERENCES user_secrets(id) ON DELETE SET NULL,
    name TEXT NOT NULL, upstream TEXT NOT NULL,
    inject_type TEXT NOT NULL DEFAULT 'header' CHECK (inject_type IN ('header','query')),
    inject_name TEXT NOT NULL DEFAULT 'Authorization',
    inject_template TEXT NOT NULL DEFAULT 'Bearer {{secret}}',
    methods TEXT[] NOT NULL DEFAULT ARRAY['GET'],
    per_minute INTEGER NOT NULL DEFAULT 30, per_day INTEGER NOT NULL DEFAULT 200,
    allowed_origins TEXT[] NOT NULL DEFAULT '{}',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (artifact_id, name))`);
  await q(`CREATE INDEX IF NOT EXISTS secret_proxy_routes_user_idx ON secret_proxy_routes(user_id)`);
  await q(`CREATE TABLE IF NOT EXISTS secret_proxy_usage (
    route_id UUID NOT NULL REFERENCES secret_proxy_routes(id) ON DELETE CASCADE,
    day DATE NOT NULL, calls INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (route_id, day))`);


  // ── Artifact collaborators (shared editing / viewing) ──────────────────
  try {
    await q(`
      CREATE TABLE IF NOT EXISTS artifact_collaborators (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        artifact_id UUID        NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role        TEXT        NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor','owner')),
        invited_by  UUID        REFERENCES users(id) ON DELETE SET NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(artifact_id, user_id)
      )
    `);
    await q(`CREATE INDEX IF NOT EXISTS artifact_collaborators_artifact_idx ON artifact_collaborators(artifact_id)`);
    await q(`CREATE INDEX IF NOT EXISTS artifact_collaborators_user_idx ON artifact_collaborators(user_id)`);
    console.log('[db] artifact_collaborators ready');
  } catch (err) {
    console.error('[db] artifact_collaborators migration error:', err.message);
    throw err;
  }

  // ── Artifact comments (threaded via parent_id) ─────────────────────────
  try {
    await q(`
      CREATE TABLE IF NOT EXISTS artifact_comments (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        artifact_id UUID        NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id   UUID        REFERENCES artifact_comments(id) ON DELETE CASCADE,
        body        TEXT        NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await q(`CREATE INDEX IF NOT EXISTS artifact_comments_artifact_idx ON artifact_comments(artifact_id, created_at)`);
    console.log('[db] artifact_comments ready');
  } catch (err) {
    console.error('[db] artifact_comments migration error:', err.message);
    throw err;
  }

  // Durable reservations and deletion outbox: failed external deletions are retried.
  await q(`CREATE TABLE IF NOT EXISTS upload_reservations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    public_id TEXT NOT NULL, bytes BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS upload_reservations_user_idx ON upload_reservations(user_id)`);
  await q(`CREATE TABLE IF NOT EXISTS storage_cleanup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), provider TEXT NOT NULL, object_key TEXT NOT NULL,
    retry_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(provider,object_key)
  )`);

  await q(`CREATE TABLE IF NOT EXISTS note_workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE TABLE IF NOT EXISTS notebooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id UUID NOT NULL REFERENCES note_workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL, slug TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1,
    published BOOLEAN NOT NULL DEFAULT FALSE, live_body TEXT, live_title TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(workspace_id,slug)
  )`);
  // Neronote sharing (additive): members with view/comment/edit roles and
  // comment threads. The owner is the workspace owner and is never a member row.
  await q(`ALTER TABLE notebooks ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES users(id) ON DELETE SET NULL`);
  await q(`CREATE TABLE IF NOT EXISTS notebook_members (
    notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('viewer','commenter','editor')),
    invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (notebook_id, user_id)
  )`);
  await q(`CREATE INDEX IF NOT EXISTS notebook_members_user_idx ON notebook_members(user_id)`);
  await q(`CREATE TABLE IF NOT EXISTS notebook_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    parent_id UUID REFERENCES notebook_comments(id) ON DELETE CASCADE,
    body TEXT NOT NULL, quote TEXT, resolved BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS notebook_comments_nb_idx ON notebook_comments(notebook_id, created_at)`);
  // Neronote page design (additive): page style per notebook, the style shown
  // on the published page, and people's own templates.
  await q(`ALTER TABLE notebooks ADD COLUMN IF NOT EXISTS page_style JSONB`);
  await q(`ALTER TABLE notebooks ADD COLUMN IF NOT EXISTS live_style JSONB`);
  await q(`CREATE TABLE IF NOT EXISTS notebook_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', page_style JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS notebook_templates_user_idx ON notebook_templates(user_id, created_at)`);
  await q(`CREATE TABLE IF NOT EXISTS api_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, scopes TEXT[] NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL, last_used_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ
  )`);
  await q(`CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens(user_id)`);
  // OAuth-issued tokens: client_id marks them; refresh tokens are stored hashed.
  for (const sql of [
    `ALTER TABLE api_tokens ADD COLUMN IF NOT EXISTS client_id TEXT`,
    `ALTER TABLE api_tokens ADD COLUMN IF NOT EXISTS refresh_hash TEXT UNIQUE`,
    `ALTER TABLE api_tokens ADD COLUMN IF NOT EXISTS refresh_expires_at TIMESTAMPTZ`,
  ]) await q(sql);
  // Dynamically registered OAuth clients (RFC 7591), e.g. Claude/ChatGPT connectors.
  await q(`CREATE TABLE IF NOT EXISTS oauth_clients (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT[] NOT NULL, secret_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_used_at TIMESTAMPTZ
  )`);
  // RFC 8628 device sign-in: short user code approved at /device, polled by the app.
  await q(`CREATE TABLE IF NOT EXISTS oauth_device_codes (
    device_hash TEXT PRIMARY KEY, user_code TEXT NOT NULL UNIQUE, client_id TEXT NOT NULL,
    scopes TEXT[] NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL, last_poll_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  // "Sign in with OpenRouter": one-time PKCE state per user (10 minutes).
  await q(`CREATE TABLE IF NOT EXISTS openrouter_oauth (
    state_hash TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verifier TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL
  )`);
  await q(`CREATE TABLE IF NOT EXISTS oauth_codes (
    code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scopes TEXT[] NOT NULL, redirect_uri TEXT NOT NULL, code_challenge TEXT,
    expires_at TIMESTAMPTZ NOT NULL, used BOOLEAN NOT NULL DEFAULT FALSE
  )`);

  // One row per AI generation request; enforces the plan's daily AI rule
  // across restarts and multiple server instances.
  await q(`CREATE TABLE IF NOT EXISTS ai_usage (
    id BIGSERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS ai_usage_user_time_idx ON ai_usage(user_id, created_at DESC)`);

  console.log('[db] Tables ready');
}

let _ready = false;
const isReady  = () => _ready;
const setReady = (v) => { _ready = v; };

// Every statement in a transaction must use the same checked-out connection.
async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client.query.bind(client));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Close the pool during graceful shutdown. */
const close = () => pool.end();

module.exports = { q, init, isReady, setReady, transaction, close, pool };
