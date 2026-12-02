/**
 * server/index.js
 * Application entry point.
 *
 * Startup sequence:
 *   1. Validate required environment variables (including KEY_ENCRYPTION_SECRET)
 *   2. Start HTTP server immediately (so the homepage loads right away)
 *   3. Connect to DB and seed admin in the background
 *   4. Mark DB as ready once connected — API routes become fully functional
 */

'use strict';

require('dotenv').config();

const C      = require('./config');
const db     = require('./db');

// ── Environment validation ─────────────────────────────────────────────────
if (!C.SECRET || C.SECRET.length < 16) {
  console.error('[startup] JWT_SECRET must be at least 16 characters. Set it in .env');
  process.exit(1);
}
if (C.PROD && C.SECRET.length < 32) {
  console.error('[startup] In production JWT_SECRET must be at least 32 characters (openssl rand -hex 32).');
  process.exit(1);
}
if (!!C.TURNSTILE_SECRET !== !!C.TURNSTILE_SITE_KEY) {
  console.warn('[startup] Set both TURNSTILE_SITE_KEY and TURNSTILE_SECRET, or neither — signup is disabled until they match.');
}
if (!process.env.DATABASE_URL) {
  console.error('[startup] DATABASE_URL is required. Set it in .env');
  process.exit(1);
}

// KEY_ENCRYPTION_SECRET: required for BYOK AI feature.
// Must be base64-encoded and decode to exactly 32 bytes.
if (!C.KEY_ENCRYPTION_SECRET) {
  console.error('[startup] KEY_ENCRYPTION_SECRET is required. Generate with: openssl rand -base64 32');
  process.exit(1);
}
try {
  const { validateSecret } = require('./ai/encrypt');
  validateSecret();
} catch (err) {
  console.error('[startup] KEY_ENCRYPTION_SECRET is invalid:', err.message);
  console.error('[startup] Generate a valid key with: openssl rand -base64 32');
  process.exit(1);
}

// ── Admin seed ─────────────────────────────────────────────────────────────
async function seedAdmin() {
  const { rows: schemaCols } = await db.q(`
    SELECT column_name FROM information_schema.columns
    WHERE  table_schema='public' AND table_name='users' AND column_name='username'
  `);
  if (schemaCols.length === 0) {
    console.error('[startup] users table missing "username" column after init — check db.js');
    return;
  }

  // Existing accounts are preserved. Provision through signup and ADMIN_EMAIL.
  if (C.ADMIN_EMAIL) {
    await db.q(`
      UPDATE users SET role='admin',is_admin=TRUE,trusted=TRUE,email_verified=TRUE
      WHERE  LOWER(email)=$1 AND (role!='admin' OR is_admin=FALSE)
    `, [C.ADMIN_EMAIL]);
  }
}

// ── Start HTTP server immediately ──────────────────────────────────────────
const app  = require('./app');
// Allow explicit HOST override (useful in Docker dev where NODE_ENV=development
// but we still need to bind on all interfaces for external access).
const host = process.env.HOST || (C.PROD ? '0.0.0.0' : '127.0.0.1');

const server = app.listen(C.PORT, host, () => {
  console.log(`[startup] Biswa Artifacts running on http://${host}:${C.PORT}  (base domain: ${C.BASE})`);
  console.log('[startup] Connecting to database in background…');
});

// ── Graceful shutdown: stop accepting connections, drain, close the pool ────
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal} received — draining connections`);
  db.setReady(false);
  server.close(() => db.close().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => console.error('[process] unhandled rejection:', err));

// ── Connect DB in background (non-blocking) ────────────────────────────────
(async () => {
  let retries = 0;
  const MAX_RETRIES    = 10;
  const RETRY_DELAY_MS = 5000;

  while (retries < MAX_RETRIES) {
    try {
      await db.init();
      await seedAdmin();
      db.setReady(true);
      require('./services/lifecycle').start();
      require('./services/analytics').start();
      const cleanup = require('./routes/storage').cleanup;
      let cleaning = false;
      const sweep = async () => { if (cleaning) return; cleaning = true; try { await cleanup(); } catch (e) { console.error('[storage cleanup]', e.message); } finally { cleaning = false; } };
      void sweep();
      setInterval(sweep, 60000).unref();
      console.log('[startup] Database ready — all API routes active');
      return;
    } catch (err) {
      retries++;
      console.warn(`[startup] DB connection failed (attempt ${retries}/${MAX_RETRIES}): ${err.message}`);
      if (retries < MAX_RETRIES) {
        console.warn(`[startup] Retrying in ${RETRY_DELAY_MS / 1000}s…`);
        await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
      } else {
        console.error('[startup] Could not connect after all retries. API routes requiring DB will return 503.');
      }
    }
  }
})();
