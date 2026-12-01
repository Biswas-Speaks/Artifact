# Architecture — Biswa Artifacts

Updated 2026-12-01. Describes this checkout; deployment steps are in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), open work in [task.md](task.md).

## Overview

One Node.js/Express process serves the API, published artifact sites, public
notebook sites and a React 19 SPA (Vite, TypeScript, TanStack Router, Tailwind 4).
PostgreSQL is the only stateful dependency. External services: Gmail (SMTP),
Cloudflare R2 (files), Cloudinary (images), Razorpay (payments), Gemini/OpenAI
(user-supplied AI keys), Cloudflare Turnstile (bot checks).

```text
Browser / API client → Express (server/app.js)
  <workspace>.BASE_DOMAIN     → services/notebook-sites.js   public notebooks (Markdown)
  <artifact>.BASE_DOMAIN      → sites.js                     published artifacts, password gate, reports
  /healthz                    → readiness probe
  /verify                     → email verification redirect
  /.well-known/oauth-…, /oauth/token → routes/oauth.js       OAuth 2.0 server
  /api/*  (same-origin guard) → diagrams.js, subscriptions.js (+ raw-body webhook), api.js
  /diagrams/:id/editor        → server-rendered diagram editor
  everything else             → public/dist (SPA)
```

## Server layout

```text
server/
  index.js            env validation, HTTP start, DB init with retries, cleanup timer, graceful shutdown
  app.js              routing order above, security headers
  api.js              auth, artifacts, publishing, usage, settings, admin, reports; mounts routes/*
  config.js           environment + plan catalog (quotas and plan rules — single source of truth)
  entitlements.js     resolves a user's effective limits (override > plan ≥ free)
  db.js               pg pool, additive schema init, transaction()
  middleware/         auth (cookie session + bearer token), same-origin CSRF guard, userWrite
  routes/             notes, tokens, oauth, ai, collaboration, library, secrets, storage
  services/           api-tokens, artifact-access, subdomains, storage-quota, payments,
                      reports, turnstile, email-tokens, html, integration-schema, notebook-sites
shared/markdown.mjs   XSS-safe Markdown renderer used by both SPA and server
scripts/mcp-server.js stdio MCP adapter for Claude
```

## Security model

- **Sessions:** HttpOnly `sid` JWT (7 days) carrying `uid` and `sv`
  (`users.session_version`). Every request re-checks active/banned state and the
  session version; password change/reset bumps it, signing out other sessions.
- **CSRF:** published artifacts run arbitrary JS on same-site subdomains, so
  `SameSite=Lax` is not enough. `middleware/same-origin.js` rejects unsafe
  cookie-authenticated `/api` requests whose `Origin` is not the app origin.
  Bearer requests and the signed Razorpay webhook are exempt.
- **Email:** changing an address resets `email_verified`; admin promotion
  (`ADMIN_EMAIL`) and publishing require a verified address.
- **API tokens:** SHA-256 hashed, explicit scopes, route allowlist (no secrets,
  billing, admin, settings or token management), 120 req/min per user.
- **OAuth:** authorization code + PKCE S256, operator-registered clients with
  exact redirect URIs, single-use 5-minute codes, rotating refresh tokens; issued
  tokens are ordinary scoped API tokens.
- **Content isolation:** artifacts are served from their own subdomain; public
  notebooks render escaped Markdown under `default-src 'none'`; diagram editor
  and SPA forbid framing by other origins. HSTS in production over HTTPS.
- **Secrets at rest:** AI keys and Secret Keeper values use AES-256-GCM with
  `KEY_ENCRYPTION_SECRET`.

## Plans, quotas and rules

`config.js` defines every plan with the same keys: artifacts, published (live
sites), diagrams, images, imageMB, fileMB, artifactKB, collaborators, notebooks,
apiTokens, aiPerDay, plus passwordSharing. The Free plan is built from env vars.
`entitlements.js` applies: admin override → active paid plan (never below Free)
→ Free; published is capped at artifacts. The most recent subscription row is
authoritative. Every quota-changing write runs in a transaction holding the
user's row lock (`userWrite`, `withQuota`), so concurrent requests cannot exceed
limits. Daily AI usage is counted in `ai_usage`.

## Data flows

- **Artifacts:** drafts (`pages/css/js`) and live copies (`live_*`); publish copies
  draft → live after quota, subdomain claim (advisory lock shared with notebook
  workspaces) and optional first-publish review. Up to 30 versions per artifact.
- **Editor:** autosaves 1.5 s after typing; publish, AI generation and restore
  save first and stop on failure.
- **Notes:** Markdown bodies with revision-checked saves; Rich (AFFiNE/BlockSuite)
  and Markdown editors both read/write the same Markdown; the 6 MB BlockSuite
  bundle is lazy-loaded.
- **Storage:** R2 presigned PUT with a pending reservation confirmed by
  HeadObject; Cloudinary uploads reserve capacity first. Deletions (including
  account deletion) go through the durable `storage_cleanup` outbox, retried
  every minute.
- **Payments:** server-created orders; activation requires a captured payment
  matching order/amount/currency, exactly once (browser verify, signed webhook or
  reconciliation). Fixed 30-day plans, no auto-renewal.

## Verification

- `npm run check` — syntax, 36 unit/regression tests (mocked DB), TypeScript,
  production build.
- `npm run test:e2e` — 15 scenarios against a live server and real PostgreSQL
  (run in CI with a Postgres service).
- Not automated: real email, R2, Cloudinary, Razorpay, AI providers, ChatGPT and
  Claude clients — see the staging checklist in docs/DEPLOYMENT.md.
