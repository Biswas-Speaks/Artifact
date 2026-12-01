# Notes and workspaces

Status (2026-12-01): workspaces, notebooks, Markdown editing with live preview,
the embedded **AFFiNE (BlockSuite) rich editor**, private/public routing and
username controls are implemented and covered by end-to-end tests against
PostgreSQL. Notebooks are stored as Markdown whichever editor is used.

## User workflow

Open Notes in the studio and create your workspace. A random name combines a color,
an animal and a random suffix, for example `blue-jackal-a1b2c3`. The suffix reduces
collisions; server checks coordinate workspace and artifact subdomain claims.

Workspace Settings lets you change the display name and URL slug. Changing the
slug changes every notebook URL; old links do not redirect or reserve the old name.
The confirmation explains this. Notebook URL names are editable individually.
Account usernames can be changed separately in Settings and do not affect URLs.

Create a notebook and write in one of three tabs: **Rich (AFFiNE)** — a block
editor (headings, lists, to-dos, quotes, code, links); **Markdown** — the raw
text; **Preview** — the rendered page. Changes autosave after a short pause.
The last chosen editor is remembered per browser. A revision number prevents
silent overwrites when another tab/API client has saved a newer version. Keep your
local text if a conflict occurs, reload the latest version, and reconcile the edits.

Notes are private by default. Publication requires verified email and an explicit
Publish action. The published text/title are snapshots; saving draft changes does
not update that snapshot. Use Publish update to replace it, or Unpublish to remove
public access while retaining the private notebook.

## URLs and privacy

Public URL shape: `https://workspacename.biswa.io/notebookname` (domain/protocol/port
follow application configuration). A workspace root lists only public notebooks
with short excerpts.
Private/unknown notebook paths redirect to the main app, where the existing login
and owner-scoped API determine access. Session cookies are not broadened to all
subdomains. Public pages render Markdown through `shared/markdown.mjs`, which
escapes all HTML and only links to http(s), mailto, site-relative and in-page
URLs; the page CSP forbids scripts (`default-src 'none'`).

Workspace and artifact names share a namespace. Both claim paths take a PostgreSQL
transaction advisory lock before checking the two tables. Existing artifact URLs
are preserved. Wildcard DNS/TLS must already route subdomains to the application.

## Data and limits

- `note_workspaces`: one workspace per user, unique slug and display name.
- `notebooks`: title, slug, Markdown body, revision, publication flag, public
  snapshot fields and timestamps; unique notebook slug within a workspace.
- Notebook count is a plan rule (Free: `MAX_NOTEBOOKS_PER_USER`, default 100;
  paid plans 200–10,000). `MAX_NOTEBOOK_BYTES=1000000` (UTF-8 bytes) per body.
- Notebook creation is serialized per user. Updates use revision matching.
- Deleting a notebook is permanent; notebook version history is not implemented.
- Notes currently have no collaborator UI or real-time collaborative editing.

## AFFiNE editor

The Rich tab embeds the BlockSuite page editor used by AFFiNE
(`@blocksuite/presets`, `@blocksuite/blocks`, `@blocksuite/store` 0.19.5,
`@toeverything/theme` 1.1.23; AFFiNE/BlockSuite © toeverything, MPL-2.0).

- **Persistence:** on open, the stored Markdown is imported into a BlockSuite doc;
  every edit is exported back to Markdown (debounced) and saved through the
  normal notebook API with revision checks. No editor-specific data is stored, so
  the API, MCP tools and public pages are unchanged and existing notes needed no
  migration.
- **Loading:** `frontend/src/lib/affine.ts` is a separate ~6 MB (1.6 MB gzip)
  chunk loaded only when the Rich tab opens. If it fails to load, the page shows
  an error and switches to the Markdown tab.
- **Theme:** the editor follows the app's light/dark toggle via `data-theme`.
- **Pinned versions:** 0.19.5 is the last release with the embeddable presets
  API. Its published dependency range pulls an incompatible `@blocksuite/icons`,
  so `frontend/package.json` overrides it to `2.1.75`.
- **CSS isolation:** BlockSuite injects light-DOM component styles globally;
  `reference-alias-popup` ships bare `input {}` rules. A Vite plugin
  (`scopeBlockSuiteLeaks` in `vite.config.ts`) scopes them at build time and
  warns if upstream changes.
- **Limits:** page (document) mode only — no whiteboard/edgeless mode,
  attachments, images upload, or real-time multi-user editing. Content that
  Markdown cannot represent (e.g. block colours) is not preserved.
- **Security advisories:** `npm audit` reports advisories inside BlockSuite's
  dependency tree (zod 3, file-type, minimatch, KaTeX). They run only in the
  author's own browser on their own content; fixing them requires BlockSuite
  majors without the embeddable API. Re-evaluate when upgrading.

Upstream references:
- https://blocksuite.io/guide/quick-start
- https://github.com/toeverything/AFFiNE

## Code map

- API: `server/routes/notes.js`.
- Public rendering: `server/services/notebook-sites.js`.
- Namespace coordination: `server/services/subdomains.js`.
- UI: `frontend/src/routes/notes.tsx`; rich editor `frontend/src/components/RichNotebookEditor.tsx`
  and `frontend/src/lib/affine.ts`; renderer `shared/markdown.mjs`.
- Username UI: `frontend/src/components/UsernameSettings.tsx`.
- AI/API access: `docs/AI-INTEGRATION.md`.

## Verification

`npm run test:e2e` covers private-by-default notebooks, revision conflicts,
Markdown public snapshots (including script escaping and CSP), private redirects,
cross-user denial and the shared artifact/workspace namespace. The Rich editor's
Markdown round trip, autosave, style isolation and dark mode were checked in
headless Chromium. Wildcard DNS/TLS for workspace subdomains must be verified on
the real domain.
