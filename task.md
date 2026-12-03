# Biswa Artifacts — task log

## ROADMAP — round 4 (approved 2026-12-02) — build one phase at a time

Decisions (owner approved the plan; unanswered questions use the recommended option — change any here):
- Expiry: only artifacts **above the free limit** are unpublished/archived; user picks which to keep, else most recently edited stay.
- Renewal: **manual** renewal with email reminders (no auto-charge).
- Notes editor name: **Neronote** (placeholder until owner confirms).
- Profile: phone **optional**.
- OpenRouter sign-in: **include**.  Help Center: **public**.
- Add-on prices: starting values below, editable in Admin.
- Tracker: raw IP kept **90 days**, then only country/city; creators see **totals only**.
- Suggestions: coupons, account deletion/export, admin audit log, cookie notice = yes; GST invoices = only if GSTIN provided.
- Production env: `.env.production` (mode 600, git-ignored). Razorpay + Turnstile keys still to be filled by owner.

- [x] **Phase 1 — Limits, add-ons, billing** — done 2026-12-02
  - [x] One `LIMIT_REACHED` error for every quota (`server/services/limits.js`): key, used, max, upgrade URL, suggested add-ons, free-up link. 402 (413 for size, 429 for daily AI). Both error handlers forward it.
  - [x] Global "Limit reached" dialog (`components/billing/LimitReachedDialog.tsx`): animated custom SVG gauge, usage bar, one-click add-on, Upgrade plan, Free up space. A fetch interceptor (`lib/limits.ts`) opens it for any page.
  - [x] Add-on catalog (`addons` table, seeded once from `C.DEFAULT_ADDONS`, admin-editable) and stacking `user_addons`. Limits = (plan or admin override) + active add-ons.
  - [x] Seeded: Week Pass ₹10/7d, Artifact Pack ₹39, Publish Boost ₹29, Storage Boost ₹49, AI Pack ₹49, Diagram Pack ₹29, Team Seat ₹39, Plan Extension (+7 days, ¼ of plan price)
  - [x] Payments typed (`kind` plan/addon, `meta` snapshot); webhook handles `payment.captured`, `payment.failed` (reason + method), `refund.processed` (full refund withdraws the add-on or plan). A failed attempt can still be paid later.
  - [x] `/billing` page: plan, days left, active and past add-ons, buy add-ons, every transaction (cards on phone, table on desktop), payment recovery. Purchases fire `biswa:billing-changed`, so limits, auth and cached queries refresh without a reload.
  - [x] Pricing: add-ons section, `?limit=` banner, shared checkout (`lib/checkout.ts`). Settings: "Billing & history"; "Renews" → "Ends" (manual renewal).
  - [x] Admin → Billing tab: transactions with filters and net revenue, add-on editor (price/days/grants/on-sale), new add-on, gift add-on to a user.
  - [x] MCP: limit errors tell the assistant not to retry and to share the upgrade link.
  - Evidence: `npm run check` passed (45 unit tests, typecheck, build); `npm run test:e2e` **21/21** on a disposable PostgreSQL 16, including the new scenario covering the limit error, failed webhook, capture, replay (one activation), limit +1, refund, other users' isolation and the admin-only guard.
  - Not done: screenshot pass. Headless Chromium on this host is missing `libatk-1.0` (needs `sudo npx playwright install-deps`).
  - Owner action: in the Razorpay dashboard, enable webhook events payment.captured, payment.failed and refund.processed (see docs/DEPLOYMENT.md).
  - ⚠ The dev `.env` DATABASE_URL points at the **production** Neon database. Never run e2e against it; use a disposable DB.
- [x] **Phase 2 — Expiry lifecycle** — done 2026-12-02 (branch `phase2-expiry-lifecycle`)
  - [x] 5-day grace in `entitlements.js` (`inGrace`, `graceEndsAt`): a plan that simply ran out keeps its limits; cancelled/refunded/revoked plans end at once.
  - [x] `server/services/lifecycle.js` reconciles each account with its limits. Sites above the published limit go offline right away (marked `lifecycle_unpublished_at`; nothing deleted). Artifacts above the limit get an archive date (`users.over_artifacts_since` + 10 days), then move with versions, collaborators and comments into `archived_artifacts`. Purged 90 days later. Order kept: pinned ("keep online") → admin-recovered → most recently edited.
  - [x] Renewal, add-ons or an admin grant: the same step brings offline sites back online and restores archived artifacts while there is room (runs right after payment, refund, cancel, grant or revoke). A manual unpublish is never undone. If a restored artifact's subdomain was taken meanwhile, it comes back as a draft.
  - [x] Hourly job (advisory lock, one instance) + reminder emails: plan ending 7/3/1 days, grace started, grace last day, sites offline, archive scheduled, archive in 3 days, archived, purged, add-on ending. `lifecycle_notices` ensures each is sent once; a failed send is retried. Without SMTP they print as `[mail:dev]`.
  - [x] Every change logged in `lifecycle_events` (actor or automatic).
  - [x] `GET /api/export/all.zip`: artifacts as full HTML + CSS/JS (and live/ when different), notes, diagrams, file/image manifests; no secrets. Dependency-free ZIP writer (`services/zip.js`). 5 per hour.
  - [x] UI: banner on every studio page (grace, offline sites, archive date, archived items) with Renew, "Choose what to keep" (pin dialog) and Download. Offline/Pinned badges on cards. Billing shows grace and explains the timeline.
  - [x] Admin → Archive: search, Recover (never auto-archived again), Delete now, Run lifecycle now, lifecycle log.
  - [x] Also: publish rate limit is now per account, not per IP (users behind one network no longer block each other).
  - Evidence: `npm run check` passed (49 unit tests incl. new `test/lifecycle.test.js`, typecheck, build); `npm run test:e2e` **22/22** on a disposable PostgreSQL 16. The new scenario covers grace, offline + kept pin, emails recorded, archive (404 afterwards), ZIP export, renewal restores everything back online, admin recover (exempt), purge, the event log and admin-only access.
  - Fixed on the way: `KEY_ENCRYPTION_SECRET` in `.env.production` was hex (48 bytes) and the server would have refused to start. Replaced with base64 32 bytes before anything was encrypted.
- [x] **Phase 3 — Waiting animations + animated status pages** — done 2026-12-02 (same branch, uncommitted)
  - [x] `server/services/status-pages.js`: six animated inline-SVG pages (not found, not published yet, offline because the plan ended, archived, under review, removed). No scripts (works under strict CSP), light/dark via prefers-color-scheme, phone-first, `prefers-reduced-motion` stops all motion, `noindex`. Owner buttons point to Studio / Billing / Pricing.
  - [x] `sites.js` picks the right page: unknown → "Nothing here yet"; draft → "not published yet"; `lifecycle_unpublished_at` → "offline, renew to restore"; subdomain in `archived_artifacts` → "archived"; review/removed restyled (texts kept for moderation).
  - [x] App: `BrandLoader` / `PageLoader` (orbiting brand shapes + rotating status text) replaces blank `return null` screens (admin, AI, diagrams, secrets, settings, notes) and the plain spinners in diagram editor, shared diagram, diagram list and version history. Router `defaultPendingComponent` (after 300 ms) covers code-split page loads.
  - [x] `TopProgress`: thin gradient bar for route changes and any `/api` request taking more than 250 ms (`lib/activity.ts`; background polls can opt out with `x-biswa-quiet: 1`).
  - [x] AI generation shows `AiThinking` (sparkle, typing dots, stepping status: reading → planning → writing → polishing). Publish buttons show an animated rocket. 404 page has an animated planet.
  - Evidence: `npm run check` passed (50 unit tests incl. status-page escaping / no-script / reduced-motion checks, typecheck, build); `npm run test:e2e` **22/22**. The lifecycle scenario asserts the offline, archived and nothing-here pages by content.
  - Visual preview (private): https://claude.ai/artifact/LRmP5weaKFaNjzQmhdos3G (built from the real server code, since headless Chromium is unavailable on this host).
- [x] **Safety (2026-12-02, user rule: never delete production data):** the hourly expiry job now needs `LIFECYCLE_ENABLED=true`, and permanent purge also needs `LIFECYCLE_PURGE=true`. Both are off by default, because the dev `.env` points at the production DB and also says `NODE_ENV=production`, so a local `npm run dev` would otherwise have run it on real users. All schema changes stay additive. Unit test asserts both defaults are off; e2e 22/22 (test server opts in to purge).
- [x] **Phase 4 — Profile details + picture** — done 2026-12-02 (branch `phase4-profile`, pushed as 742e9f9)
  - [x] Optional details: about you (280), phone, company, location, website. `services/profile.js` trims, caps, strips control and bidi characters, normalises phone (7–15 digits, optional +) and website (http/https only, no credentials). Older clients that don't send a field never wipe it. Phone is returned only to its owner.
  - [x] Profile picture: crop dialog (drag + zoom, keyboard Esc, touch) renders 256×256 WebP/JPEG under 300 KB in the browser. Server accepts PNG/JPEG/WebP identified by bytes (SVG/GIF/HTML refused, declared type ignored), stores it in `user_avatars` (own table: user lookups stay small, no Cloudinary needed, doesn't count against image storage). Served with nosniff, a no-script CSP and versioned year-long caching. 30 changes per hour per account.
  - [x] `Avatar` component (picture, or coloured initials fallback) shown in the top nav and the studio sidebar, both linking to Settings.
  - [x] Schema changes are additive only (ADD COLUMN IF NOT EXISTS, new table).
  - Evidence: `npm run check` passed (54 unit tests incl. new `test/profile.test.js`, typecheck, build); `npm run test:e2e` **23/23**. The new profile scenario covers invalid website/phone refused, bidi stripped, details kept by older clients, SVG and spoofed type refused, 413 size limit, sign-in required, exact bytes served with safe headers, phone private, picture removal.
  - Fixed on the way: a phone like "(022) 2345 6789" was refused. Invisible characters in a regex are now written as `\u` escapes.
- [x] **Phase 5 — Pages** — done 2026-12-02 (branch `phase4-profile`, pushed as 742e9f9)
  - [x] Shared `LegalPage` layout: "In short" summary, section links (sticky on desktop, wrapping on phones), linkable numbered sections, links to the other policies.
  - [x] New: Terms of Service, Payment Terms, Shipping & Delivery (digital, instant activation), Contact. Rewritten: Refund (7-day full refund kept; removed the annual/prorated/cancel-to-period-end claims the product never had) and Privacy (profile details + private phone, contact messages, archive timeline, ZIP export, real cookie list `sid`/`ap`/`biswa-theme`, DPDP Act 2023 rights, grievance contact). About gains a company/contact section.
  - [x] Business details in one file, `frontend/src/lib/business.ts`. **Owner must fill in: legal name, postal address, phone, jurisdiction city (GSTIN and grievance officer if any).** Empty fields are hidden, never invented.
  - [x] Contact form: POST `/api/contact` (5/hour per IP, Turnstile when configured, hidden honeypot, topic list, 10–4000 chars, IP stored only as an HMAC hash, linked to the account when signed in); emails ADMIN_EMAIL; Admin → **Messages** inbox (new/handled/all, reply by email, reopen). `/admin?tab=messages` opens it directly. `?topic=refund` preselects a topic.
  - [x] Footer: Product + Legal columns (the old "Privacy" was dead text; the generic github.com link removed). Pricing: up-to-date expiry note and "By paying you agree to Terms, Payment Terms and Refund Policy" (Razorpay requirement).
  - [x] **Bug fixed:** renewing the same plan early discarded the remaining days (the reminder emails tell people to renew early). It now adds 30 days after the current end; a different plan still replaces from now. Unit-tested.
  - Note: `POST /api/subscriptions/cancel` still ends a plan immediately with no refund; no UI calls it. Policies say plans simply don't renew. Revisit if a cancel button is ever added.
  - Note: Privacy must be updated again when Phase 6 (visitor tracker) lands.
  - Evidence: `npm run check` passed (56 unit tests incl. contact validation and early renewal; typecheck; build); `npm run test:e2e` **24/24**. New scenario: contact saved, validation, honeypot not stored, IP hashed, signed-in link, admin-only inbox, mark handled, all 7 pages served.
- [x] **Phase 6 — Visitor tracker** — done 2026-12-02 (branch `phase4-profile`, pushed as 742e9f9)
  - [x] `services/analytics.js`: page views of published sites, notebooks and the main app (document loads only; CSS/JS/API not counted). In-memory queue → one multi-row INSERT every 5 s (or 250 visits), capped at 20 000 queued, flushed on shutdown; serving never waits on the DB.
  - [x] Stored per view: time, kind, host, path, IP, daily-rotating visitor hash (HMAC of day+IP+UA, so no cross-day tracking), country/region/city, browser, OS, device, bot + bot name (25 families incl. Google, Bing, GPTBot, ClaudeBot, Perplexity, social previews, uptime monitors, curl/python, headless browsers), referrer host + path (query dropped), utm_source.
  - [x] Location with no external lookups: Cloudflare headers (`cf-ipcountry`; city/region with the free "Add visitor location headers" transform), else a local MMDB file via `GEOIP_DB_PATH` (`maxmind` 5.0.9, pinned; 5.1.1 was a day old).
  - [x] Privacy: Do Not Track / GPC visits stored without IP. Raw IPs cleared after 90 days when `ANALYTICS_IP_SCRUB=true` (opt-in, live server only). Privacy Policy has a new "Visitors to published sites" section.
  - [x] Admin → **Visitors**: date presets and range (IST, max 366 days), site / kind / bots (hide, include, only) / country filters; totals (views, daily visitors, countries, bot share), daily chart, top countries, cities, referrers, sites, pages, browsers, OS, devices, bots, campaigns; recent visits with IP and "load more"; CSV export (100 000 rows, formula-injection safe, UTF-8 BOM for Excel).
  - [x] Creators: "N views" pill on published cards → 30-day chart. Totals only, own artifacts only, bots excluded.
  - Evidence: `npm run check` passed (62 unit tests incl. new `test/analytics.test.js`: UA/bot parsing, location headers, Tor, referrer stripping, daily hash, filter parameterisation, CSV safety; typecheck; build); `npm run test:e2e` **25/25**. New scenario: real requests with Cloudflare headers → admin summary/recent/CSV correct, assets not counted, DNT without IP, Googlebot hidden by default, creators get totals only, other users and non-admins refused.
  - Note: like the existing report and password-gate code, the client IP comes from `cf-connecting-ip`. If the origin server can be reached without Cloudflare, IPs and countries can be spoofed: lock the origin to Cloudflare's IP ranges (or use a Cloudflare Tunnel).
- [x] **Phase 7 — Secret Proxy** — done 2026-12-02 (branch `phase4-profile`, pushed as 742e9f9)
  - [x] Published sites call `/__proxy/<name>/<path>` on their own subdomain; the server adds the owner's encrypted secret (header with a `{{secret}}` template, or a query parameter) and forwards to the configured https API. `services/secret-proxy.js` + `routes/proxy.js`, tables `secret_proxy_routes` / `secret_proxy_usage`.
  - [x] SSRF-safe: https:443 public hosts only; DNS answers checked and pinned through a custom lookup (no rebinding); private, loopback, link-local, CGNAT, metadata, NAT64 and IPv4-mapped addresses refused; never the platform's own domain. Path can't leave the base (`..`, `%2e`, `%2f`, backslash refused); visitors can't override the key parameter; only 5 safe request headers forwarded (no cookies/auth); no redirects followed; 1 MB up / 5 MB down / 15 s; responses `no-store`, sandboxed, can't set cookies; echoed keys redacted.
  - [x] Abuse limits: browser calls only from the site itself (plus owner-listed https origins with CORS); per-visitor per-minute limit; per-proxy daily cap clamped to the plan (Free 1 proxy × 200/day … Business 100 × 100 000); routes beyond a downgraded plan pause. Usage (calls, errors, blocked) counted in memory and written every 10 s.
  - [x] Editor → **Secrets** panel (owner only): how-it-works sheet with copy-ready code, presets (Bearer, X-API-Key, ?key=, OpenAI, Gemini, OpenWeather), create/edit/pause/delete, usage, built-in **Test**. Docs: `docs/DEVELOPERS.md` "Secret Proxy" and a section on the in-app /developers page. Privacy lists proxied APIs as recipients.
  - [x] MCP: read-only `list_secret_proxies` (`artifacts:read`) plus AI instructions never to put keys in code. Creating or changing proxies is deliberately not exposed to API tokens/MCP (it could point a key at an attacker's server); e2e proves 403.
  - [x] Proxy settings survive archiving (no FK to artifacts); removed when the owner deletes the artifact or its archive is purged.
  - Evidence: `npm run check` passed (71 unit tests incl. new `test/secret-proxy.test.js` driving real forwarding through a local server: address rules, rebinding-safe lookup, upstream/route validation, path escape, header filtering, set-cookie stripped, echo redaction, query injection, method allow-list, redirect refusal, size caps, per-minute limit); `npm run test:e2e` **26/26** (owner-only, plan limit 402, other users' secrets refused, origin/cross-site/method/path/rate checks, pause, cap clamped, owner Test, API token can list but not create/change/test, cleanup on delete). Live check on the test server against a public echo API: key delivered as `Authorization`, echoed key shown as `Bearer [redacted]`, visitor cookie not forwarded.
  - Bugs caught by the tests: Node's `BlockList` with `::ffff:0:0/96` blocked every IPv4 address; secrets are stored as JSON and must be parsed before decrypting.
- [x] **Phase 8 — Neronote** — done 2026-12-02 (branch `phase8-notes`, pushed as 410dba8)
  - [x] Renamed in the interface (sidebar, page, homepage, pricing, sign-in consent); `/notes` URLs and `/api/notes/*` unchanged so links and connectors keep working.
  - [x] Sharing with Can view / Can comment / Can edit roles (`notebook_members`), owner-only invite/role/remove/publish/URL/delete, members can leave, invite email (best effort), plan collaborator limit per notebook (402 with Team Seat upsell). Strangers get 404.
  - [x] Comments (`notebook_comments`): quote the selected text, one-level replies, edit own, resolve (author/editor/owner), owner moderation, 20/minute per person, refreshed every 20 s.
  - [x] "Shared with me" list (works without your own workspace); `?shared=<id>` deep link from the email; viewers and commenters get a read-only page; editors can't change the URL.
  - [x] Concurrent editing: revisions still guard saves (409 on stale); open copies poll `/head` every 15 s and refresh when clean, or warn who saved when there are unsaved edits. `notebooks.updated_by` records the last editor.
  - [x] MCP: `list_shared_notebooks`, `list_notebook_comments`, `add_notebook_comment`; AI instructions explain roles. Member management is not available to tokens.
  - [x] Schema additive only (one column, two tables).
  - Evidence: `npm run check` (71 unit, typecheck, build) passes; `npm run test:e2e` **27/27** incl. the new sharing scenario (roles, limit 402, emails only to the owner, 404 for strangers, editor can't change URL, stale save 409, `head` shows last editor, owner-only publish/delete, comment rules, leave/remove, token can comment but not manage members, cleanup on delete).
  - Not done: live (keystroke-level) co-editing; it's save-based with automatic refresh.
- [x] **Phase 8B — Neronote page design, presenting, floating note** — done 2026-12-02 (branch `phase8-notes`)
  - [x] **Friendlier layout:** the page sits in the middle like a sheet of paper (narrow / normal / wide / full); notebook list is a collapsible side panel (remembered; closes itself on phones after picking); one slim sticky toolbar (mode, save state, Share, Comments, Style, Present, Pop out, More); focus mode and fullscreen show only the page. No horizontal scroll at 360 px (checked).
  - [x] **"AFFiNE" removed from the interface:** modes are "Rich", "Markdown", "Preview"; loading text says "Loading the editor…". Open-source credit (BlockSuite / AFFiNE theme, MPL-2.0; Lucide) added to About.
  - [x] **Page style per notebook** (`notebooks.page_style` JSONB, additive): page colour (10 presets + custom; text colour chosen automatically to reach WCAG AA, falling back to black/white for mid tones), background image from your own image library (upload from the panel; counts toward image storage) with opacity 0–100 %, fit cover/fit/tile, blur 0–20 px; paper plain/lined/grid/dots. Owners and editors change it, viewers see it. "Use this style on the published page" copies it to `live_style` on Publish; the public page renders it as script-free CSS. Shared rules in `shared/page-style.mjs`; the server always takes image URLs from the `images` table.
  - [x] **Templates:** New notebook dialog with Blank, Meeting notes, Project plan, Lesson plan, Journal, Weekly planner, Checklist (text + page style, previews). "Save as template" in the Style panel (`notebook_templates`, private, max 50; someone else's background image is dropped). MCP `create_notebook` accepts `template`.
  - [x] **Fullscreen:** More → Fullscreen or `F` (Fullscreen API), `Esc` to leave; also `Ctrl/Cmd+S` saves.
  - [x] **Present mode:** slides split at every `---` and before each top-level heading (H1, else H2); code fences never split. 16:9 stage, large type scaled to the slide, page style kept. Arrows / Page Up-Down (clickers) / space / swipe; presenter bar with slide count and a pausable timer; auto-hides when the mouse rests.
  - [x] **Presenting in Teams, Google Meet or Zoom:** "Present in a new window" opens a clean "Neronote – Presenting" popup to pick in the meeting's share-window option; in-app guide with steps for all three. In-meeting store apps not built (need Zoom/Meet/Teams approval).
  - [x] **Draw while presenting:** pen (stylus pressure), highlighter, laser pointer, eraser, 7 colours, undo, clear; mouse, touch and stylus; per slide; temporary by default; "Save drawing to notebook" uploads a PNG and appends `![Drawing, slide N](url)`. Markdown renderer now supports https-only images (also on public pages).
  - [x] **Floating mini note:** Pop out saves first, then the note floats in a draggable, corner-resizable, minimisable window that docks when released near a corner and stays open while moving around the studio; editing follows the role with autosave and revision checks. "Float above other apps" uses Document Picture-in-Picture (Chrome/Edge) so it stays on top of Teams/Zoom; other browsers keep the in-app window. The main page shows "Bring it back" and reloads the note when the mini note closes.
  - [x] Tests: new `test/page-style.test.js` (style validation incl. ranges and unsafe URLs, AA contrast for every preset, CSS injection, templates, slide splitting, Markdown images); new e2e scenario "neronote page design" (template create, validation, own images only + DB-sourced URL, editor keeps owner's image, viewer 403 / stranger 404 / API token refused, published page styled only when asked, private templates incl. use/delete by others refused).
  - Evidence: `npm run check` passed (77 unit tests, typecheck, build); `npm run test:e2e` **28/28** on the disposable PostgreSQL (`biswa-e2e-verify`), test server started from an empty folder (no `.env`). Headless Chromium now runs here using locally extracted libraries (no system change): walked through Markdown/Rich on light and dark page colours, Style panel, templates dialog, present mode with drawing and the meeting guide, mini note across client-side navigation (edits saved and shown in the main editor), phone at 360 px; no page errors.
  - Bug caught in the browser: in the Rich editor, text on a dark page colour stayed dark because BlockSuite sets its colour variables on each block; overridden at block level.
  - Decisions on the open questions: slides split at top headings **and** `---`; drawings are **not** saved unless you click "Save drawing to notebook".
  - Not checked: Firefox and Safari (only Chromium is available on this host), real Teams/Meet/Zoom window sharing, Document PiP in a real Chrome window (headless can't open it).
- [x] **Phase 9 — Help Center** (2026-12-02): public `/help/connect-ai`, linked from the footer, the Connect panel ("Need help?") and AI Settings.
  - [x] Guides for Claude (web/desktop), Claude Code (copyable `claude mcp add` command), ChatGPT and other MCP apps, showing this site's connector URL; warns when the site isn't HTTPS.
  - [x] "Test my connection": browser checks (sign-in discovery, `/mcp` answers 401 with `resource_metadata`) plus, when signed in, `GET /api/help/check` (email verified, HTTPS, each connected app with last use, missing write/publish permissions, full plan limits), each with a plain fix.
  - [x] Troubleshooting FAQ (9 items, deep-linkable by `#id`), copy-ready connection-check prompt, system prompt (the AI instructions) and 5 starter prompts with "Open in Claude / ChatGPT" links.
  - [x] "Still stuck?" form → contact inbox under the new topic "Connecting an AI assistant", with the test results attached (no tokens or secrets).
  - [x] MCP `get_help` tool (public, read-only, available to every connection whatever its scopes; GET tool args now pass as query parameters on hosted and stdio MCP). Content lives in one place: `server/services/help-content.js`.
  - [x] **Sign in with OpenRouter** (OAuth PKCE S256): `POST /api/ai/openrouter/start` stores a hashed one-time state + verifier per user (10 min, table `openrouter_oauth`), `/ai/openrouter/callback` page → `POST /api/ai/openrouter/finish` (same user, single use, cookie session only) swaps the code for the user's own key, verifies it via `GET /api/v1/key` and stores it encrypted like other keys. OpenRouter is also a normal paste-a-key provider. Privacy and Terms pages list it.
  - [x] Tests: e2e scenario "help center" (public content, 401 when signed out, checks before/after connecting an app, `get_help` over MCP with a read-only connection, OpenRouter start URL/S256/state format, another user can't finish someone's sign-in, API tokens refused).
  - Evidence: `npm run check` passed (77 unit tests, typecheck, build); `npm run test:e2e` **29/29** on the disposable `biswa_verify` database; headless Chromium screenshots of the help page (signed out, signed in with the check run, 390 px phone) and AI Settings, no page errors.
  - CI fixed the same day: the e2e step now sets `E2E_WEBHOOK_SECRET`/`RAZORPAY_WEBHOOK_SECRET` and `LIFECYCLE_PURGE=true` on the throwaway CI database (CI had failed since phases 4–7); run on `main` is green.
  - Note for local runs: start the test server with `GMAIL_USER=` and `GMAIL_APP_PASSWORD=` set empty, otherwise it reads the dev `.env` and tries to send real email (Gmail then rate-limits and the lifecycle test fails).
  - Not checked: a real OpenRouter sign-in (needs an OpenRouter account and a public callback URL); the code exchange follows OpenRouter's published PKCE docs.
- [x] **Production deploy of Phases 1–9** — done 2026-12-02 (commit `0a504b2` live on biswa.io)
  - Server: AWS EC2 `biswa-artifacts-vm` (ap-southeast-2, Ubuntu 24.04 ARM64, 1.8 GB), user `ubuntu`, key `~/Key/biswa-aws-key.pem`. App runs as user `biswas`.
  - Before: commit `62e0c48` (Oct 14) + uncommitted Groq hotfixes, started by hand with `node server/index.js` on 0.0.0.0:3000. That folder (`/home/biswas/Project/Biswa-Artifact`) is kept untouched for rollback.
  - Now: release folders `/home/biswas/Project/releases/<sha>`, symlink `/home/biswas/Project/current`, systemd `biswa.service` (enabled, Restart=always, 127.0.0.1:3001, HOST/PORT set in the unit). Caddy → 127.0.0.1:3001 (old Caddyfile saved as `/etc/caddy/Caddyfile.bak-pre-0a504b2`).
  - `.env` = the server's original one (original `KEY_ENCRYPTION_SECRET` and live DB; local `.env.production` has a DIFFERENT DB and key — do not use it) + Razorpay live keys and webhook secret appended. Lifecycle/purge/IP-scrub stay off.
  - Backup before deploy: `~/biswa-backups/biswa-prod-2026-12-02-2017-pre-deploy.dump` (pg_dump 18, test-restored: 5 users, 42 artifacts). No data lost: the 23 old tables kept their row counts, 31 new tables added. Three published sites served byte-identical by old and new builds.
  - Checked: healthz, home, pricing, billing, help, OAuth metadata over public HTTPS; unsigned webhook → 400; no errors in the log.
  - Frontend is built locally (server has little RAM); `npm ci --omit=dev` on the server.
  - Rollback: point Caddy back (`.bak` file) or repoint `current` to an older release and `systemctl restart biswa`; DB restore only if data must be reverted.
  - **Owner to do:** add the Razorpay webhook (`https://biswa.io/api/subscriptions/webhook`, events payment.captured/failed, refund.processed, secret in `~/Key/razorpay.env`); rotate the Razorpay key (pasted in chat), the GitHub token in the old folder's git remote, and the Cloudflare token in the Caddyfile; one real ₹10 test purchase; consider `COOKIE_SECURE=true`.
- [x] **Database moved to a new Neon database + Developers fix + Secrets guide** — done 2026-12-02 (live on biswa.io)
  - New DB: Neon `ep-flat-paper-biv4ufcc` (ap-southeast-1, PG 18.7). Server `.env` now has `DATABASE_URL` (direct) and `DATABASE_URL_POOLED` (pooler); previous `.env` saved as `.env.bak-olddb-*` in the release folder. Private copy: `~/Key/neon-new.env`.
  - Cutover: app stopped (~2 min), `pg_dump` → `~/biswa-backups/biswa-prod-2026-12-02-2148-cutover.dump`, `pg_restore --single-transaction --exit-on-error` into the empty new DB; exact `count(*)` of all 54 tables identical (367 rows); app restarted, 6 connections on the new DB, published sites 200.
  - **Old DB kept, nothing deleted.** Owner's choice: the local Docker container `lab-app` (biswasailabs.com, `~/Artifacts/Lab`) still uses the OLD DB, so its data now drifts from biswa.io. The local dev `.env` also still points at the OLD DB.
  - Note: the old DB was already in Singapore, so the move doesn't change speed; the slowness is the app server in Sydney (see speed plan below).
  - `/developers` crashed for everyone ("Something went wrong"): `get_help` (Phase 9) has `scope: null` and the page called `scope.split`. Fixed in `frontend/src/routes/developers.tsx` (scope-less tools grouped as "public"). `/developer`, `/developer/*`, `/docs`, `/api-docs` → 301 `/developers` (`server/app.js`).
  - Secrets page: new guide `frontend/src/components/secrets/SecretsGuide.tsx` (below the list): never put keys in HTML/CSS/JS, 4-step Secret Proxy setup with HTML+JS example, POST/Bearer example, "environment variables" for non-secret settings (`ENV` object in script.js, `:root` CSS variables, `data-*` attributes), where-does-what-go table, FAQ + error codes.
  - Checked: typecheck; headless Chromium on 12 public pages (local build and live) with no errors; Secrets page at 390 px and 1280 px with no sideways scroll. Releases on server: `0a504b2` → `0a504b2-devfix` → `0a504b2-secrets-guide` (current).
  - **Not committed yet** (local changes: developers.tsx, app.js, secrets.tsx, SecretsGuide.tsx, mixed with the unfinished notifications work).
- [ ] **Speed plan (approved order pending):** (A) move EC2 app server Sydney → Singapore next to the DB (biggest win); (B) `immutable` 1-year cache for hashed `/assets`; (C) Cloudflare Tiered Cache + `/assets/*` cache rule (owner, dashboard); (D) self-host fonts; (E) preload route chunks; (F) 60 s edge cache for public APIs (plans, add-ons, library). Measured: app 1–2 ms on the server, 0.35–1.1 s through Cloudflare from India, uncached chunks up to 1.8–3.9 s.
- [x] **Session summary — 2026-12-02/03 (deploy session)**
  - Deployed Phases 1–9 to biswa.io (EC2 Sydney, systemd `biswa.service`, release folders + `current` symlink, Caddy → 127.0.0.1:3001). Backups in `~/biswa-backups/`.
  - Razorpay live keys + generated webhook secret in `~/Key/razorpay.env` and the server `.env`; key check OK (read-only). Webhook URL `https://biswa.io/api/subscriptions/webhook`. Real ₹10 test purchase still to do.
  - Moved the live DB to the new Neon DB `ep-flat-paper-biv4ufcc` (exact row counts verified, old DB kept; `lab-app` + local `.env` still on the old DB).
  - Fixed `/developers` crash + `/developer` redirect; added Secrets page guide (secrets via Secret Proxy, "environment variables" in script.js / style.css / HTML).
  - Library analysed: live site has 0 posts; master prompt for AI-written posts (structured JSON) saved in `docs/LIBRARY-PROMPT.md`.
  - Admin → Library: **Paste JSON from AI** (`frontend/src/components/LibraryImport.tsx`): accepts the AI answer with ``` fences or text around it, one object or an array; maps aliases (body/content/markdown, tags as text, Capitalised category); 1 post fills the form for review, several → "Save N as drafts" with a per-post result (e.g. slug in use). Always saved as a draft (`published:false`), whatever the JSON says. Browser-tested (single, multi + slug conflict, invalid JSON); live as release `0a504b2-library-import`.
  - 2026-12-03 fix: a post whose Markdown had its own ``` code blocks gave "No JSON found" (the parser took an inner fence for the wrapper). Now only a fence on its own line counts as the wrapper; 7 paste shapes tested. Live as release `0a504b2-library-import2`. Sample file: `docs/library-samples/interactive-resume.json`.
  - 2026-12-03 **Library content**: 6 published posts with matching animated live demos — guides `publish-your-first-artifact-step-by-step`, `secret-proxy-step-by-step`; tutorials `typing-text-animation`, `reveal-on-scroll-animation`, `animated-number-counters`, `animated-loading-screen`. Demos are ONE artifact "Library demos" (owner biswas, id 7dbe3adf-…) published at `https://library-demos.biswa.io/<page>.html` (uses 1 live-site slot: 26/31); compact layout when framed. Source + posts in `docs/library-samples/` (`build-posts.mjs` → `animations-and-guides.json`, `demos/`). Inserted with `ON CONFLICT (slug) DO NOTHING` (additive only). Verified: every tutorial's code run on its own in Chromium; all 6 post pages + embedded demos load on the live site.
  - 2026-12-03 **Ideas post + light demos**: demos restyled to the biswa.io light theme (Inter / Space Grotesk / JetBrains Mono, accent #685CFF) with custom SVG icons and a phone layout; new page `ideas.html`: 12 problem → solution animated cards in 3 tabs (Students & teachers 1–4, Working professionals 5–9, Small businesses & teams 10–12), autoplay while visible, flip button, tab hash `#students` / `#professionals` / `#business`. New published post `problems-to-solutions-12-ideas` (category `ideas`, demo `https://library-demos.biswa.io/ideas.html`); source `docs/library-samples/ideas-post.mjs` → `ideas-post.json`. Before the insert: read-only backup `~/biswa-backups/biswa-prod-2026-12-03-2012-library_posts.dump` (checked with pg_restore --list); insert with `ON CONFLICT (slug) DO NOTHING`; 6 → 7 posts, none changed. Verified: all 10 live files byte-match the source; no errors or horizontal overflow at 390 px and 1240 px; post + embedded demo load on desktop and phone.
  - 2026-12-03 **Library ideas explorer + new gallery** (release `0a504b2-gallery-ideas`, frontend only; previous release kept for rollback): Library page now opens with a native "Start here: Publish your first artifact" walkthrough and the 12 problem → solution cards in tabs (All 12 · Students & teachers 4 · Working professionals 5 · Small businesses & teams 3). Each card animates its problem/solution; "Step by step" opens a player (problem → 3 solution steps, custom animated SVG per step, example, Uses, Back/Play/Next, arrow keys). Code: `frontend/src/lib/ideas.ts`, `components/ideas/` (IdeaScene, IdeasExplorer, ideas.css). Gallery: the 11 old sample artifacts were replaced by 12 working demo artifacts (City Pulse with live Open-Meteo data + sample fallback, Site Survey Command, Build Your Network, Sorting Race, Gravity Playground, Sound Painter, Journey of an Email, A Day in a Smart City, Pitch in Five Slides, Inside a Control Room, The Living Resume, The IP Address Field Guide) with custom SVG covers that move on hover, Play/Explore/Read labels and equal-size cards; Sorting Race is featured above the /explore grid. Streaming line "Ideas are meant to be experienced, not just explained!" under "Every artifact, one gallery." on the homepage and /explore. Old gallery files (ArtifactVisual, ArtifactArtwork, StoryExperience, stories.ts, imported-stories.json) removed from the working tree, copy in `~/biswa-backups/old-gallery-2026-12-03/`. No DB writes. Verified in Chromium at 390 px and 1280 px (local build and live): no page errors, no horizontal overflow; race, network check, subnet calculator, quiz, resume filter, poll and control-room flow tested.
  - 2026-12-03 committed all deployed frontend work (Library import fix, secrets guide, developers redirect, ideas explorer, new gallery, docs/library-samples) on branch `library-ideas-gallery`; the unfinished notifications work (server/*, web-push in package.json) is still uncommitted on purpose.
  - **Open:** merge `library-ideas-gallery` into main; speed plan (move EC2 to Singapore first); adding the 5 seed posts as drafts; rotate the Razorpay key, the new DB password, the GitHub token on the server and the Cloudflare token in the Caddyfile; set `COOKIE_SECURE=true`; fill `frontend/src/lib/business.ts`.
- [ ] **Phase 10 — PWA** + full mobile pass (360/390 px)
- [ ] **Extras:** coupons, account deletion + data export, admin audit log, cookie notice


## STATUS — 2026-12-01 (final) — read this first

**All requested code work is complete.** What is still unchecked needs the
owner: one product decision (onboarding survey, under "Pending — needs a
decision"), or **BLOCKED** items that need the original encryption key, real
service credentials, or the real domain/clients.
Older sections further down are kept as history; every one of their checkboxes
has been reconciled against code and test evidence (ticked, or marked BLOCKED).

### Verification evidence (final run)

| Check | Result |
|---|---|
| `node scripts/check-syntax.js` (server, scripts, tests, shared) | passed |
| `npm test` — unit/regression (mocked DB) | **39 passed**, 0 failed |
| `npm run test:e2e` — live server + real PostgreSQL 16 (`biswa_verify`) | **20/20 passed** |
| `npm --prefix frontend run typecheck` / `build` | passed |
| Schema migration on empty DB and re-run on existing DB | clean, additive only |
| Headless Chromium (desktop 1440px + phone 390px) | studio, pricing, settings, notes, AFFiNE editor (light/dark), editor autosave, preview page links, OAuth consent, diagram exports — no console errors |
| `npm audit --omit=dev` (server) | 0 vulnerabilities |
| `git diff --check` | clean |

End-to-end scenarios: health/session; free-plan quotas, artifact-size rule and
paid-only password sharing; draft vs live publishing and version restore; paid
plan unlock + password gate; CSRF block from artifact subdomains; collaborator
roles, email privacy and collaborator cap; notes privacy, Markdown snapshot, CSP,
revision conflicts and shared namespace; API token scopes/revocation; Secret
Keeper validation; email change re-verification; session revocation on password
change; admin moderation with quota; OAuth (consent, PKCE, single-use codes,
refresh rotation, scopes); diagrams (quota, watermark, privacy, editor page);
library (admin authoring, drafts hidden).

### Completed 2026-12-02 (round 3) — homepage, Library knowledge base, plan comparison

- **New homepage:** animated product hero (code editor typing into a live
  preview, a diagram wiring itself, an AI assistant reply; reduced-motion aware),
  feature sections for Artifacts / Notes / Diagrams with their own
  illustrations, "Works with Claude & ChatGPT" band with a mock conversation,
  creations gallery, Library preview with category art, pricing teaser (live
  plan data), Secret Keeper teaser and a developer band. Old sections
  (UseCases, Capabilities, Studio, Publishing, AboutBlock, 3D Hero) are no
  longer on the page; their component files are kept.
- **Library → knowledge base:** categories (guide, tutorial, integration,
  ideas, news) with counts, search, tag filters (`/library?tag=…`), featured
  post, reading time, custom SVG category banners, related posts. Posts can be
  **Markdown** (shared safe renderer, code blocks with copy buttons) or HTML
  (sandboxed iframe, now allowing forms), and can embed a **live demo** artifact.
  Admin editor gained category / format / demo-link fields and a Markdown preview.
  New columns `library_posts.category`, `content_format`, `demo_url` (additive).
- **Bug fixed:** the article route was nested under the Library list page with
  no `<Outlet/>`, so `/library/<slug>` did not render the article. Route moved
  to `library_.$slug.tsx` (same URL).
- **Example content** — `npm run seed:library -- --owner <admin>` (idempotent):
  "Save form responses to Google Sheets (no backend)" tutorial with the Apps
  Script, form code, deploy steps, honeypot and security tips; the live
  `sheet-form` demo artifact (works in demo mode until a SCRIPT_URL is set);
  "12 things to build with a Google Sheet backend"; "Connect Claude or ChatGPT";
  "Publish your first artifact"; "Draw and share a network diagram".
- **Pricing:** full side-by-side plan comparison table (every quota and plan
  rule, plus diagram share links, PDF export, watermark-free exports, AI
  connections and API tokens); sticky first column, scrolls on phones.
- Evidence: `npm test` 39 passed; `npm run test:e2e` 20/20 passed (library
  scenario extended for categories, Markdown, related posts, search and
  validation); headless Chromium desktop + mobile: homepage (after animations),
  Library index, tutorial article with the embedded live demo form submitted in
  demo mode, pricing comparison — no console errors. Seeded and running on the
  demo instance.

### Pending — needs a decision from the owner

- [ ] **Onboarding survey** (first-run "what are you building?" → right
  template). Needs a small answers table and a decision on what to learn from it
  (e.g. goal, role/use, how they heard about Biswa) and whether answers are used
  only for personalisation or also for analytics.

### Completed 2026-12-02 (round 2) — MCP test report fixes, sign-in link, new diagram editor

Fixes from the user's live MCP test report:
- `update_artifact` without `name` renamed the artifact to "Untitled"; also
  found that omitted `css`/`js` were wiped. All three now keep their current
  value when omitted.
- Page validation errors are precise (`pages[1].n must match ^[a-z0-9-]{1,40}\.html$ (got "About Page.HTML")`,
  duplicate names, missing `index.html`); the editor blocks renaming index.html.
- `create_artifact` lists allowed types (enum `web|doc|slide`); type is
  validated before the quota check; `__proto__`-style types no longer 500.
- Diagram data: strict version-2 schema (`server/services/diagram-schema.js`,
  catalogue `shared/diagram-catalog.json`): 12 shapes, 30 icons, styles,
  arrows, routing, hex colours, limits; unknown values rejected with the exact
  field and allowed list; legacy diagrams converted. MCP tool docs list them.
- jsPDF no longer loaded from cdnjs: bundled `jspdf@4.2.1`, lazy-loaded.

Easy MCP sign-in (sign-in link, token captured automatically):
- OAuth device flow (RFC 8628): `/oauth/device_authorization`, device-code
  grant, `/device` approval page with permission picker, built-in public
  client `biswa-cli`, single-use codes, `slow_down` handling.
- Local adapter `scripts/mcp-server.js`: without a token it exposes
  `sign_in`/`check_sign_in`; the link is approved in the browser and the token
  is captured, saved (`~/.config/biswa/credentials.json`, mode 600),
  refreshed, and `notifications/tools/list_changed` is sent. CLI:
  `login | status | logout`. Verified live against the demo server.
- Settings → Connect panel: new "Other apps" tab with the local config.

Diagram editor rebuilt (old server-rendered CCTV editor removed;
`/diagrams/:id/editor` now 301-redirects to `/diagram/:id`):
- In-app React editor: pan/zoom, grid, snap, palette search, drag-and-drop,
  port-drag connections, resize, multi-select (Shift / box), align, inline
  label editing, properties for nodes (shape, icon, size, colours, IP/model/
  link/notes) and links (label, style, arrows, routing, colour, reverse),
  undo/redo (100), copy/paste/duplicate, keyboard shortcuts, 4 templates,
  autosave with status, JSON import, responsive panels.
- Exports: PDF, PNG (2×), SVG, JSON — all drawn by the same SVG renderer.
- Sharing: public read-only link (off by default), allow-downloads toggle,
  embed code; viewer at `/d/:shareId` with pan/zoom; private notes and owner
  identity never exposed; disabling the link revokes it.
- Free plan: watermark on canvas, exports and shared views (server-decided).
- Dropped: the old editor's CCTV bandwidth/PoE calculator (camera/NVR icons
  remain).

Evidence: `npm test` **39 passed**; `npm run test:e2e` **20/20 passed** (adds
report fixes, diagram sharing + watermark, device sign-in); headless Chromium:
template apply, drag-connect, autosave, PDF/PNG/SVG/JSON downloads, share
toggle + public view, device page, free-plan watermark (also inside the SVG
export), mobile layout — no console errors.

### Completed 2026-12-02 — AI connectors, developer docs, isolation, animated cards

- **Hosted MCP server** `POST /mcp` (Streamable HTTP, protocol 2025-06-18 with
  2025-03-26/2024-11-05 fallback, stateless JSON). Claude (web/desktop/Code)
  and ChatGPT connect by pasting one URL. Tools: artifacts, notebooks,
  workspace, **diagrams** (new) and usage — 23 tools, each bound to one scope.
  Tool calls are dispatched in-process to the normal REST routes with the
  caller's token (`services/internal-request.js`), so ownership, quotas, plan
  rules and revision checks are enforced in exactly one place.
- **OAuth 2.1 for connectors:** RFC 9728 protected-resource metadata, RFC 8414
  metadata, RFC 7591 dynamic client registration (`oauth_clients` table),
  PKCE mandatory for public clients, user-selectable permissions on the consent
  screen (publish off by default; self-registered apps flagged with their
  return host), connected-apps API (`/api/connections`) with instant disconnect.
- **Single source of truth:** `integration-schema.js` now drives the OpenAPI
  schema, MCP tools, stdio adapter, developer docs and the **API-token
  allowlist** (derived from the tool list — tokens can reach nothing else).
  New scopes `diagrams:read`/`diagrams:write`.
- **AI instructions** (read-before-write, revision handling, confirm before
  publish/delete, respect limits, never ask for secrets) sent as MCP
  `instructions`, in OpenAPI, and shown on the developer page.
- **Developer docs:** in-app `/developers` (live catalogue from
  `GET /api/integration`; nav + footer links) and `docs/DEVELOPERS.md`
  (generated tool table).
- **Settings → Connect Claude & ChatGPT** panel: MCP URL + copy, per-assistant
  steps, connected apps with permissions, last use and Disconnect.
- **Isolation verified:** new e2e scenario — a second user attempts 25
  cookie/API operations and 8 MCP tool calls on another user's artifact,
  notebook, diagram, secret, versions, AI history, comments, collaborators and
  transfer: all refused (403/404); lists never show foreign items; victim data
  verified unchanged.
- **Animated artifact cards:** custom SVG thumbnail per artifact (4 layouts,
  palette from id, draw-in lines, floating shapes with hover parallax, blinking
  caret, pulsing LIVE / edited pill, dashed outline for drafts;
  prefers-reduced-motion respected).
- **Bug fixed:** published-site links were hard-coded to `*.biswa.io`; now use
  the configured domain/protocol/port (`frontend/src/lib/site.ts`).
- Evidence: `npm test` **40 passed**; `npm run test:e2e` **17/17 passed**
  (adds MCP connector flow and isolation scenarios); typecheck/build passed;
  headless Chromium checks of cards (desktop/mobile/hover), connect panel,
  developer page and consent screen with no console errors; server
  `npm audit` 0 vulnerabilities.
- Still BLOCKED (needs public HTTPS domain): connecting a real Claude.ai /
  ChatGPT connector to the hosted MCP URL. Both require the server to be
  reachable from the internet over HTTPS.

### Completed in the final pass (this request)

- **AFFiNE editor integrated** (embedded BlockSuite 0.19.5, the last release with
  the embeddable presets API): Rich (AFFiNE) / Markdown / Preview tabs in Notes.
  Notebooks stay stored as Markdown (lossless for headings, lists, to-dos,
  quotes, code, links), so API/MCP/public pages need no change and existing
  notes need no migration. Lazy-loaded 6 MB chunk with fallback to Markdown;
  follows light/dark theme. Fixed two upstream problems: `@blocksuite/icons`
  override to 2.1.75 (published range is broken) and a Vite plugin that scopes
  BlockSuite's leaked global `input {}` CSS. Decision taken: embedded editor,
  notebooks private by default (as previously assumed; no reply received).
- **OAuth 2.0** for hosted clients (ChatGPT GPT Actions): consent page,
  authorization code + PKCE S256, single-use 5-minute codes, rotating refresh
  tokens, operator-registered clients (`OAUTH_CLIENTS`), RFC 8414 metadata,
  OpenAPI `oauth2` scheme. Issued tokens are ordinary scoped tokens; one per
  user per client; excluded from the plan's API-token count; revocable in Settings.
- **Diagram editor bug fixed:** any camera → switch → NVR diagram froze the tab
  (infinite loop in the bandwidth calculator). Regression test added (fails
  without the fix). JSON/SVG/PNG/PDF exports and watermark verified in Chromium.
- Login honours `?next=` (same-site paths only) — fixes the diagram-editor and
  OAuth sign-in redirects. Editor preview links to other pages now switch pages.
- `nodemailer` 6 → 10.6.2 (high-severity advisory; Gmail transport verified).
  Non-breaking `npm audit fix` applied to the frontend.
- Expected 4xx errors are no longer logged as "unhandled error".
- Docs: new `docs/DEPLOYMENT.md` (key restoration, backup, staging rehearsal,
  deploy, verification, rollback); rewritten `ARCHITECTURE.md`; README,
  `docs/NOTES.md`, `docs/AI-INTEGRATION.md`, `.env.example` updated; CI runs
  the e2e suite (with OAuth) against a PostgreSQL service.

### Completed in the earlier pass (same day)

Security (email-change admin takeover, session versioning, CSRF guard, report
Turnstile/escaping, subdomain hyphens, headers); plan quotas fixed and plan rules
added (artifact size, collaborators, notebooks, API tokens, AI/day, password
sharing, watermark); editor autosave/save-before-publish; transactional
collaboration; admin approve/restore quota; Secret Keeper validation;
`/subdomain-check` namespace; account-deletion storage cleanup; Markdown notes;
custom SVG UI kit; studio/mobile overlap fixes; healthz, graceful shutdown,
Docker non-root + healthcheck.

### BLOCKED — needs the operator (cannot be done from this machine)

- [ ] **BLOCKED — secret:** restore the ORIGINAL `KEY_ENCRYPTION_SECRET` (not in
  the local `.env`). Without it, stored AI keys and Secret Keeper values cannot be
  decrypted. Procedure and check command: `docs/DEPLOYMENT.md` §1.
- [ ] **BLOCKED — credentials:** live checks of Gmail delivery, R2
  upload/confirm/download/delete (no R2 keys in `.env`), Cloudinary upload/delete,
  Razorpay test-mode checkout + webhook + recovery, Gemini/OpenAI generation and
  undo. The code paths are covered by mocked tests; the checklist is in
  `docs/DEPLOYMENT.md` §5. Real credentials exist in `.env` for Gmail, Cloudinary
  and Razorpay, but using them sends real email / writes to real accounts, so
  they were not used without the owner's go-ahead.
- [ ] **BLOCKED — real clients:** import `/api/openapi.json` into a real custom
  GPT and complete an OAuth sign-in; run `scripts/mcp-server.js` from a real
  Claude client. Both need the public HTTPS domain.
- [ ] **BLOCKED — domain:** wildcard DNS/TLS for artifact and notebook
  subdomains, and a production deploy (`docs/DEPLOYMENT.md`).
- [ ] **BLOCKED — operator:** if any admin account still uses the old bootstrap
  password from before this work, change it (startup no longer creates one).

### Accepted risks (documented)

- `npm audit` lists advisories inside BlockSuite's own dependency tree (zod 3,
  file-type, minimatch, KaTeX). Browser-only, loaded only in the author's own
  rich editor; fixes need BlockSuite majors without the embeddable API.
- AFFiNE is page mode only (no whiteboard, attachments or real-time co-editing);
  formatting Markdown cannot represent is not kept.
- Buying a plan replaces the current one immediately (no proration); shown to
  the buyer before checkout.

## Current implementation plan — 2026-12-01

Status: completed (code). External checks are tracked as BLOCKED in STATUS.
History — superseded by the STATUS section at the top of this file. Historical results remain
as a record of earlier work, not evidence that the current checkout passes.

### Scope and working rules

- Primary project: `Biswa-Artifact`. `Lab` appears to be the older implementation;
  do not synchronize or delete it as part of these repairs.
- Preserve existing uncommitted changes, accounts, passwords, artifacts, stored
  secrets, and current free-user quota settings.
- Complete the confirmed defects first, then feature integration, then external
  service verification. Avoid unrelated redesigns and dependency upgrades.
- Use this existing lowercase `task.md` as the canonical task file; README already
  links here. Do not create a second competing `Task.md`.
- Every task below remains open until its acceptance criteria are verified.
  Record implementation status separately from staging/production verification.
- Track each completed task with changed files, test commands/results, remaining
  limitations, and date. Never record credentials in this file.
- Prepare and validate changes locally before any deployment. This plan does not
  imply production migration, real payments, or secret rotation has occurred.

### Baseline verified during the review

- [x] Reviewed architecture, main API routes, newer feature wiring, deployment
  files, existing tests, and the previous task log.
- [x] Frontend Vite build passed using `/tmp/biswa-codebase-review-build` as output.
  It warned about large editor (~606 kB) and 3D (~929 kB) minified chunks.
- [x] TypeScript check reproduced an error at
  `frontend/src/routes/library.$slug.tsx:156`: `srcdoc` must be `srcDoc`.
- [x] `npm test`: database and diagram test files passed; the HTTP regression file
  could not bind localhost (`listen EPERM`). The full suite is NOT verified.
- [x] Checked local encryption-key presence without displaying secret values:
  `.env` lacks `KEY_ENCRYPTION_SECRET`. No startup/migration was attempted.
- [x] Confirmed pre-existing modified/untracked files in both repositories.

### Latest durable checkpoint — 2026-12-01 (superseded by STATUS at the top)

This checkpoint was written at the user's explicit request before context limits.
The objective remains: complete the original repairs, clean/document the code, add
notes with workspace URLs and AI access. **Work is not complete.** Do not restart
from the old October history or mistake passing mock tests for deployed readiness.

#### README and configuration documentation update — 2026-12-01

- Updated `README.md` at the user's request with the complete feature inventory,
  implementation limits, notes/workspace URL behavior, username changes, scoped
  API access, ChatGPT Actions and Claude MCP setup links, local setup, configuration,
  quotas, payments/recovery, project structure, verification and deployment steps.
- Removed stale claims that autosave is complete or webhooks are unimplemented.
  Explicitly identified AFFiNE, OAuth, client validation and remaining correctness
  work as unfinished; no production readiness is claimed.
- Corrected environment documentation: admin promotion requires verified email,
  Turnstile covers signup/report flows, webhook configuration describes the actual
  endpoint, and `.env.example` now includes both notebook limit variables.
- Documented the intentional difference between artifact/image code fallbacks and
  the larger sample environment quotas without changing existing quota behavior.
- Validation: checked local Markdown links and `git diff --check`; documentation
  changes do not constitute new runtime or external-service verification.

#### New work since the earlier progress snapshot

- Added `server/routes/notes.js`: workspace create/read/rename, notebook
  create/list/read/update/delete, explicit publish/unpublish, UTF-8 size/count
  limits and revision-based conflict detection. Workspace names are random
  color/animal/suffix combinations and can be changed.
- Added `server/services/subdomains.js`: shared transaction advisory lock and
  collision checks across notebook workspaces and artifact publication.
- Added `server/services/notebook-sites.js`, mounted before artifact sites: public
  notebook snapshots at `workspace.BASE_DOMAIN/notebook`, escaped text rendering,
  public-only root listing, main-app redirects for private paths, no-store headers
  and restrictive CSP. Existing host-only auth cookies are preserved.
- Added additive `note_workspaces`, `notebooks`, `api_tokens` schema definitions in
  `server/db.js`. No live schema migration has been run.
- Added `MAX_NOTEBOOKS_PER_USER` (100) and `MAX_NOTEBOOK_BYTES` (1,000,000) defaults
  in `server/config.js`; `.env.example` is now synchronized.
- Added `server/routes/tokens.js` and `server/services/api-tokens.js`: one-time token
  display, SHA-256 storage, expiry, revocation, explicit scopes and route allowlist.
  Default UI expiry is 90 days, API accepts 1–365, maximum 20 active tokens/account.
- Extended shared auth middleware to recognize Bearer tokens and apply per-user
  120/minute token rate limiting. Tokens cannot access secrets, admin, billing,
  account settings, provider keys or token management. Browser cookie login remains.
- Added `server/services/integration-schema.js`: shared operation definitions and
  OpenAPI 3.1 schema served publicly at `/api/openapi.json`.
- Added `scripts/mcp-server.js`: dependency-free MCP stdio bridge for fixed artifact
  and notebook operations, protocol version 2025-06-18, configured with private
  `BISWA_API_URL`/`BISWA_API_TOKEN`. No arbitrary proxy URLs or stdout logging.
- Added `frontend/src/routes/notes.tsx`: notebook workspace UI, settings, list,
  text editing, save/conflict feedback, publication/unpublication and deletion.
- Added `ApiTokens.tsx` in Settings: scoped token create/copy/revoke controls.
- Added `UsernameSettings.tsx` and `/api/settings/username`: change account username
  independently of workspace/notebook URLs.
- Added Notes and Diagrams studio navigation entries; generated route tree updated
  by Vite. Updated admin user listing to return plan/expiry fields used by the UI.
- Added `docs/AI-INTEGRATION.md` and `docs/NOTES.md` documenting actual behavior,
  setup, security/scopes, endpoints, examples, limitations and official references.

#### Explicit limitations; do not misrepresent these

1. **AFFiNE is not integrated.** npm registry DNS lookup failed with `EAI_AGAIN`.
   No BlockSuite package was installed. Current notebook UI/rendering is plain text,
   not rich blocks, whiteboards, full AFFiNE, Markdown rendering or real-time collaboration.
2. **OAuth is not implemented.** ChatGPT custom GPT Actions can be configured with
   a dedicated Bearer API key; Claude integration is a local stdio MCP bridge.
   Neither real-client workflow has been verified. Browser login is used to manage tokens.
3. New notes/token/MCP endpoints have syntax/typecheck/build coverage but dedicated
   behavioral/security tests have not yet been added. They are not release-ready.
4. Original encryption key remains missing. No answer to the private restoration
   question is recorded. Never generate a replacement without a recovery decision.
5. No staging database/provider credentials have been supplied. Do not run startup
   against a live DATABASE_URL just to test; it executes additive migrations.
6. `Lab` is untouched. Original existing modifications in `Biswa-Artifact` were
   preserved; all current work remains uncommitted. No deployment/restart occurred.

#### Verification at this checkpoint

- `node scripts/check-syntax.js`: passed after notes/token/MCP implementation.
- `npm test`: four files passed, 22 individual test definitions in the existing
  database/diagram/regression/features suite. Uses mocked DB/payment/provider calls.
- `npm --prefix frontend run typecheck`: passed with unused-local/parameter checks.
- `npm --prefix frontend run build`: passed after notes/settings/navigation UI;
  CSS ~87.94 kB minified; editor ~610.51 kB and 3D ~928.76 kB warnings remain.
- No tool sessions remain running from these checks (build and verification sessions
  were polled to completion before this checkpoint).
- No real-browser tool was found in the current tool inventory. `psql` and Chromium
  were not found on PATH during inspection; Docker executable exists but database
  containers were not started or accessed.

#### Resume checklist (next concrete work)

- [x] Add isolated notes/token tests: ownership denial, expiry/revocation/scope denial,
  notebook revision conflicts, publication privacy, random-name validation and
  workspace/artifact claim collisions. Test MCP initialization/list/call/error paths. — _e2e notes/tokens/OAuth + unit MCP tests_
- [ ] **BLOCKED (real R2/Cloudinary/AI providers needed; mocked coverage exists):** Add storage reservation/cleanup and AI transaction/undo/conflict regression tests.
- [x] Fix remaining original editor save-before-publish/generate handling and persistent
  failed-save feedback. The current doPublish still calls publish without first saving
  the latest local draft. Existing code does not yet implement reliable autosave. — _autosave + save-first, browser-verified_
- [x] Review moderation approval/restore: these can still publish without the new
  user-quota transaction; align them with publishing quota rules. — _adminMakeLive with owner lock + quota; e2e_
- [x] Review invitation/removal/version-restore races and account state rechecks
  during ownership transfer. Tests currently use mocks, not concurrent PostgreSQL. — _transactions with row locks and re-checks_
- [x] Review Secret Keeper payload validation, malformed UUID handling and note clearing. — _rewritten routes/secrets.js; e2e_
- [x] Fix `/api/subdomain-check` so it reports names occupied by note workspaces;
  final claim already blocks collisions but availability feedback can be misleading. — _includes note_workspaces; e2e_
- [x] Review late upload/delete races and ensure durable cleanup survives user deletion;
  user deletion currently cascades metadata without queuing all remote objects. — _account deletion enqueues storage_cleanup_
- [x] Tighten notebook UI loading/cancellation/unsaved-state behavior and ensure workspace
  rename updates displayed URLs without overwriting unsaved note content. — _notes.tsx rewrite_
- [x] Confirm desired embedded/full AFFiNE choice and private/public default if the user
  replies; otherwise retain documented embedded/private assumptions. Resolve package
  availability before implementing/claiming the AFFiNE editor. — _embedded chosen and implemented; private default kept_
- [ ] **BLOCKED (OAuth implemented and e2e-tested; real client needs the public domain):** Verify actual ChatGPT/Claude connection behavior; add OAuth only if required for
  hosted per-user login integration. Do not imply the stdio adapter is remote MCP.
- [x] Update README, ARCHITECTURE and `.env.example` to match current implementation;
  remove obsolete claims such as webhook recovery being unimplemented.
- [x] Review all diffs/whitespace and documentation consistency, then repeat the
  combined check after the final code changes. Record exact pass/fail/blocked evidence. — _git diff --check clean; final run above_
- [x] Apply/test migrations only on an authorized disposable DB, restore original key
  privately, then run T15 staging journeys. Keep those tasks open until actually run. — _migrations tested on biswa_verify; key restoration tracked as BLOCKED above_

#### Files and source preservation

The exact repository status captured now is included below. `M` includes changes
that existed before this session, so it is not a claim that every diff was authored
here. New feature modules and the task log are untracked until deliberately committed.
The earlier removed-file list and temporary backup path remain in this document.

```text
 M .dockerignore
 M .env.example
 M .gitignore
 M ARCHITECTURE.md
 M Dockerfile
 M README.md
 M deploy/setup.sh
 M frontend/index.html
 M frontend/package.json
 D frontend/src/components/DemoStudio.tsx
 M frontend/src/components/Footer.tsx
 M frontend/src/components/Nav.tsx
 D frontend/src/components/ShapeStories.tsx
 M frontend/src/components/StudioShell.tsx
 M frontend/src/components/Workspace.tsx
 D frontend/src/components/ui/accordion.tsx
 D frontend/src/components/ui/alert-dialog.tsx
 D frontend/src/components/ui/alert.tsx
 D frontend/src/components/ui/aspect-ratio.tsx
 D frontend/src/components/ui/avatar.tsx
 D frontend/src/components/ui/badge.tsx
 D frontend/src/components/ui/breadcrumb.tsx
 D frontend/src/components/ui/calendar.tsx
 D frontend/src/components/ui/card.tsx
 D frontend/src/components/ui/carousel.tsx
 D frontend/src/components/ui/chart.tsx
 D frontend/src/components/ui/checkbox.tsx
 D frontend/src/components/ui/collapsible.tsx
 D frontend/src/components/ui/command.tsx
 D frontend/src/components/ui/context-menu.tsx
 D frontend/src/components/ui/drawer.tsx
 D frontend/src/components/ui/dropdown-menu.tsx
 D frontend/src/components/ui/form.tsx
 D frontend/src/components/ui/hover-card.tsx
 D frontend/src/components/ui/input-otp.tsx
 D frontend/src/components/ui/input.tsx
 D frontend/src/components/ui/label.tsx
 D frontend/src/components/ui/menubar.tsx
 D frontend/src/components/ui/navigation-menu.tsx
 D frontend/src/components/ui/pagination.tsx
 D frontend/src/components/ui/popover.tsx
 D frontend/src/components/ui/progress.tsx
 D frontend/src/components/ui/radio-group.tsx
 D frontend/src/components/ui/resizable.tsx
 D frontend/src/components/ui/scroll-area.tsx
 D frontend/src/components/ui/select.tsx
 D frontend/src/components/ui/separator.tsx
 D frontend/src/components/ui/sheet.tsx
 D frontend/src/components/ui/sidebar.tsx
 D frontend/src/components/ui/skeleton.tsx
 D frontend/src/components/ui/slider.tsx
 D frontend/src/components/ui/sonner.tsx
 D frontend/src/components/ui/switch.tsx
 D frontend/src/components/ui/table.tsx
 D frontend/src/components/ui/tabs.tsx
 D frontend/src/components/ui/textarea.tsx
 D frontend/src/components/ui/toggle-group.tsx
 D frontend/src/components/ui/toggle.tsx
 D frontend/src/components/ui/tooltip.tsx
 D frontend/src/hooks/use-mobile.tsx
 D frontend/src/lib/page-head.ts
 D frontend/src/lib/upload-rules.ts
 M frontend/src/routeTree.gen.ts
 M frontend/src/routes/admin.tsx
 M frontend/src/routes/editor.$slug.tsx
 M frontend/src/routes/index.tsx
 M frontend/src/routes/login.tsx
 M frontend/src/routes/settings.tsx
 M frontend/src/styles.css
 M frontend/tsconfig.json
 M package.json
 M server/api.js
 M server/app.js
 M server/config.js
 M server/db.js
 M server/index.js
?? .github/
?? docs/
?? frontend/src/components/ApiTokens.tsx
?? frontend/src/components/CollaborationPanel.tsx
?? frontend/src/components/LibraryAdmin.tsx
?? frontend/src/components/PaymentRecovery.tsx
?? frontend/src/components/UsernameSettings.tsx
?? frontend/src/hooks/use-turnstile.ts
?? frontend/src/lib/api.ts
?? frontend/src/routes/ai.tsx
?? frontend/src/routes/diagrams.tsx
?? frontend/src/routes/library.$slug.tsx
?? frontend/src/routes/library.tsx
?? frontend/src/routes/notes.tsx
?? frontend/src/routes/pricing.tsx
?? frontend/src/routes/privacy.tsx
?? frontend/src/routes/refund.tsx
?? frontend/src/routes/secrets.tsx
?? scripts/
?? server/ai/
?? server/diagramTemplate.js
?? server/diagrams.js
?? server/entitlements.js
?? server/middleware/
?? server/routes/
?? server/services/
?? server/subscriptions.js
?? task.md
?? test/
```

### Current progress snapshot — 2026-12-01

The user requested completion, structured/documented code, dead-code removal, and
then added AFFiNE notebooks and AI-client access. Implementation is ongoing.
**No production deployment or live database migration has been performed.**
"Implemented locally" below does not mean a browser/provider/staging check passed.

| Task | Current state | Evidence / remaining work |
|---|---|---|
| T00 Encryption configuration | Blocked on original key | Missing key confirmed; no replacement generated; private restoration requested |
| T01 Comment authorization | Implemented; local regression passed | Artifact-scoped deletion, same-artifact reply parents, bounded body, author IDs |
| T02 Active-account authorization | Implemented; local regression passed | Shared middleware covers main API, diagrams, subscriptions and editor HTML |
| T03 Editor pages | Implemented in part | Valid unique `.html` names, rename validation, API errors; final save/publish review and browser checks pending |
| T04 Watermarks | Implemented; local route checks passed | Routes moved before 404; missing admin tab/form added; browser mode checks pending |
| T05 Library rendering | Implemented locally | `srcDoc`, dates, retry states and API validation fixed; browser rendering pending |
| T06 Collaborator access | Implemented in part | Shared listing, role responses, draft permissions, workspace badges; full role/race review pending |
| T07 Ownership transfer | Implemented; local regression passed | Correct transaction callback, ordered user locks, owner recheck and recipient quotas; real DB races pending |
| T08 Sharing/comments UI | Implemented locally | New dialog with invitations, removal, comments/replies and transfer confirmation; browser checks pending |
| T09 Library administration | Implemented locally | Admin draft list with pagination, create/edit/preview/publish/delete; browser checks pending |
| T10 Signup CAPTCHA | Implemented; rejection regression passed | Turnstile widget/server verification, timeout, cleanup and configuration checks; valid live-token test pending |
| T11 Payment recovery | Implemented; local webhook/replay regression passed | Shared activation, signed raw webhook, owner-scoped recovery endpoint/UI; gateway sandbox pending |
| T12 Concurrent quotas | Implemented in part | Locked artifact/diagram creation and publication, storage reservations and transfer limits; remaining moderation-path review and real PostgreSQL concurrency checks |
| T13 Deployment setup | Implemented locally | Frontend install/typecheck/build before service start; lockfile installs in Docker; clean deployment not run |
| T14 Regression/CI | In progress | Added in-process Express harness, new feature tests, syntax/typecheck/check commands and CI; further storage/AI coverage pending |
| T15 Staging journeys | Not run; external access needed | No production credentials used; staging/private configuration requested |
| T16 Cleanup/documentation | In progress | Modules extracted, 49 unreachable source files removed, strict unused-code checks enabled; final docs and performance review pending |
| T17 AFFiNE notebooks | Partially implemented | Workspace/notebook plain-text CRUD/UI/routing added; AFFiNE dependency still blocked; behavior tests pending |
| T18 AI-client API access | Implemented locally; verification pending | Scoped tokens, OpenAPI and stdio MCP bridge added; no OAuth or real-client validation |
| T19 AI/notebook documentation | In progress | docs/AI-INTEGRATION.md and docs/NOTES.md added; dedicated new-feature tests and real-client checks pending |

#### Implemented backend changes

- `server/middleware/auth.js`: shared JWT/account-state validation; clears invalid
  sessions and rejects missing, inactive or banned accounts. Database errors are
  forwarded rather than treated as successful authentication.
- `server/services/artifact-access.js`: common owner/editor/viewer permission lookup.
- `server/middleware/user-write.js`: quota-changing operations lock the user row,
  use the transaction's query function, roll back failures, and send JSON only
  after commit. Post-commit callbacks support notification delivery.
- `server/routes/collaboration.js`: extracted collaboration/comment routes; correct
  member IDs; same-artifact comment authorization; bounded comments; transactional
  ownership transfer with recipient quotas and deterministic user-lock ordering.
- `server/routes/library.js`: extracted public/admin library routes; bounded lists,
  validated full-form writes, explicit draft administration and duplicate-slug errors.
- `server/routes/secrets.js`: extracted Secret Keeper routes; further input/error
  review remains in progress.
- `server/routes/storage.js` and `server/services/storage-quota.js`: extracted cloud
  storage operations, atomic capacity reservations, real-size checks, idempotent
  confirmation, and deletion jobs retried by a bounded cleanup worker. Image rename
  now updates display metadata without moving the remote object.
- `server/db.js`: additive `upload_reservations` and `storage_cleanup` table/index
  definitions; not applied to a live database in this session.
- `server/index.js`: schedules non-overlapping cleanup sweeps after DB readiness.
- `server/services/payments.js`: shared captured-payment activation, raw-body HMAC
  verification and gateway fetch helper. Replayed payments do not renew access.
- `server/subscriptions.js`: ownership-scoped order list and recovery endpoint;
  checkout and webhook reuse the same activation transaction.
- `server/app.js`: mounts raw webhook before JSON parsing; diagram editor uses
  active-account authentication.
- `server/api.js`: shared-artifact discovery and draft permissions, byte-aware draft
  validation, duplicate filename rejection, route ordering repair and signup token
  verification. Signup no longer automatically grants admin status to an unverified
  user merely claiming the configured admin email.
- `server/routes/ai.js`: extracted AI settings/generation. Found and removed dead
  `await require('pg').Pool` code and misleading atomicity comments. AI now writes
  versions/draft/chat in one transaction, rechecks ownership and draft changes after
  provider calls, and returns the actual pre-generation snapshot for Undo.

#### Implemented frontend changes

- `frontend/src/lib/api.ts`: shared checked JSON request/error helper for new UI.
- `CollaborationPanel.tsx`: responsive dialog with collaborator roles, invitations,
  removal, comments/replies, author/owner deletion and confirmed ownership transfer.
- `LibraryAdmin.tsx`: admin authoring, draft/publish state, sandboxed preview,
  validation feedback, deletion confirmation and paginated listing.
- `PaymentRecovery.tsx`: pending-order list and explicit server-side payment recheck;
  recovery does not create a new charge.
- `use-turnstile.ts`: configuration-driven widget with cleanup on tab changes,
  script-load feedback and token reset; removed hCaptcha's always-pass test helper.
- Editor: role-aware edit/publish/AI controls, valid unique new page names, rename
  checks, visible add/delete errors, removed unused collaboration state/handlers,
  removed nested interactive page buttons and wired correct AI Undo version ID.
- Workspace: distinguish shared artifacts and hide/disable owner-only actions.
- Admin: added previously missing watermark UI/tab, library tab and plan grant/revoke
  controls; connected existing unused handlers instead of deleting needed features.
- Library: fixed iframe property/date contract and separate retryable errors from 404.
- TypeScript: `noUnusedLocals` and `noUnusedParameters` enabled and detected unused
  imports/state removed. Final checks are repeated after subsequent changes.

#### Cleanup and verification infrastructure

- Removed 49 unmodified source files unreachable from `main.tsx` and every route,
  using an import/dependency traversal before deletion. Primarily unused starter UI
  components, two abandoned demo components and unused helpers. Existing modified
  user files were excluded. Full list is recorded below.
- Temporary recovery archive: `/tmp/biswa-unused-source-backup.tar` (not a durable
  backup). Removed files remain recoverable from the repository's existing Git history.
- Added `scripts/check-syntax.js`, `npm run check`, frontend `npm run typecheck`, and
  `.github/workflows/verify.yml`. CI configuration has not yet run on a hosted runner.
- Added `test/inject.js` to exercise Express routing/body parsing without opening an
  OS listening port. This removes the earlier localhost permission blocker for local
  route tests; it is not a substitute for a real browser or network deployment test.
- Added `test/features.test.js`: 10 new behavior tests covering disabled sessions,
  watermark reachability, comment isolation, reply validation, collaborator roles,
  transfer/write failures, commit-before-response, library authorization, CAPTCHA
  rejection and signed-webhook replay. Mocked services only.
- Updated Docker/setup to use `npm ci`; frontend typecheck/build happens before service
  startup. Added `.env.*` ignores (keeping `.env.example`) and excluded development
  dependencies/test files from Docker context where appropriate.

#### Verification recorded so far

| Check | Result | Scope / limitation |
|---|---|---|
| JavaScript syntax | Passed before latest documentation update | Backend/test/script parsing only |
| Existing tests plus new feature suite | Passed in the last completed run | Four test files; 22 individual test definitions; DB/provider mocks |
| New feature file run directly | 10 passed, 0 failed | Deliberate failed-write/commit cases log expected errors |
| TypeScript with unused-code checks | Passed after notes/token UI | Current checkpoint command completed successfully |
| Frontend production build | Passed | Includes notes/settings/navigation; rebuild after further frontend changes |
| CSS output after cleanup | ~87.77 kB minified versus baseline ~127.64 kB | Build measurement, not a browser performance benchmark |
| Large editor/3D chunks | Warning remains (~611/~929 kB) | Existing route/lazy splitting; browser profiling pending |
| AFFiNE npm dependency lookup | Failed: DNS `EAI_AGAIN registry.npmjs.org` | No editor package installed; no claimed AFFiNE functionality |
| Real database migrations, provider calls, browser tests, deployment | Not run | Require original key/staging configuration and suitable access |

#### External inputs requested; no secrets collected

1. Restore the original encryption key directly into local configuration, or state
   that it is unavailable; do not paste it in chat.
2. Confirm availability of a disposable staging DB and provider test credentials.
3. Choose embedded AFFiNE/BlockSuite editor versus a separately hosted full AFFiNE app.
4. Confirm private-by-default notebooks versus public-by-default workspace content.

Working assumptions for the new feature are embedded editor, existing login,
private-by-default notebooks and explicit publication. These are assumptions, not
recorded user answers. Existing repair work continues independently.

#### Next implementation steps

1. Finish save-before-publish/AI behavior and remaining permission/quota edge cases.
2. Extend storage/AI behavior tests and update remaining deployment/architecture docs.
3. Implement notebook/workspace data and scoped API access while resolving editor
   dependency availability; do not label a fallback editor as AFFiNE.
4. Verify client integration requirements and produce API/OpenAPI/user documentation.
5. Run final syntax/tests/typecheck/build and keep external checks explicitly pending.

### Execution order and dependencies

| Phase | Tasks | Exit criteria |
|---|---|---|
| 1. Access control | T01, T02 | Cross-artifact access and disabled-session regressions covered |
| 2. Basic functionality | T03, T04, T05 | Page saves, watermark API and library rendering work; TypeScript passes |
| 3. Collaboration | T06, T07, T08 | Owner/editor/viewer workflow works with atomic transfers |
| 4. Feature completion | T09, T10 | Library administration and configured signup verification work |
| 5. Reliability | T11, T12 | Payment retries and concurrent quota operations are safe |
| 6. Delivery | T13, T14, T15, T16 | Reproducible checks, deployment instructions and staging evidence |

T00 (key restoration) can proceed independently; it blocks real startup and
encrypted-data checks, not code fixes or isolated tests. T07 depends on T06/T12
for final ownership/quota guarantees. T08 depends on T06/T07. T11 requires payment
provider setup for sandbox verification; local fixtures can be developed first.

### T00 — Restore local encryption configuration

- Priority: high. Status: external input needed for restoration.
- Files: local `.env` (secret values must stay private), `server/index.js`,
  `server/ai/encrypt.js`, README environment instructions.
- [ ] **BLOCKED (see STATUS):** Have the operator restore the ORIGINAL `KEY_ENCRYPTION_SECRET` from the
  existing deployment or secure backup directly into the local configuration.
- [ ] **BLOCKED (command in docs/DEPLOYMENT.md §1):** Validate that it decodes to 32 bytes without printing its value.
- [ ] **BLOCKED (needs the original key):** Verify existing ciphertext can still decrypt in an authorized test environment.
- [ ] **BLOCKED (operator decision):** If the original is unavailable, obtain a deliberate recovery decision before
  replacing it; replacement cannot recover existing encrypted AI keys/secrets.
- Acceptance: startup accepts configuration and existing encrypted records remain
  readable. Do not weaken startup validation to hide the missing key.

### T01 — Scope comment operations to the correct artifact

- Priority: critical. Status: confirmed defect; ready.
- Files: `server/api.js` comment routes; focused authorization tests.
- [x] Bind comment lookup and deletion to BOTH comment ID and artifact ID.
- [x] Permit deletion only by the comment author or the owner of that same artifact.
- [x] Validate reply parent belongs to the same artifact; validate IDs and body size.
- [x] Return `user_id` in comment responses so the UI can apply action visibility.
- Acceptance: an owner of artifact A cannot delete a comment from artifact B by
  mixing IDs; unrelated users are rejected; valid author/owner deletion succeeds;
  cross-artifact replies are rejected.

### T02 — Enforce active-account status on protected requests

- Priority: high. Status: confirmed defect; ready.
- Files: authentication middleware in `server/api.js`, `server/diagrams.js`,
  `server/subscriptions.js`, diagram editor route in `server/app.js`, `/api/me`.
- [x] Centralize session verification and lookup of an existing active, non-banned user.
- [x] Apply consistently to all protected routes, including server-rendered editors.
- [x] Ensure `/api/me` does not keep a disabled account signed in in the interface. — _/me uses sessionUser_
- [x] Preserve anonymous public pages and public plan listing.
- Acceptance: a previously issued JWT stops working after ban/deactivation/deletion;
  valid accounts continue working; database failures are not treated as valid sessions.

### T03 — Repair editor page creation, naming, and save failures

- Priority: high. Status: confirmed defect; ready.
- Files: `frontend/src/routes/editor.$slug.tsx`, page validation in `server/api.js`.
- [x] Create unique valid filenames such as `page2.html`; handle deleted-number gaps.
- [x] Align rename validation with the API: lowercase allowed characters, `.html`
  suffix, length limits, and no duplicate filenames.
- [x] Surface API/network errors for add/delete/rename; restore or retain clearly
  marked unsaved state instead of implying persistence. — _routed through autosave with persistent error banner_
- [x] Check multipage preview and published navigation after reload. — _preview links switch pages (browser-verified)_
- Acceptance: add, rename, delete, save and reload preserve the expected pages;
  invalid/duplicate names fail visibly; failed saves do not silently lose work.

### T04 — Restore admin watermark API reachability

- Priority: medium. Status: confirmed defect; ready.
- Files: route ordering in `server/api.js`, admin watermark UI.
- [x] Register watermark GET/PATCH before the final 404/error middleware.
- [x] Preserve admin-only authorization and consistent response shapes.
- Acceptance: admin can load/save settings; non-admin is rejected; missing routes
  still return 404; disabled, ordinary, exempt and force-all modes remain consistent.

### T05 — Repair library response and rendering contracts

- Priority: medium. Status: confirmed defects; ready.
- Files: `frontend/src/routes/library.tsx`, `library.$slug.tsx`, library API.
- [x] Replace `srcdoc` with `srcDoc`, preserving iframe sandbox isolation.
- [x] Align date fields with the actual API/schema (use `created_at` unless a real
  publication-date field is introduced with an explicit migration). — _library uses created_at_
- [x] Distinguish unavailable/network errors from genuine missing posts.
- [x] Bound and validate list pagination and validate write payloads/slugs.
- Acceptance: TypeScript passes, HTML content renders, dates are valid, drafts are
  not exposed publicly, and service errors show a retryable state.

### T06 — Integrate collaborator authorization and discovery

- Priority: high. Status: partially implemented feature; ready.
- Files: artifact API and access helpers, workspace listing, editor.
- [x] Define and return effective role: owner, editor, viewer.
- [x] Include shared artifacts in a distinguishable workspace list without counting
  them as owned artifacts against the recipient's ownership quota. — _access_role badge; not counted in quota_
- [x] Permit owners/editors to save drafts; viewers may read but not modify drafts.
- [x] Keep publish/unpublish/delete, invitations and ownership transfer owner-only. — _e2e_
- [x] Explicitly apply permissions to versions/restore/AI operations; use the
  artifact owner's limits for shared content and avoid exposing another user's keys.
- [x] Reject access immediately after collaborator removal; return errors consistently. — _access checked per request_
- Acceptance: a role matrix covers list/read/save/version/AI/publish/delete/share;
  cross-user access is denied and existing owner workflows remain functional.

### T07 — Fix and harden ownership transfer

- Priority: high. Status: confirmed runtime defect; ready after access design.
- Files: transfer endpoint, `server/db.js` transaction helper, quota helpers.
- [x] Call the transaction callback's query function directly (not `client.query`).
- [x] Lock/recheck ownership inside the transaction and validate the target account.
- [x] Check recipient artifact and published quotas, including already-published transfers.
- [x] Update ownership, old-owner editor membership and new-owner membership atomically.
- [x] Use consistent lock ordering so concurrent transfers/quota operations do not deadlock. — _ORDER BY id FOR UPDATE_
- Acceptance: success preserves content/live URLs and old-owner editor access;
  invalid targets, exceeded quotas, races and failed writes cannot partially transfer.

### T08 — Finish sharing, comments and transfer UI

- Priority: high. Status: handlers/state exist but panel rendering is absent.
- Files: `frontend/src/routes/editor.$slug.tsx` and extracted components as useful.
- [x] Render collaborator and comments panels on desktop and mobile.
- [x] Connect invitation role selection, removal, comments/replies and permitted deletion.
- [x] Add explicit confirmation for ownership transfer and refresh effective role afterward.
- [x] Disable/hide editing and owner actions according to server-provided role.
- [x] Display loading, empty, permission and request-error states; remove swallowed failures.
- Acceptance: owner invites editor/viewer; recipient finds and opens shared artifact;
  permitted changes/comments persist; viewer cannot edit; revoked access is handled.

### T09 — Add library management for administrators

- Priority: medium. Status: CRUD API exists; management interface missing.
- Files: admin route/components and library endpoints.
- [x] Provide an admin-only list including drafts (public list remains published-only).
- [x] Add create/edit forms for title, slug, excerpt, banner, tags and HTML content.
- [x] Provide sandboxed preview, draft/publish controls and delete confirmation.
- [x] Handle duplicate slugs, validation errors and failed saves visibly.
- Acceptance: administrator can create a draft, preview, publish, edit, unpublish
  and delete it; public users cannot view drafts or call management APIs.

### T10 — Complete signup CAPTCHA integration

- Priority: medium. Status: test-key UI with no server verification.
- Files: signup UI/API, public config endpoint, `.env.example`, configuration docs.
- [x] Reuse the existing Turnstile provider/configuration to avoid a second CAPTCHA
  service unless the user specifies hCaptcha. — _services/turnstile.js shared_
- [x] Send signup verification token and verify server-side before creating an account.
- [x] Add timeout/error handling; reject invalid tokens when protection is configured.
- [x] Define explicit unconfigured local-development behavior; remove always-pass
  production UI and document configuration requirements. — _unset = disabled (documented); mismatched keys block signup_
- Acceptance: configured signup rejects missing/invalid tokens, accepts verified
  tokens, handles provider failure, and existing login/report flows still work.
- External dependency: valid site/secret keys and allowed-host configuration for live checks.

### T11 — Add captured-payment recovery

- Priority: high before enabling live checkout. Status: missing implementation.
- Files: `server/subscriptions.js`, router body parsing in `server/app.js`, payment
  persistence, fixtures and deployment docs.
- [x] Verify current provider documentation before implementing webhook behavior.
- [x] Extract a shared idempotent activation path from browser verification.
- [x] Add a webhook route before JSON parsing/auth interception; verify signature
  over raw bytes using `RAZORPAY_WEBHOOK_SECRET`.
- [x] Validate stored order, amount, currency, captured state and payment identity.
- [x] Deduplicate retries and concurrent browser/webhook delivery transactionally;
  preserve cancellation/revocation behavior and never extend an already-paid order.
- [x] Provide a bounded reconciliation/retry path for missed callbacks and record
  recoverable failures without logging secrets or full sensitive payloads. — _/api/subscriptions/reconcile + PaymentRecovery UI_
- Acceptance: a captured matching payment activates without the browser callback;
  invalid signatures/mismatches cannot activate; duplicates cannot extend access.
- External dependency: Razorpay test credentials, webhook configuration and sandbox
  success/failure/closed-browser scenarios. Keep existing fixed-duration billing.

### T12 — Make quota enforcement safe under concurrency

- Priority: high for reliable multi-user use. Status: separate checks/writes observed.
- Files: artifacts/publish/uploads in `server/api.js`, diagrams, entitlements, DB schema.
- [x] Use consistent per-user serialization for owned artifact/diagram creation,
  publishing and transfers; evaluate quota and write on the same transaction connection. — _userWrite_
- [x] Reserve R2 bytes atomically before presigning; reconcile actual size atomically
  on confirmation, accounting for other pending reservations.
- [x] Reserve Cloudinary capacity before external upload; finalize/release on success/failure.
- [x] Define expiry/cleanup for abandoned reservations and compensation for orphaned
  external objects; do not hold DB locks during slow external network calls. — _1-hour sweep + durable outbox_
- [x] Preserve admin zero overrides, current free quotas and paid-plan expiry behavior. — _unit tests_
- Acceptance: concurrent requests cannot exceed count/byte limits; failed/abandoned
  operations eventually release capacity; actual upload size cannot bypass limits.
- Validation dependency: concurrent tests against disposable PostgreSQL, not only mocks.

### T13 — Repair setup and document deployment

- Priority: medium. Status: setup script lacks required frontend build.
- Files: `deploy/setup.sh`, Dockerfile, package scripts, README, `.env.example`.
- [x] Install/build frontend before starting the service; fail clearly on build failure.
- [x] Prefer lockfile-based installs and verify runtime/build requirements agree. — _npm ci in Docker/CI_
- [x] Document original-key restoration, staging DB backups, migrations, rollback,
  service restart, domain/TLS checks and frontend output location. — _docs/DEPLOYMENT.md_
- [x] Resolve documentation/default differences for artifact/image quotas without
  silently changing existing users' limits or the pricing catalog. — _README Plans and rules_
- Acceptance: a clean prepared checkout builds and serves the SPA/API; failed build
  does not start a new broken service. Actual deployment remains a separate operation.

### T14 — Extend regression coverage and repeatable checks

- Priority: high, developed alongside each defect fix. Status: pending.
- [x] Add behavioral tests for T01–T12, especially cross-user access, transfer
  rollback, watermark reachability, payment replay and quota races. — _15 e2e scenarios + 37 unit tests_
- [x] Add a frontend typecheck script and a repeatable verification/CI workflow.
- [x] Keep fixtures independent of real credentials, payments, email and cloud storage.
- [x] Run syntax checks, TypeScript, production build and the complete regression suite.
- [x] Run HTTP/browser tests in an environment that permits localhost listening;
  record sandbox-blocked checks as blocked, not passed or silently skipped. — _e2e + headless Chromium_
- Acceptance: all required checks pass in a suitable environment with recorded results;
  newly fixed behavior has regression coverage rather than source-text-only assertions.

### T15 — Staging integration and release validation

- Priority: required before claiming production readiness. Status: external access needed.
- [x] Back up a disposable/staging DB; test additive migrations and rollback recovery. — _disposable DB; rollback documented_
- [x] Exercise signup/verification/login/reset/profile and disabled-account sessions. — _e2e (email delivery itself BLOCKED: credentials)_
- [x] Exercise draft save/live publish/password protection/version restore/moderation. — _e2e_
- [x] Exercise owner/editor/viewer/revocation/transfer/comment workflows in browsers. — _e2e API level_
- [ ] **BLOCKED (credentials):** Verify R2 upload/confirm/download/delete and Cloudinary upload/delete/quota failures.
- [ ] **BLOCKED (AI provider keys + original encryption key; secret CRUD done in e2e):** Verify AI generation/undo and existing encrypted secret reveal/update/delete.
- [x] Verify diagram save/reload and JSON/SVG/PNG/PDF exports/watermark modes. — _headless Chromium; freeze bug fixed_
- [x] Verify library administration and public content on desktop/mobile. — _e2e_
- [ ] **BLOCKED (credentials; admin grant/revoke covered):** Verify Razorpay sandbox capture, retries, webhook recovery and admin grant/revoke.
- [ ] **BLOCKED (domain; /healthz implemented):** Verify deployment health, assets, domain/TLS and published subdomain routing.
- Acceptance: record pass/fail evidence per journey; unresolved external checks remain
  explicitly open. Do not substitute an HTTP 200 homepage for end-to-end verification.

### T16 — Performance, documentation and handoff

- Priority: follow-up after correctness. Status: pending.
- [x] Profile editor/3D bundles; use lazy loading/chunking only where measurements
  demonstrate useful improvements without breaking editor/preview behavior. — _initial 420 KB (135 KB gzip); 3D, code editor, AFFiNE lazy_
- [x] Update ARCHITECTURE/README for collaboration, library, secrets, recovery and tests.
- [x] Review all changed/untracked files, including `.env.test`, for intended inclusion;
  keep real credentials out of commits and preserve unrelated existing changes. — _.env/.env.* git-ignored_
- [x] Record final task status, test results, known limitations and deployment checklist. — _STATUS section_
- Acceptance: documentation matches delivered behavior; all review findings map to a
  completed task or an explicit remaining dependency; no unsupported completion claims.

### T17 — AFFiNE/BlockSuite notebooks and personal workspace URLs

- Priority: requested feature; added before implementation on 2026-12-01.
- Working approach: embed the open-source BlockSuite editor used by AFFiNE in the
  existing application, rather than claim to host the entire AFFiNE product.
- [x] Confirm available editor packages and persistence APIs; pin compatible versions. — _BlockSuite 0.19.5 pinned_
- [x] Create one private workspace per user with a collision-safe random readable
  name (for example `blue-jackal-7f3a`), editable display name and unique URL slug.
- [x] Add notebook CRUD, editor persistence, version/conflict checks and limits.
- [x] Add rename controls for username/workspace/notebook with clear URL-change feedback.
- [x] Serve selected public notebooks at `workspacename.biswa.io/notebookname`;
  keep private notebooks protected and retain secure host-only login cookies. — _e2e_
- [x] Prevent workspace/artifact subdomain collisions, including concurrent claims. — _advisory lock; e2e_
- [x] Document editor attribution, supported blocks, persistence and feature limits. — _docs/NOTES.md_
- Acceptance: create/edit/reload/rename/delete work; public links expose only published
  notebooks; another user cannot access private content or mutate the workspace.

### T18 — Authenticated AI access for artifacts and notes

- Priority: requested feature; added before implementation on 2026-12-01.
- [x] Add user-managed scoped API tokens; show secrets once, store only hashes,
  support expiry/revocation, and keep admin/payment/secret routes session-only.
- [x] Expose artifact and notebook CRUD through documented JSON endpoints with
  account checks, permissions, quotas, validation and explicit publication actions.
- [x] Provide an integration surface usable by ChatGPT and Claude; verify current
  client requirements and distinguish API-key support from OAuth login support. — _OpenAPI + OAuth + MCP; real-client run BLOCKED_
- [x] Provide API schema, example requests and safe connection instructions; no
  password sharing or use of browser session cookies in third-party AI clients.
- Acceptance: scoped clients can perform allowed actions; expired/revoked/wrong-scope
  tokens and cross-user access fail; existing browser login continues to work.

### T19 — AI integration and notebook documentation/tests

- [x] Document setup, authentication, permission scopes, notebook/editor data model,
  random naming, rename behavior, URL routing, publishing and error handling.
- [x] Include ChatGPT/Claude examples and machine-readable API documentation.
- [x] Test workspace name collisions, private/public routing, token lifecycle,
  notebook updates/conflicts, artifact ownership and notebook deletion. — _e2e_
- [x] Build/typecheck editor integration and record real-client/staging checks separately.

### Decisions and external inputs

No question blocks documenting this plan or starting isolated defect fixes.

| Item | Working assumption / input needed | Blocks |
|---|---|---|
| Active project | Work in `Biswa-Artifact`; preserve `Lab` | Nothing unless corrected |
| Roles | Owner manages publishing/sharing; editor edits drafts; viewer reads/comments | T06/T08 use this default |
| CAPTCHA | Reuse Turnstile; operator configures real keys privately | Live T10 verification |
| Original encryption key | Operator restores original privately; never paste it into task history | T00 and encrypted-data/startup checks |
| Paid plans | Preserve fixed-duration purchases and existing quotas/prices | Catalog changes require a separate decision |
| Test services | Need disposable PostgreSQL and provider sandbox/staging credentials | T11/T12/T15 integration checks |
| Production release | Prepare tested changes first; determine release environment when ready | Final deployment only |

### Removed unreachable source files — current session

These files had no path from the app entry point or registered routes in the import
traversal and had no pre-existing uncommitted changes. Dependencies have not been
blindly upgraded or mass-removed.

```text
frontend/src/components/DemoStudio.tsx
frontend/src/components/ShapeStories.tsx
frontend/src/components/ui/accordion.tsx
frontend/src/components/ui/alert-dialog.tsx
frontend/src/components/ui/alert.tsx
frontend/src/components/ui/aspect-ratio.tsx
frontend/src/components/ui/avatar.tsx
frontend/src/components/ui/badge.tsx
frontend/src/components/ui/breadcrumb.tsx
frontend/src/components/ui/calendar.tsx
frontend/src/components/ui/card.tsx
frontend/src/components/ui/carousel.tsx
frontend/src/components/ui/chart.tsx
frontend/src/components/ui/checkbox.tsx
frontend/src/components/ui/collapsible.tsx
frontend/src/components/ui/command.tsx
frontend/src/components/ui/context-menu.tsx
frontend/src/components/ui/drawer.tsx
frontend/src/components/ui/dropdown-menu.tsx
frontend/src/components/ui/form.tsx
frontend/src/components/ui/hover-card.tsx
frontend/src/components/ui/input-otp.tsx
frontend/src/components/ui/input.tsx
frontend/src/components/ui/label.tsx
frontend/src/components/ui/menubar.tsx
frontend/src/components/ui/navigation-menu.tsx
frontend/src/components/ui/pagination.tsx
frontend/src/components/ui/popover.tsx
frontend/src/components/ui/progress.tsx
frontend/src/components/ui/radio-group.tsx
frontend/src/components/ui/resizable.tsx
frontend/src/components/ui/scroll-area.tsx
frontend/src/components/ui/select.tsx
frontend/src/components/ui/separator.tsx
frontend/src/components/ui/sheet.tsx
frontend/src/components/ui/sidebar.tsx
frontend/src/components/ui/skeleton.tsx
frontend/src/components/ui/slider.tsx
frontend/src/components/ui/sonner.tsx
frontend/src/components/ui/switch.tsx
frontend/src/components/ui/table.tsx
frontend/src/components/ui/tabs.tsx
frontend/src/components/ui/textarea.tsx
frontend/src/components/ui/toggle-group.tsx
frontend/src/components/ui/toggle.tsx
frontend/src/components/ui/tooltip.tsx
frontend/src/hooks/use-mobile.tsx
frontend/src/lib/page-head.ts
frontend/src/lib/upload-rules.ts
```

### Progress ledger

| Date | Work | Result |
|---|---|---|
| 2026-12-01 | Codebase review and baseline checks | Findings and environmental limits recorded above |
| 2026-12-01 | Detailed implementation plan written before code changes | T00–T16 defined with priorities, dependencies and acceptance criteria |
| 2026-12-01 | Access, editor, library, collaboration, payment and storage implementation | Local changes described in current progress snapshot; staging remains pending |
| 2026-12-01 | Cleanup and local verification | 49 unused source files removed; stricter TypeScript checks; in-process HTTP tests added |
| 2026-12-01 | User added AFFiNE notebooks and ChatGPT/Claude access | T17–T19 added before implementation; choices requested; npm dependency lookup blocked |
| 2026-12-01 | User requested comprehensive progress documentation | Current status, files, verification, blockers, removals and next steps recorded |
| 2026-12-01 | Notebook workspaces and API access added | Plain-text notebook UI/storage/public snapshots, token lifecycle, OpenAPI and MCP bridge implemented locally |
| 2026-12-01 | User requested checkpoint before limits | Latest durable checkpoint added with exact Git status, limitations, completed checks and resume checklist |

---

## Historical task log — 2026-10-30

Updated: 2026-10-30. Scope: understand the checkout, complete confirmed integration
fixes, preserve existing behavior/data, verify locally, and document everything.
No deployment, production database migration, account/password change, real
payment, email, or storage operation was performed.

## Baseline and project understanding

- Latest commit: `3003e0c` (2026-10-12), admin login role/is_admin synchronization.
- Recent committed work: React SPA migration; auth/settings; draft/live publishing;
  signup/moderation; quotas; R2 verification; CodeMirror; editor layout; TLS/CORS;
  cache fixes; admin user management.
- The initial checkout already contained 26 modified/untracked entries, including
  BYOK AI, diagrams, pricing/payments, privacy/refund pages, UI and schema changes.
  This work was retained; no reset or commit was made.
- The user reports the current deployed version works. Production was not inspected.
  Findings below apply to this checkout, which can differ from deployed code.
- No dedicated backlog, AGENTS.md, or prior task journal was found. Earlier pending
  items were inferred from source and Git history, not an external task tracker.
- Source architecture: React 19/TypeScript/TanStack/Vite/CodeMirror; Express;
  PostgreSQL; R2 files; Cloudinary images; Gmail email; Gemini/OpenAI BYOK;
  server-generated CCTV/network diagram editor; Razorpay Orders checkout.

## Completed

- [x] Fix `C is not defined` in configuration exports. Reproduced before changing;
  application imports successfully after the fix.
- [x] Mount diagram/subscription routers before the main API router's final 404.
  Public pricing can load while the database is unavailable.
- [x] Forward asynchronous diagram-editor route errors to Express error handling.
- [x] Bind payment verification to the server-stored order owner and plan, amount,
  currency; use timing-safe signature comparison; reject missing configuration.
- [x] Fetch payment from Razorpay and require captured status plus matching order,
  amount and currency. Use request timeouts.
- [x] Activate payments transactionally on one PostgreSQL connection. Lock user and
  payment rows; link payment/subscription; repeated callbacks do not extend or
  reactivate subscriptions. Serialize cancellation/admin changes with activation.
- [x] Centralize effective plans, expiry, overrides and watermark decisions in
  `server/entitlements.js`; use for artifacts, publishing, diagram quotas, image
  counts/storage, R2 storage and usage/subscription responses.
- [x] Preserve existing free-user environment defaults and explicit admin limits,
  including zero. Expired users retain content and fall back to free quotas.
- [x] Make free pricing describe environment defaults. Admin grants of free remove
  paid access. Cancelled subscriptions defeat stale cached user plan fields.
- [x] Make force-all watermark apply to exempt users as well as paid users; use
  identical behavior in API and editor rendering.
- [x] Return max_diagrams/watermark_exempt in admin user listings.
- [x] Remove hardcoded bootstrap admin creation. Existing accounts/passwords are
  untouched; signup plus ADMIN_EMAIL remains the provisioning path.
- [x] Refuse incompatible legacy schema without dropping tables; remove startup's
  automatic approval of pending published artifacts.
- [x] Build frontend to regenerate diagrams/pricing/privacy/refund routes.
- [x] Handle diagram load/delete errors and zero diagram limits without invalid
  progress-bar calculations; reject invalid/nonpositive declared upload sizes.
- [x] Keep checkout processing state through the payment modal; recover on modal
  dismissal, failed payment, gateway loading failure, and verification failure.
- [x] Fix diagram editor toolbar rendering (undefined server-side helpers), JSON
  export identifier typo, failed-load handling, and HTML/script watermark escaping.
- [x] Replace stale architecture document; add README validation/deployment notes;
  add this task log and an `npm test` command.
- [x] Add isolated regression tests for entitlements, expiry, overrides, watermark,
  route reachability, payment ownership/plan/signature/capture/amount/replay, BYOK
  integrity, transaction commit/rollback, safe migration refusal, and editor HTML.

## Compatibility decisions

1. Free quotas are not silently reduced to the draft pricing catalog's previous
   hardcoded one-artifact limit. Existing environment defaults remain authoritative.
   Paid plans use catalog limits; admin overrides have highest priority.
2. Plan expiry does not remove content or unpublish existing pages. New operations
   enforce the effective quotas. Renewal replaces the active period; it does not
   accumulate unused days, consistent with the existing checkout behavior.
3. The latest subscription record is authoritative. Cached users.plan_id and expiry
   support older accounts only when no subscription record exists.
4. Payments purchase fixed-duration access. No recurring billing mandate or webhook
   processing was added. Verification requires captured payments; configure capture
   in Razorpay before testing checkout.
5. Password sharing, existing user passwords, AI secrets, and existing content are
   preserved. Database-dependent features continue to use the existing readiness
   gate. No secrets are recorded in this document or test fixtures.

## Validation

- Backend/application module loading: passed.
- Backend/test JavaScript syntax and `git diff --check`: passed on final source.
- Frontend production build and TypeScript: passed on final UI source.
- Final regression suite: **12 tests passed, 0 failed**, including transaction,
  migration, payment and diagram-template checks.
- Diagram editor: generated HTML and inline JavaScript parsed successfully after
  toolbar repair. This is not a real-browser interaction/export test.
- Dependency setup: frontend `npm ci --include=dev --ignore-scripts` succeeded;
  lockfile preserved. No dependency upgrade was requested.
- Tests mock PostgreSQL and Razorpay; they never connect to production services.
  HTTP regression tests use a temporary loopback port, requiring localhost access.
- Build emits existing large-chunk warnings for editor/3D assets; not a build error.

Commands:

```bash
npm test
cd frontend
npm run build
npx tsc --noEmit
```

## Release checks requiring deployment/test-service access

These are unverified checks, not claims of completed end-to-end integration.

- [x] Back up a staging database, apply additive startup migrations there, and verify
  real row locking/rollback/concurrent payment callbacks against PostgreSQL. Tests
  exercise transaction control with fixtures, not a running PostgreSQL server. — _disposable DB_
- [x] Test signup, verification email, login/reset, admin permissions, editing,
  autosave/version history, draft/live publishing, and password gates in a browser. — _e2e (email delivery BLOCKED)_
- [ ] **BLOCKED (credentials):** Test R2 presign/confirm/download and Cloudinary upload/delete with staging keys.
- [ ] **BLOCKED (provider keys):** Test both AI providers with user-supplied test keys and generation rollback.
- [x] Test diagram create/edit/reload and JSON/SVG/PNG/PDF exports in a browser,
  including free, paid, exempt and force-all watermark modes. — _headless Chromium_
- [ ] **BLOCKED (credentials):** Run Razorpay sandbox checkout through success/failure/retry/cancellation and
  administrator grant/revoke; confirm auto-capture. No real payment was made.
- [ ] **BLOCKED (domain):** Rebuild/deploy reviewed source, restart, and verify domain/TLS/subdomain routes.
  This session did not deploy or restart production.

## Product and follow-up observations

- [x] Review free environment quotas versus small paid plans: preserving existing
  free limits can mean Nano offers fewer artifacts than free. Decide the intended
  catalog before enabling live checkout; no silent free-user downgrade was made. — _paid ≥ free rule_
- [x] Define webhook/reconciliation and support recovery for payments captured when
  the customer closes checkout before the verification callback completes. The
  existing browser callback is still the activation trigger.
- [x] Existing signup UI uses an hCaptcha test key without server verification.
  Decide/configure the intended signup captcha integration. Existing report
  Turnstile behavior was not repurposed as part of the scoped integration fixes. — _Turnstile with server verification_
- [x] Existing JWT authorization checks active/banned state at login rather than on
  every protected request. Consider session revocation for existing sessions. — _checked every request + session version_
- [x] Existing quota checks use count/sum then write and are not fully serialized
  across concurrent uploads/creates. Hard concurrency guarantees need a separate
  reservation/locking design and PostgreSQL integration tests. — _serialized by user row lock_
- [x] Consider editor/3D bundle splitting after browser profiling. — _lazy chunks_
- [ ] **BLOCKED (operator task):** If an existing admin still uses the old bootstrap password, change it through
  account settings. This session did not alter any existing password.

## References

- Razorpay server-side verification guidance:
  https://github.com/razorpay/markdown-docs/blob/master/payments/payment-gateway/web-integration/hosted/integration-steps.md
- Current implementation overview: `ARCHITECTURE.md`.
- Operations and setup: `README.md`, `.env.example`, `deploy/`.

## Local launch attempt — 2026-10-30

- `npm start` stops because `.env` lacks `KEY_ENCRYPTION_SECRET`.
- A read-only database check confirmed 2 encrypted AI keys already exist. A new
  encryption secret was not generated, to preserve access to those records.
- Restore the original secret into the local `.env` before starting the backend.
- Built frontend preview started at `http://127.0.0.1:4173/`. This preview serves
  the interface only; backend authentication/data features are not available.
- No account password was reset and no schema migration was run in this attempt.

## Headless server restart — 2026-10-30

- Located existing Docker Compose container `biswa-artifacts`, publishing port 3000
  on all interfaces, using this repository's docker-compose.yml.
- Rebuilt the working-tree frontend successfully. Restarted the existing application
  container using its original image; the newer source was not deployed because
  it requires the missing encryption secret. Container configuration also lacks it.
- Remote addresses: LAN `http://192.168.10.101:3000/`; Tailscale
  `http://100.94.92.105:3000/` (requires access to the respective network).
- Both addresses returned HTTP 200 during network verification. No secrets or
  passwords were changed. This supersedes the preview-only access information.
