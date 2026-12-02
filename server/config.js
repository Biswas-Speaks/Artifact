/**
 * server/config.js
 * Centralised configuration derived from environment variables.
 * All code should import this module instead of reading process.env directly.
 */

'use strict';

require('dotenv').config();

const E = process.env;

// ── Subdomains that cannot be used for published artifacts ──────────────────
// (The full canonical list lives in server/names.js; this is kept for
//  backward-compat in case any old code still reads C.RESERVED.)
const RESERVED = Object.freeze([
  'www', 'api', 'admin', 'app', 'mail', 'files', 'cdn',
  'static', 'login', 'studio', 'ftp', 'smtp',
]);

// ── Quota defaults ──────────────────────────────────────────────────────────
const MAX_PUBLISHED_PER_USER   = Number(E.MAX_PUBLISHED_PER_USER)   || 3;
const MAX_ARTIFACTS_PER_USER   = Number(E.MAX_ARTIFACTS_PER_USER)   || 1;
const MAX_ARTIFACT_BYTES       = Number(E.MAX_ARTIFACT_BYTES)       || 512_000;
const MAX_STORAGE_PER_USER_MB  = Number(E.MAX_STORAGE_PER_USER_MB)  || 100;
const MAX_IMAGES_PER_USER      = Number(E.MAX_IMAGES_PER_USER)      || 10;
const MAX_IMAGE_BYTES          = Number(E.MAX_IMAGE_BYTES)          || 10 * 1024 * 1024;

// ── New: per-user storage quotas (separate for images and files) ────────────
// MAX_IMAGE_STORAGE_MB: total Cloudinary image storage per user in MB
const MAX_IMAGE_STORAGE_MB     = Number(E.MAX_IMAGE_STORAGE_MB)     || 10;
// MAX_FILE_STORAGE_MB: total R2 file storage per user in MB
const MAX_FILE_STORAGE_MB      = Number(E.MAX_FILE_STORAGE_MB)      || 20;

// ── AI rate limit defaults ──────────────────────────────────────────────────
// AI_RATE_WINDOW_MIN: rolling window in minutes for per-user AI rate limit
const AI_RATE_WINDOW_MIN       = Number(E.AI_RATE_WINDOW_MIN)       || 10;
// AI_RATE_LIMIT: max AI generation requests per user per window
const AI_RATE_LIMIT            = Number(E.AI_RATE_LIMIT)            || 15;
// AI_RATE_LIMIT_DAY: max AI generation requests per user per day
const AI_RATE_LIMIT_DAY        = Number(E.AI_RATE_LIMIT_DAY)        || 150;

const C = module.exports = {
  /** Max notebooks per user and max UTF-8 bytes per notebook body. */
  MAX_NOTEBOOKS_PER_USER: Number(E.MAX_NOTEBOOKS_PER_USER) || 100,
  MAX_NOTEBOOK_BYTES: Number(E.MAX_NOTEBOOK_BYTES) || 1000000,

  /** Raw environment variables (use sparingly — prefer named exports below). */
  E,

  /** Primary domain, e.g. "biswa.io". */
  BASE: (E.BASE_DOMAIN || 'localhost').toLowerCase(),

  /** TCP port the server listens on. */
  PORT: Number(E.PORT) || 3000,

  /** Public-facing protocol ("https" in production). */
  PROTO: E.PUBLIC_PROTO || 'https',

  /** Public-facing port string (empty = default for protocol). */
  PPORT: E.PUBLIC_PORT || '',

  /** Full public origin URL, no trailing slash. */
  SITE_URL: (E.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),

  /** JWT signing secret — must be 16+ characters. */
  SECRET: E.JWT_SECRET || '',

  /** True when NODE_ENV === "production". */
  PROD: E.NODE_ENV === 'production',

  /**
   * Whether to set Secure flag on cookies.
   * Defaults to true in production, false in dev.
   */
  COOKIE_SECURE: E.COOKIE_SECURE !== undefined
    ? E.COOKIE_SECURE !== 'false'
    : E.NODE_ENV === 'production',

  /** Reserved subdomains list (legacy — prefer names.js). */
  RESERVED,

  // ── New feature flags ─────────────────────────────────────────────────────

  /**
   * Approval mode: "manual" = first publish is held for admin review;
   *                "auto"   = all publishes go live immediately.
   */
  APPROVAL_MODE: (E.APPROVAL_MODE || 'auto').toLowerCase() === 'manual' ? 'manual' : 'auto',

  /** Admin email — the user whose email matches this becomes admin on login. */
  ADMIN_EMAIL: (E.ADMIN_EMAIL || '').toLowerCase(),

  // ── Cloudflare Turnstile ──────────────────────────────────────────────────

  /** Turnstile widget site key (public — sent to the browser). */
  TURNSTILE_SITE_KEY: E.TURNSTILE_SITE_KEY || '',

  /** Turnstile secret key (server-side verification). */
  TURNSTILE_SECRET: E.TURNSTILE_SECRET || '',

  // ── Quotas ────────────────────────────────────────────────────────────────

  /** Max published artifacts per user. */
  MAX_PUBLISHED_PER_USER,

  /** Max total artifacts per user (draft + published). */
  MAX_ARTIFACTS_PER_USER,

  /** Max total bytes for a single artifact (sum of all pages + css + js). */
  MAX_ARTIFACT_BYTES,

  /** Max R2 storage per user in megabytes (legacy — alias for MAX_FILE_STORAGE_MB). */
  MAX_STORAGE_PER_USER_MB,

  /** Max images per user (Cloudinary count limit). */
  MAX_IMAGES_PER_USER,

  /** Max single image upload size in bytes. */
  MAX_IMAGE_BYTES,

  /** Max total Cloudinary image storage per user in megabytes. */
  MAX_IMAGE_STORAGE_MB,

  /** Max total Cloudflare R2 file storage per user in megabytes. */
  MAX_FILE_STORAGE_MB,

  // ── AI settings ───────────────────────────────────────────────────────────

  /**
   * 32-byte (base64-encoded) master key for AES-256-GCM encryption of BYOK API keys.
   * Must be set in production. Generate with: openssl rand -base64 32
   */
  KEY_ENCRYPTION_SECRET: E.KEY_ENCRYPTION_SECRET || '',

  /** Rolling window in minutes for per-user AI generation rate limiting. */
  AI_RATE_WINDOW_MIN,

  /** Max AI generation requests per user per rolling window. */
  AI_RATE_LIMIT,

  /** Max AI generation requests per user per calendar day. */
  AI_RATE_LIMIT_DAY,

  // ── IP hashing secret ─────────────────────────────────────────────────────

  /**
   * Salt used when hashing reporter IP addresses.
   * Falls back to JWT_SECRET if not set (acceptable — still never stores raw IPs).
   */
  IP_SALT: E.IP_SALT || E.JWT_SECRET || 'changeme',

  // ── Razorpay ───────────────────────────────────────────────────────────────

  /** Razorpay API key ID (public, sent to checkout). */
  RAZORPAY_KEY_ID: E.RAZORPAY_KEY_ID || '',

  /** Razorpay API key secret (server-side only). */
  RAZORPAY_KEY_SECRET: E.RAZORPAY_KEY_SECRET || '',

  /** Razorpay webhook secret for payment signature verification. */
  // WEBHOOK_SECRET is accepted for older .env files.
  RAZORPAY_WEBHOOK_SECRET: E.RAZORPAY_WEBHOOK_SECRET || E.WEBHOOK_SECRET || '',

  // ── Diagrams & Watermark ───────────────────────────────────────────────────

  /** Default watermark text for free-tier diagrams. */
  WATERMARK_TEXT: E.WATERMARK_TEXT || 'biswa.io',

  /** If true, watermark ALL diagrams (including paid). */
  WATERMARK_FORCE: E.WATERMARK_FORCE === 'true',

  /** Max diagrams a free user can create. */
  FREE_TIER_DIAGRAMS: Number(E.FREE_TIER_DIAGRAMS) || 1,
};

// ── Subscription plans (single source of truth) ─────────────────────────────
// Prices in paise (₹1 = 100 paise). Period in days. Every plan declares every
// quota explicitly; the free plan is built from the environment defaults above
// so pricing, usage meters and enforcement can never disagree.
const FREE_PLAN = {
  id: 'free', name: 'Free', price: 0, period: 36500,
  // Quotas (counts and storage)
  artifacts: MAX_ARTIFACTS_PER_USER,
  published: MAX_PUBLISHED_PER_USER, // capped at the artifact limit when resolved
  diagrams:  C.FREE_TIER_DIAGRAMS,
  images:    MAX_IMAGES_PER_USER,
  imageMB:   MAX_IMAGE_STORAGE_MB,
  fileMB:    MAX_FILE_STORAGE_MB,
  // Plan rules (per-feature limits)
  artifactKB:    Math.floor(MAX_ARTIFACT_BYTES / 1024),
  collaborators: Number(E.FREE_COLLABORATORS) || 2,
  notebooks:     C.MAX_NOTEBOOKS_PER_USER,
  apiTokens:     Number(E.FREE_API_TOKENS) || 3,
  aiPerDay:      Number(E.FREE_AI_PER_DAY) || 25,
  passwordSharing: false,
};

// One row per paid plan. Edit this table to change what each plan allows.
const PAID_PLANS = [
  //  id              name           price  artifacts published diagrams images imageMB fileMB  artifactKB collab notebooks tokens aiPerDay
  ['nano',          'Nano',           1900,    2,    2,   1,    100,   250,   250,   1024,   3,   200,  5,  100],
  ['mini_creator',  'Mini Creator',   3900,    5,    5,   2,    250,   500,   500,   1536,   5,   300, 10,  150],
  ['creator',       'Creator',        7900,   12,   12,   5,    500,  1024,  1024,   2048,  10,   500, 20,  250],
  ['creator_plus',  'Creator Plus',  12900,   25,   25,  10,   1000,  3072,  3072,   3072,  15,  1000, 20,  400],
  ['professional',  'Professional',  19900,   50,   50,  20,   2500,  5120, 10240,   5120,  25,  2000, 20,  600],
  ['studio',        'Studio',        34900,  100,  100,  50,   5000, 10240, 25600,   8192,  50,  5000, 20, 1000],
  ['business',      'Business',      69900,  250,  250, 100,  10000, 25600, 51200,  10240, 100, 10000, 20, 2000],
].map(([id, name, price, artifacts, published, diagrams, images, imageMB, fileMB,
        artifactKB, collaborators, notebooks, apiTokens, aiPerDay]) => ({
  id, name, price, period: 30, artifacts, published, diagrams, images, imageMB, fileMB,
  artifactKB, collaborators, notebooks, apiTokens, aiPerDay, passwordSharing: true,
}));

/** Numeric limits every plan defines; resolved per user by entitlements.js. */
const QUOTA_KEYS = Object.freeze([
  'artifacts', 'published', 'diagrams', 'images', 'imageMB', 'fileMB',
  'artifactKB', 'collaborators', 'notebooks', 'apiTokens', 'aiPerDay',
]);

const PLANS = Object.freeze([FREE_PLAN, ...PAID_PLANS].map(plan => Object.freeze(plan)));

// ── Add-ons (default catalog; admin can edit prices/state in the addons table) ──
// grants: quota increments while active. kind 'extension' adds days to the
// current paid plan instead (price = ¼ of that plan, computed at checkout).
const DEFAULT_ADDONS = Object.freeze([
  { id: 'artifact_week',  name: 'Artifact Week Pass', description: '1 extra artifact you can publish, for 7 days.',            price: 1000, days: 7,  kind: 'quota', grants: { artifacts: 1, published: 1 } },
  { id: 'artifact_pack',  name: 'Artifact Pack',      description: '5 extra artifacts you can publish, for 30 days.',          price: 3900, days: 30, kind: 'quota', grants: { artifacts: 5, published: 5 } },
  { id: 'publish_boost',  name: 'Publish Boost',      description: '3 more published sites at once, for 30 days.',             price: 2900, days: 30, kind: 'quota', grants: { published: 3 } },
  { id: 'storage_boost',  name: 'Storage Boost',      description: '+1 GB for images and +1 GB for files, plus 200 images, for 30 days.', price: 4900, days: 30, kind: 'quota', grants: { imageMB: 1024, fileMB: 1024, images: 200 } },
  { id: 'ai_pack',        name: 'AI Pack',            description: '+100 AI generations per day, for 30 days.',                price: 4900, days: 30, kind: 'quota', grants: { aiPerDay: 100 } },
  { id: 'diagram_pack',   name: 'Diagram Pack',       description: '10 extra diagrams, for 30 days.',                          price: 2900, days: 30, kind: 'quota', grants: { diagrams: 10 } },
  { id: 'team_seat',      name: 'Team Seat',          description: '3 more collaborators per artifact, for 30 days.',          price: 3900, days: 30, kind: 'quota', grants: { collaborators: 3 } },
  { id: 'plan_extension', name: 'Plan Extension',     description: 'Adds 7 days to your current paid plan.',                   price: 0,    days: 7,  kind: 'extension', grants: {} },
]);
/** Quota keys an add-on may raise. */
const ADDON_GRANT_KEYS = Object.freeze(['artifacts', 'published', 'diagrams', 'images', 'imageMB', 'fileMB', 'collaborators', 'notebooks', 'apiTokens', 'aiPerDay']);
/** Price of the Plan Extension add-on for a given plan, in paise (¼ of the monthly price). */
C.extensionPrice = plan => Math.max(100, Math.round(plan.price / 4 / 100) * 100);
C.DEFAULT_ADDONS = DEFAULT_ADDONS;

// ── Plan expiry lifecycle (days) ─────────────────────────────────────────────
// Plan ends → GRACE (everything keeps working) → sites above the free limit go
// offline → ARCHIVE days later extra artifacts are archived → PURGE days after
// that they are deleted for good. Admin can recover anything archived.
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
C.LIFECYCLE = Object.freeze({
  graceDays:    num(E.LIFECYCLE_GRACE_DAYS, 5),
  archiveDays:  num(E.LIFECYCLE_ARCHIVE_DAYS, 10),
  purgeDays:    num(E.LIFECYCLE_PURGE_DAYS, 90),
  intervalMin:  Math.max(5, num(E.LIFECYCLE_INTERVAL_MIN, 60)),
  // Both opt-in: a local server pointed at the production database must never
  // start changing (or permanently deleting) real users' work on its own.
  enabled:      E.LIFECYCLE_ENABLED === 'true' && E.LIFECYCLE_DISABLED !== 'true',
  purge:        E.LIFECYCLE_PURGE === 'true',
});
C.ADDON_GRANT_KEYS = ADDON_GRANT_KEYS;

// ── Secret Proxy: routes per account and the highest daily call cap a route may use ──
C.PROXY_LIMITS = Object.freeze({
  free:         { routes: 1,   callsPerDay: 200 },
  nano:         { routes: 3,   callsPerDay: 1_000 },
  mini_creator: { routes: 5,   callsPerDay: 2_000 },
  creator:      { routes: 10,  callsPerDay: 5_000 },
  creator_plus: { routes: 20,  callsPerDay: 10_000 },
  professional: { routes: 30,  callsPerDay: 25_000 },
  studio:       { routes: 50,  callsPerDay: 50_000 },
  business:     { routes: 100, callsPerDay: 100_000 },
});
C.proxyLimits = planId => C.PROXY_LIMITS[planId] || C.PROXY_LIMITS.free;

C.QUOTA_KEYS = QUOTA_KEYS;
C.PLANS = PLANS;
C.PLAN_BY_ID = Object.fromEntries(PLANS.map(p => [p.id, p]));

/**
 * Look up a plan by id. Returns the free plan if not found.
 */
C.getPlan = (id) => C.PLAN_BY_ID[id] || C.PLAN_BY_ID.free;
