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

Create a notebook (pick a template first) and write in one of three tabs: **Rich** — a block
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

## Page design, presenting and the mini note

The page sits in the middle like a sheet of paper. The notebook list is a
collapsible side panel, and one slim sticky toolbar holds Share, Comments,
Style, Present, Pop out and More (fullscreen, focus mode, float above other
apps, comment on selection, save, publish, delete). Shortcuts: `F` fullscreen,
`Ctrl/Cmd+S` save, `Esc` leaves focus mode.

**Page style** (`notebooks.page_style`, JSONB): width (narrow / normal / wide /
full), page colour (presets or custom; the text colour is chosen automatically
to reach WCAG AA contrast), paper (plain / lined / grid / dots), and a
background image from the person's own image library with opacity 0–100 %,
fit (cover / fit / tile) and blur 0–20 px. Owners and editors change it with
`PATCH /api/notes/notebooks/:id/style`; viewers see it. The server validates
with `shared/page-style.mjs` and always takes the image URL from the `images`
table: a new image must belong to the caller (an editor may keep the image
already on the notebook). It doesn't change the text revision. With "Use this
style on the published page" (`publish`, default on), Publish copies it to
`live_style` and the public page renders it as plain CSS (no scripts).

**Templates:** Blank, Meeting notes, Project plan, Lesson plan, Journal, Weekly
planner, Checklist (`shared/note-templates.mjs`), each with text and a page
style, chosen in the New notebook dialog (`POST /api/notes/notebooks` with
`template`). "Save as template" (Style panel) keeps the notebook's text and
style in `notebook_templates` (private, up to 50 per person; someone else's
background image is dropped). `GET/POST /api/notes/templates`,
`DELETE /api/notes/templates/:id`. These routes are browser-only; API tokens
can pass `template` when creating a notebook.

**Present:** the notebook becomes 16:9 slides, split at every `---` line and
before every heading of the top level used (H1, else H2); code fences never
split (`shared/slides.mjs`). Big type, page style kept. Arrow keys, Page Up/Down
(clickers), space and swipe move between slides; the presenter bar shows the
slide count and a timer (click to pause). Drawing: pen (pressure-aware with a
stylus), highlighter, laser pointer, eraser, 7 colours, undo (`Z`), clear (`C`).
Drawings are kept per slide while presenting and are temporary unless "Save
drawing to notebook" is used, which uploads a PNG to the image library and
appends it as `![Drawing, slide N](url)`. Markdown images are https only.

**Presenting in Teams, Meet or Zoom:** "Present in a new window" opens a clean
popup ("Neronote – Presenting") to pick in the meeting app's share-window
option; the in-app guide lists the steps for each app. Direct in-meeting apps
(Zoom Apps, Meet add-ons, Teams apps) need store approval and are not built.

**Mini note:** "Pop out" saves pending edits and moves the notebook into a small
floating window that stays open while moving around the studio (mounted in
`__root.tsx`). Drag it, resize it from the corner, release near a corner to dock
it, minimise it. Editing follows the role (Markdown, autosave, revision
checks). "Float above other apps" uses Document Picture-in-Picture (Chrome/Edge
116+) so the note stays on top of other apps, including a Teams/Zoom call;
other browsers keep the in-app window. While popped out, the main page shows
"Bring it back" and reloads the note when the mini note closes.

## Code map

- API: `server/routes/notes.js`.
- Public rendering: `server/services/notebook-sites.js`.
- Namespace coordination: `server/services/subdomains.js`.
- UI: `frontend/src/routes/notes.tsx`; rich editor `frontend/src/components/RichNotebookEditor.tsx`
  and `frontend/src/lib/affine.ts`; renderer `shared/markdown.mjs`.
- Page design: `shared/page-style.mjs`, `shared/note-templates.mjs`, `shared/slides.mjs`,
  `server/services/note-style.js`, `frontend/src/lib/note-style.ts`,
  `frontend/src/components/notes/{StylePanel,TemplatePicker,PresentMode,DrawingLayer,ExternalWindow,MiniNote}.tsx`,
  `frontend/src/lib/mini-note.ts`.
- Username UI: `frontend/src/components/UsernameSettings.tsx`.
- AI/API access: `docs/AI-INTEGRATION.md`.

## Verification

`npm run test:e2e` covers private-by-default notebooks, revision conflicts,
Markdown public snapshots (including script escaping and CSP), private redirects,
cross-user denial and the shared artifact/workspace namespace. The Rich editor's
Markdown round trip, autosave, style isolation and dark mode were checked in
headless Chromium. `test/page-style.test.js` covers style validation, contrast,
CSS safety, templates, slide splitting and Markdown images; the e2e "page
design" scenario covers role checks, own-images-only, templates and the
published style. Wildcard DNS/TLS for workspace subdomains must be verified on
the real domain.
