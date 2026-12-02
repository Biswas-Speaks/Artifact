# Deployment runbook

Use this for every production deploy. Steps marked **once** apply to the first
deploy of this build (2026-12 hardening release).

## 1. Secrets (once, before anything touches production)

- **`KEY_ENCRYPTION_SECRET` must be the ORIGINAL value.** It encrypts users' AI
  provider keys and Secret Keeper values. A new key makes every stored secret
  unreadable. The local `.env` in this checkout does not contain it — restore it
  from your password manager / previous server. Check it without printing it:

  ```bash
  node -e "require('dotenv').config(); const b=Buffer.from(process.env.KEY_ENCRYPTION_SECRET||'','base64'); console.log(b.length===32?'ok: 32 bytes':'INVALID')"
  ```

  If it is truly lost: decide deliberately. Generating a new key means users must
  re-enter AI keys and Secret Keeper values (existing rows fail to decrypt).
- `JWT_SECRET` ≥ 32 characters in production (startup refuses shorter).
  Rotating it signs everyone out — that is acceptable, losing it is not harmful.
- `RAZORPAY_WEBHOOK_SECRET` (or legacy `WEBHOOK_SECRET`) must match the Razorpay
  dashboard webhook secret. Webhook URL: `https://<domain>/api/subscriptions/webhook`.
  Enable the events **payment.captured**, **payment.failed** and
  **refund.processed** (failed attempts and refunds then show in Billing).
- Plan expiry runs inside the server every hour (one instance at a time, via a
  PostgreSQL advisory lock): 5-day grace → sites above the limit go offline →
  extra artifacts archived 10 days later → deleted 90 days after that. Reminder
  emails go out 7/3/1 days before a plan ends. **Off by default:** set
  `LIFECYCLE_ENABLED=true` on the live server only, and `LIFECYCLE_PURGE=true`
  if archives should really be deleted after the hold. Tune with `LIFECYCLE_*` (see
  `.env.example`). Without Gmail credentials emails are printed to the log as
  `[mail:dev]`. Admin → Archive shows the log, recovers or deletes archived work.
- Optional: `OAUTH_CLIENTS` (see `docs/AI-INTEGRATION.md`), Turnstile keys (both or
  neither), R2 and Cloudinary credentials (storage returns 503 until set).

## 2. Backup

```bash
pg_dump "$DATABASE_URL" --format=custom --file=biswa-$(date +%F-%H%M).dump
```

Keep the dump until the new version has run cleanly for a few days. Neon users
can additionally create a branch as an instant restore point.

## 3. Rehearse on staging

Restore the dump into a disposable database (name containing `test`/`verify`),
start this build against it, then:

```bash
npm run check
E2E_BASE_URL=http://staging-host E2E_DATABASE_URL=… E2E_OAUTH_SECRET=… npm run test:e2e
```

Startup applies schema changes automatically. They are additive only
(`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`); nothing is dropped
or rewritten. This release adds: `users.max_file_mb`, `users.session_version`,
`api_tokens.client_id/refresh_hash/refresh_expires_at`, tables `ai_usage` and
`oauth_codes` (plus the notes/token/storage tables from the previous release if
not yet applied).

## 4. Deploy

Docker:

```bash
docker build -t biswa-artifact:$(git rev-parse --short HEAD) .
docker run -d --env-file .env -p 3000:3000 --name biswa biswa-artifact:<tag>
```

The image runs as a non-root user, builds the frontend in a separate stage and
has a health check on `GET /healthz` (200 once the database is ready, 503 while
starting). Shutdown is graceful on SIGTERM (drains requests, closes the pool).

Bare metal: `npm ci && npm --prefix frontend ci --include=dev && npm --prefix frontend run build`,
then restart `node server/index.js` under your process manager.

## 5. Verify production

- `curl https://YOUR-DOMAIN/healthz` → `{"ok":true,"db":"ready"}`.
- Sign in, open the studio, edit and publish a test artifact, open its subdomain.
- Open a notebook in the Rich (AFFiNE) tab; publish it; open
  `https://<workspace>.YOUR-DOMAIN/<notebook>` (wildcard DNS + TLS required).
- Upload one image and one file (R2/Cloudinary credentials and R2 CORS from
  `deploy/r2-cors.json`).
- Request a password reset to confirm Gmail delivery.
- Razorpay: a test-mode purchase, then confirm the webhook delivery shows 200.

## Optional: example Library content

After the first admin account exists:

```bash
npm run seed:library -- --owner <admin-username> --draft   # review in Admin → Library, then publish
```

It adds five knowledge-base posts and publishes the `sheet-form` demo artifact
(skipped if that subdomain is taken). Run it with the production environment
loaded so it writes to the right database.

## Rollback

All schema changes are additive, so the previous build runs against the new
schema. Redeploy the previous image/commit. Restore the `pg_dump` only if data
itself must be reverted (`pg_restore --clean --dbname "$DATABASE_URL" dump`).
Note: sessions created by this build stay valid on the old build; password
changes made on this build sign other sessions out only while this build runs.

## Visitor tracking

- Every page view of a published site, notebook and the main app is recorded in
  `site_visits` (batched, every 5 s). Admin → **Visitors** shows totals, a daily
  chart, top countries/cities/referrers/sites/pages/browsers/devices/bots,
  recent visits with IP, and a CSV export. Creators see only views and visitors
  per day for their own sites.
- **City and region:** in Cloudflare enable *Rules → Managed Transforms → Add
  visitor location headers* (free). Country works without it. Not behind
  Cloudflare? Download a City MMDB (DB-IP Lite, CC BY 4.0, or MaxMind GeoLite2)
  and set `GEOIP_DB_PATH`.
- **IP retention:** set `ANALYTICS_IP_SCRUB=true` on the live server so raw IPs
  are cleared after 90 days, as the Privacy Policy states. It is off by default
  so a local server pointed at the production database changes nothing.

