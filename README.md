# Biswa Artifacts

A workspace for creating and publishing HTML/CSS/JavaScript artifacts, managing
notes and diagrams, storing files and images, and using your own AI provider keys.

**Development status — 2026-12-01:** backend checks, 36 unit/regression tests,
15 end-to-end API scenarios against a real PostgreSQL 16 database (also run in
CI), TypeScript checking and the production build all pass; key UI flows were
checked in headless Chromium. What remains needs real credentials or the real
domain: email, R2, Cloudinary, Razorpay, AI providers, a real ChatGPT/Claude
client, wildcard TLS — and the original `KEY_ENCRYPTION_SECRET` must be restored.
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and [task.md](task.md).

## Features

| Area | Features and current limits |
|---|---|
| Accounts | Email/password signup and login, email verification, password reset through Gmail, username changes, and active/banned-account checks on protected requests. |
| Artifact Studio | Animated custom-SVG artifact cards (per-artifact layout, live/edited status, hover motion, reduced-motion aware). CodeMirror HTML/CSS/JavaScript editing, multiple HTML pages, live preview and starter templates. Autosave (1.5 s after typing), a saved/unsaved indicator, a persistent save-error banner with retry, and an unsaved-changes warning. Publishing, AI generation and version restore always save pending edits first and stop if the save fails. |
| Drafts and publication | Separate draft/live content, publish updates, unpublish, custom artifact subdomains such as `demo.biswa.io`, and plan-controlled password sharing. Verified email is required for publication. |
| Version history | Up to 30 artifact snapshots, source labels for manual/AI/rollback changes, and restoration. Concurrent restore/access-change handling still needs review. |
| Collaboration | Owner/editor/viewer roles, shared artifact listing, invitations, collaborator removal, comments and replies, and ownership transfer with recipient quota checks. Some concurrent permission-change cases remain open. |
| Notes | One workspace per user, notebook creation/editing/deletion, search, autosave, private drafts, explicit public snapshots and revision conflict detection. **Markdown** with a Write/Preview editor; public pages use the same XSS-safe renderer (`shared/markdown.mjs`) under a script-free CSP. |
| Workspace URLs | Random color/animal/suffix workspace names, renameable display names and URL slugs, notebook slugs, and `https://workspacename.biswa.io/notebookname` links. Workspace roots list public notebooks only. |
| AFFiNE | Embedded AFFiNE (BlockSuite 0.19) rich editor in Notes — headings, lists, to-dos, quotes, code, links — lazy-loaded, light/dark aware. Notebooks stay stored as Markdown, so the API, MCP tools and public pages work with either editor. Page mode only: no whiteboard, attachments or real-time co-editing. See [docs/NOTES.md](docs/NOTES.md). |
| Diagrams | Professional in-app editor (rebuilt): 11 shapes + 30 custom icons, drag-to-connect links (orthogonal/straight/curved, arrows, labels, styles), properties panel, multi-select/align, undo/redo, copy/paste, templates, autosave, JSON import. Export to **PDF**, PNG, SVG and JSON (bundled — no CDN). **Share** as a read-only link with optional downloads and embed code. Free plan: watermarked exports and shared views. Strictly validated data format shared with the API/MCP. |
| File storage | Cloudflare R2 presigned uploads, pending/ready states, server-side object confirmation, quota reservations, downloads and deletion. Durable cleanup jobs retry remote deletion. |
| Image storage | Cloudinary uploads, count/byte limits, quota reservations, metadata rename and deletion with queued remote cleanup. |
| Secret Keeper | Encrypted per-user secrets (AES-256-GCM) with names/notes, validated names/values/notes, partial updates, note clearing and a 500-secret cap. |
| BYOK AI generation | Gemini, OpenAI, Groq and OpenRouter (one-click "Sign in with OpenRouter") generation with encrypted provider keys, provider settings, chat history, generation limits, draft conflict checks and undo to the pre-generation snapshot. This is separate from external AI clients accessing Biswa. |
| Claude & ChatGPT | **Hosted MCP server** (`/mcp`): users paste one URL into Claude or ChatGPT, sign in, pick permissions, and the assistant can create and update their artifacts, notebooks and diagrams. OAuth 2.1 with dynamic client registration and PKCE; connected apps listed and revocable in Settings. Also an OpenAPI schema for GPT Actions and a local stdio adapter that signs in with a **link** (device flow — the token is captured automatically, nothing to copy). Developer docs at `/developers` and [docs/DEVELOPERS.md](docs/DEVELOPERS.md). Public **Help Center** at `/help/connect-ai`: guides, a connection test, troubleshooting and copy-ready prompts (also the `get_help` MCP tool). |
| Data isolation | Every API token, OAuth connection and MCP call is bound to one user and filtered by owner; other users' items return 404. Tokens reach only the documented tools (never secrets, billing, admin or settings). Verified by an end-to-end isolation test. |
| API token management | Named tokens, one-time plaintext display, hashed storage, scopes, expiry, revocation and per-user request limits; the active-token count is a plan rule. OAuth connections appear as revocable "OAuth: …" tokens. |
| Library (knowledge base) | Guides, tutorials, integrations and ideas with category filters, search, tags, reading time, related posts and custom SVG banners. Posts are **Markdown** (rendered safely, code blocks with copy buttons) or sandboxed HTML, and can embed a **live demo artifact**. Example content (Google Sheets form tutorial + live demo, Claude/ChatGPT guide, diagrams guide, …) via `npm run seed:library`. |
| Plans and billing | Free plan plus seven 30-day paid plans (see below), Razorpay checkout, captured-payment verification, signed webhook activation, pending-order recovery and administrator plan grants/revocation. No automatic renewal. |
| Plan rules | Quotas and per-feature rules (artifact size, collaborators, notebooks, API tokens, daily AI generations, password sharing, watermark) resolved in one place and enforced server-side. Usage gauges in the studio sidebar. |
| Moderation and administration | First-publish approval mode, abuse reports, report-based suspension, artifact/user management, bans, quotas, library management and watermark controls. Admin moderation quota locking remains open. |
| Bot protection | Configurable Cloudflare Turnstile on signup/report flows, with server-side challenge verification. Configure both keys together. |
| Homepage & public UI | New homepage: animated product hero (studio, live preview, diagram, AI assistant), feature sections for Artifacts/Notes/Diagrams, "Works with Claude & ChatGPT", creations gallery, library preview, pricing teaser and developer link. Pricing page with a **full plan comparison table**. Developer docs at `/developers`. Light/dark, responsive, reduced-motion aware. |

## Plans and rules

Every limit is defined in `server/config.js` (one table row per paid plan) and
resolved by `server/entitlements.js`. The Free plan comes from the environment
quotas below. **A paid plan is never below the Free plan** for any limit, and
the pricing API (`/api/subscriptions/plans`) shows those effective values.
Explicit administrator overrides (including 0) win over everything.

| Plan | Price / 30 days | Artifacts | Live sites | Diagrams | Images | Image MB | File MB | Max artifact | Collaborators | Notebooks | API tokens | AI / day |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Free | ₹0 | env | env | env | env | env | env | env | 2 | env | 3 | 25 |
| Nano | ₹19 | 2 | 2 | 1 | 100 | 250 | 250 | 1 MB | 3 | 200 | 5 | 100 |
| Mini Creator | ₹39 | 5 | 5 | 2 | 250 | 500 | 500 | 1.5 MB | 5 | 300 | 10 | 150 |
| Creator | ₹79 | 12 | 12 | 5 | 500 | 1 GB | 1 GB | 2 MB | 10 | 500 | 20 | 250 |
| Creator Plus | ₹129 | 25 | 25 | 10 | 1,000 | 3 GB | 3 GB | 3 MB | 15 | 1,000 | 20 | 400 |
| Professional | ₹199 | 50 | 50 | 20 | 2,500 | 5 GB | 10 GB | 5 MB | 25 | 2,000 | 20 | 600 |
| Studio | ₹349 | 100 | 100 | 50 | 5,000 | 10 GB | 25 GB | 8 MB | 50 | 5,000 | 20 | 1,000 |
| Business | ₹699 | 250 | 250 | 100 | 10,000 | 25 GB | 50 GB | 10 MB | 100 | 10,000 | 20 | 2,000 |

Feature rules: password-protected sharing and watermark-free diagrams are paid
only. Live sites count published artifacts plus first publishes awaiting review
and can never exceed the artifact limit. Daily AI generations are counted in the
database over a rolling 24 hours (a 15-per-10-minute burst limit also applies).
Buying a plan replaces the current one immediately; expiry keeps content but
blocks new work beyond Free limits.

Administrators can override artifacts, live sites, diagrams, images, image MB
and file MB per user from the Admin page (blank = plan default).

## Notes and workspace names

Create a workspace from **Studio → Notes**. Its generated name resembles
`blue-jackal-a1b2c3`; change its name or URL slug through workspace settings.
Change your account username separately in account settings.

A notebook named `project-notes` can be published at:

```text
https://blue-jackal-a1b2c3.biswa.io/project-notes
```

Notes are written in Markdown and begin private. Publishing copies the saved title/text into a public snapshot;
later draft edits remain private until Publish update. Unpublish removes public
access while preserving the draft. Revision checks reject conflicting saves.
Private notebook paths redirect to the main application for login and owner access.

Renaming a workspace changes all its notebook URLs; old URLs do not redirect.
Notebook deletion is permanent and notebook history is not implemented. Notes do
not yet support attachments or collaborators. Read
[Notes documentation](docs/NOTES.md) for behavior, schema and the AFFiNE plan.

## ChatGPT, Claude and API access

Sign in to Biswa, open **Settings → AI and API access**, and create a dedicated
token with the scopes your client needs:

- `artifacts:read`, `artifacts:write`, `artifacts:publish`.
- `notes:read`, `notes:write`, `notes:publish`.

Tokens retain account, ownership, role, quota and email-verification restrictions.
They cannot access account settings, billing, administration, stored secrets,
provider keys or token management. UI-issued tokens expire after 90 days; the API
supports 1–365 days; the number of active tokens is a plan rule (Free: 3).

Use `/api/openapi.json` for ChatGPT Actions, authenticated with a token or —
for GPTs other people use — OAuth sign-in (register the client in
`OAUTH_CLIENTS`). For an MCP-capable Claude client, configure
`node /absolute/path/Biswa-Artifact/scripts/mcp-server.js` with private
`BISWA_API_URL` and `BISWA_API_TOKEN` environment variables (stdio adapter).

See [AI integration documentation](docs/AI-INTEGRATION.md) for full setup,
configuration examples, API workflows, scopes, errors and remaining verification.

## Local setup

Use Node.js 20 (the CI version), npm and a PostgreSQL database. Install dependencies
in both the backend and frontend directories:

```bash
npm ci
npm --prefix frontend ci --include=dev
cp .env.example .env
```

For a **new installation**, generate independent secrets and put them in `.env`:

```bash
openssl rand -hex 32     # JWT_SECRET
openssl rand -base64 32  # KEY_ENCRYPTION_SECRET
```

For an existing installation, restore its original encryption secret. Replacing it
makes existing encrypted provider keys and stored secrets unreadable. Never commit
credentials. The current local checkout lacks this key, so application startup and
live migrations have not been verified.

Configure `DATABASE_URL` and the required services. For plain HTTP development,
override the production settings copied from `.env.example`:

```dotenv
NODE_ENV=development
SITE_URL=http://localhost:3000
BASE_DOMAIN=localhost
PUBLIC_PROTO=http
PUBLIC_PORT=3000
COOKIE_SECURE=false
```

Build and start:

```bash
npm --prefix frontend run build
npm start
```

Express serves the built application from `public/dist`. `npm run dev` watches
backend changes; rebuild the frontend after frontend edits. Startup runs database
initialization/migrations, so use a disposable development database first.
Subdomain testing also requires host resolution and routing to this server.

## Run it locally (with example content)

```bash
npm ci && npm --prefix frontend ci --include=dev   # install
cp .env.example .env                               # then set DATABASE_URL, JWT_SECRET, KEY_ENCRYPTION_SECRET
npm --prefix frontend run build                    # build the web app
npm start                                          # http://localhost:3000 (creates/updates tables on start)
```

Create your account at `/login`, verify it (or set `ADMIN_EMAIL` to your address
and verify), then seed the example Library posts and the live Google Sheets
form demo (idempotent — never overwrites existing posts or subdomains):

```bash
npm run seed:library -- --owner <your-admin-username>     # add --draft to review before publishing
```

Subdomains (published sites, notebooks, the `sheet-form` demo) need wildcard DNS.
For local testing use a wildcard DNS name such as `BASE_DOMAIN=127.0.0.1.nip.io`
and `SITE_URL=http://127.0.0.1.nip.io:3000`.

## Configuration

Use [.env.example](.env.example) as the template. Configure credentials for each
service you enable; optional provider credentials are not all required for basic
artifact editing.

| Variables | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string; the example uses Neon with SSL. |
| `JWT_SECRET`, `KEY_ENCRYPTION_SECRET` | Session signing and a base64-encoded 32-byte AES-256-GCM encryption key. Preserve both across upgrades, especially the encryption key. |
| `NODE_ENV`, `PORT`, `COOKIE_SECURE` | Runtime mode, listening port (3000 fallback) and secure-cookie behavior. |
| `SITE_URL`, `BASE_DOMAIN`, `PUBLIC_PROTO`, `PUBLIC_PORT` | Main application origin and public artifact/notebook URL construction. |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Email verification and password reset delivery. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Cloudflare R2 storage. |
| `R2_PUBLIC_URL` | Optional permanent public file origin; otherwise downloads use signed links. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary image storage. |
| `ADMIN_EMAIL` | Matching accounts are promoted on login only after email verification. |
| `APPROVAL_MODE` | `auto` (fallback) or `manual` first-publish moderation. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Public widget key and server-side verification secret; configure together. |
| `IP_SALT` | Report IP hashing salt; falls back to `JWT_SECRET`. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Checkout/API credentials and separate signed webhook secret (`WEBHOOK_SECRET` is accepted for older `.env` files). |
| `WATERMARK_TEXT`, `WATERMARK_FORCE` | Diagram watermark text (`biswa.io`) and whether to apply to paid users too. |
| `AI_RATE_WINDOW_MIN`, `AI_RATE_LIMIT` | AI burst limit: 15 requests per 10-minute window by fallback. Daily limits are the plan's `aiPerDay` rule. |
| `FREE_COLLABORATORS`, `FREE_API_TOKENS`, `FREE_AI_PER_DAY` | Free-plan rules (fallbacks 2, 3 and 25). |
| `DB_POOL_MAX`, `DB_SSL_REJECT_UNAUTHORIZED` | Pool size (10) and strict TLS certificate checking for the database (off). |

Quota fallbacks below come from `server/config.js`. The sample environment
intentionally sets larger artifact/image counts; copying it changes those limits.

| Variable | Code fallback | Sample environment |
|---|---:|---:|
| `MAX_ARTIFACTS_PER_USER` | 1 | 20 |
| `MAX_PUBLISHED_PER_USER` | 3 | 3 |
| `MAX_ARTIFACT_BYTES` | 512000 | 512000 |
| `MAX_IMAGES_PER_USER` | 10 | 50 |
| `MAX_IMAGE_BYTES` | 10485760 | 10485760 |
| `MAX_IMAGE_STORAGE_MB` | 10 | 10 |
| `MAX_FILE_STORAGE_MB` | 20 | 20 |
| `FREE_TIER_DIAGRAMS` | 1 | 1 |
| `MAX_NOTEBOOKS_PER_USER` | 100 | 100 |
| `MAX_NOTEBOOK_BYTES` | 1000000 | 1000000 |

These variables define the **Free plan**. Paid plans use the table in
[Plans and rules](#plans-and-rules) but never fall below these values, so a
generous free tier automatically lifts small paid plans too. `MAX_STORAGE_PER_USER_MB`
is no longer used. Expiry does not delete stored content or unpublish existing artifacts.

## Payments and recovery

Checkout purchases a fixed-duration plan, without recurring billing. Configure
Razorpay auto-capture and send `payment.captured` webhooks to:

```text
POST https://YOUR-DOMAIN/api/subscriptions/webhook
```

Set the matching `RAZORPAY_WEBHOOK_SECRET`. The route verifies the signature against
the raw request body. Activation checks captured status and the stored order,
payment, amount and currency; replay does not extend or reactivate access. The
pricing page also exposes pending-order recovery through the reconciliation API.
Live checkout, webhook delivery and recovery still require staging verification.

## Project structure

```text
frontend/src/
  routes/              React/TanStack Router pages
  components/          Editor, collaboration, notes settings and shared UI
  hooks/               Frontend behavior including Turnstile
  lib/                 Shared client helpers
public/dist/           Generated frontend build served by Express
server/
  index.js             Startup, validation, database initialization, cleanup timer
  app.js               Express application and public/API routing
  api.js               Main API registration and artifact/account/admin routes
  routes/              Notes, tokens, AI, collaboration, library, secrets, storage
  services/            Access rules, quotas, payments, cleanup helpers, API schema
  middleware/          Authentication and transactional writes
  ai/                  Provider generation and encryption
  db.js                PostgreSQL access and additive schema initialization
  config.js            Configuration and plan catalog
  diagrams.js          Diagram API
  subscriptions.js     Checkout, recovery and subscription API
  sites.js             Published artifact hosting
scripts/               Syntax checks and local MCP adapter
test/                  Mocked database/provider and HTTP regression tests
docs/                  Notes, AI integration and deployment runbook
shared/                Markdown renderer shared by frontend and server
deploy/                Caddy, provisioning and R2 CORS configuration
.github/workflows/     Automated verification
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for additional system context; the latest
implementation status and outstanding corrections are tracked in [task.md](task.md).

## Verification

```bash
npm run check        # syntax, unit/regression tests, TypeScript, production build
```

End-to-end API tests run against a **running server and a disposable database**
(the database name must contain `test` or `verify`):

```bash
E2E_BASE_URL=http://localhost:3901 \
E2E_DATABASE_URL='postgresql://user:pass@127.0.0.1:5433/biswa_verify?sslmode=disable' \
npm run test:e2e
```

They cover quotas and plan rules, publishing and subdomain hosting, password
gates, CSRF blocking, collaboration permissions, Markdown notebooks, API token
scopes and revocation, Secret Keeper validation, email-change re-verification,
session revocation on password change and admin moderation. CI runs both
suites (with a PostgreSQL service) on every push.

Not covered by automated tests: real email delivery, R2/Cloudinary uploads,
Razorpay checkout/webhooks, AI providers and real ChatGPT/Claude clients.

## Deployment and upgrades

Use [deploy/setup.sh](deploy/setup.sh), [deploy/Caddyfile](deploy/Caddyfile) or the
Docker configuration as deployment starting points. Wildcard DNS and TLS must
route both artifact and notebook subdomains to the application.

Before upgrading, back up the database and preserve the existing `.env` secrets.
Review schema changes and rehearse them on staging. Install with `npm ci`, install
frontend dependencies, run `npm run check`, then restart through your deployment's
service manager. Startup applies schema initialization; it refuses incompatible
legacy schemas rather than dropping tables. No automatic approval of pending
artifacts occurs at startup.

New schema definitions include notebook workspaces, notebooks, API tokens, upload
reservations and durable storage cleanup jobs. These have not been applied to a
live database during this implementation. Existing accounts/passwords should be
preserved; new installations sign up normally and use verified `ADMIN_EMAIL`
promotion. Startup does not create a fixed-password administrator.

## Remaining work

Code work is complete. Before production: restore the original
`KEY_ENCRYPTION_SECRET`, then run the staging checks in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) with real credentials (email, R2,
Cloudinary, Razorpay, AI providers, a real ChatGPT GPT and Claude client,
wildcard DNS/TLS). Details and evidence are in [task.md](task.md).
