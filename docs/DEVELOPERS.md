# Developer guide

Connect Claude, ChatGPT or your own code to a Biswa user's studio to list,
create and update **artifacts, notebooks and diagrams**. The same guide is
available in the app at `/developers` (generated from the live catalogue at
`GET /api/integration`).

## How connections work

| Surface | URL | Use it for |
|---|---|---|
| Hosted MCP server | `https://YOUR-DOMAIN/mcp` | Claude (web, desktop, Code) and ChatGPT connectors |
| REST API + OpenAPI 3.1 | `https://YOUR-DOMAIN/api/openapi.json` | ChatGPT GPT Actions, scripts, client generators |
| Local stdio MCP adapter | `scripts/mcp-server.js` | Claude Desktop, Cursor and other local MCP apps (sign-in link built in) |

All three run the **same tool list** (`server/services/integration-schema.js`)
through the **same REST routes**, so permissions, ownership checks, quotas and
plan rules are identical everywhere.

## Connect an assistant (end users)

Users open **Settings → Connect Claude & ChatGPT**, copy the MCP URL and:

- **Claude (web/desktop):** Settings → Connectors → *Add custom connector* →
  paste the URL → *Connect* → sign in to Biswa → choose permissions.
- **Claude Code:** `claude mcp add --transport http biswa https://YOUR-DOMAIN/mcp`,
  then `/mcp` → *Authenticate*.
- **ChatGPT:** Settings → Apps & Connectors → Advanced → *Developer mode* →
  *Create* → paste the URL, authentication *OAuth* (plan-dependent feature).

Connected apps are listed in the same panel and can be disconnected; that
revokes the token immediately.

## Authentication

### OAuth 2.1 (apps and connectors)

- Discovery: `GET /.well-known/oauth-protected-resource/mcp` (RFC 9728) →
  `GET /.well-known/oauth-authorization-server` (RFC 8414).
- **Dynamic Client Registration** (RFC 7591): `POST /oauth/register` with
  `client_name` and `redirect_uris` (https, or `http://localhost`). Public
  clients (`token_endpoint_auth_method: none`, the default) get no secret.
- Authorization code flow at `/oauth/authorize`; **PKCE S256 is required for
  public clients**. Codes are single-use and expire after 5 minutes.
- `POST /oauth/token`: `authorization_code` and `refresh_token` grants.
  Access tokens last 30 days; refresh tokens 180 days and rotate on use.
- The user chooses the permissions on the consent screen. If the client asks
  for no scope, read+write (no publish) is pre-selected.
- One active token per user per app; re-connecting replaces it.
- Operator-registered confidential clients (e.g. a GPT Action) can be added with
  `OAUTH_CLIENTS` — see [AI-INTEGRATION.md](AI-INTEGRATION.md).

### Sign-in link (device flow, RFC 8628)

For tools that cannot receive a browser redirect (terminal tools, the local
MCP adapter, agents):

1. `POST /oauth/device_authorization` with `client_id=biswa-cli` (built-in
   public client; any registered client may also be used).
2. Show the user `verification_uri_complete` (e.g. `https://YOUR-DOMAIN/device?code=ABCD-EFGH`)
   and the `user_code`. Codes expire after 10 minutes.
3. Poll `POST /oauth/token` with
   `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`
   and `client_id` every `interval` seconds. Responses: `authorization_pending`,
   `slow_down`, `access_denied`, `expired_token`, or the tokens.
4. The user signs in at `/device`, checks the code, picks permissions and
   approves. Device codes are single-use.

The local adapter (`scripts/mcp-server.js`) does all of this automatically:
without a token it exposes a `sign_in` tool that returns the link, captures the
token when approved, saves it to `~/.config/biswa/credentials.json` (mode 600),
refreshes it before expiry and notifies the client that the tool list changed.
Terminal: `node scripts/mcp-server.js login | status | logout`.

### Personal API tokens (scripts)

Settings → AI and API access → choose scopes → copy the token once. Send
`Authorization: Bearer biswa_…`. The number of active tokens is a plan rule.

### Scopes

| Scope | Allows |
|---|---|
| `artifacts:read` | Read your artifacts, drafts and usage |
| `artifacts:write` | Create, edit and delete your artifacts |
| `artifacts:publish` | Publish and unpublish artifacts on public URLs |
| `notes:read` | Read your notes workspace and notebooks |
| `notes:write` | Create, edit and delete notebooks |
| `notes:publish` | Publish and unpublish notebooks on public URLs |
| `diagrams:read` | Read your diagrams |
| `diagrams:write` | Create, edit and delete your diagrams |

## MCP server

- Transport: Streamable HTTP, `POST /mcp` with a JSON-RPC 2.0 message (or a
  batch of up to 20). Responses are JSON; there is no server-initiated stream
  (`GET /mcp` returns 405).
- Protocol versions: `2025-06-18` (preferred), `2025-03-26`, `2024-11-05`.
- Methods: `initialize` (returns the AI instructions), `ping`, `tools/list`
  (only tools allowed by the token's scopes), `tools/call`.
- Missing or invalid token → `401` with
  `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`.
- Rate limit: 240 MCP requests per minute per user, plus the API's 120
  requests per minute per user for the underlying calls.
- Tool results: `content[0].text` is the JSON response; successful object
  responses are also in `structuredContent`; failures set `isError: true` and
  include the HTTP status.

```bash
curl -s https://YOUR-DOMAIN/mcp \
  -H "Authorization: Bearer $BISWA_TOKEN" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_notebooks","arguments":{}}}'
```

## Tool reference

| Tool | Endpoint | Scope | Notes |
|---|---|---|---|
| `get_help` | `GET /api/help` | none (public) | Setup guides, fixes for common errors and ready-made prompts. Optional `topic`. |
| `get_usage` | `GET /api/usage` | `artifacts:read` | Show your plan, usage and limits (artifacts, live sites, diagrams, storage). Check before creating many items. |
| `list_artifacts` | `GET /api/artifacts` | `artifacts:read` | List your artifacts and ones shared with you, with publish status and quota. |
| `get_artifact` | `GET /api/artifacts/{id}` | `artifacts:read` | Read an artifact: pages (HTML), CSS, JS and status. |
| `create_artifact` | `POST /api/artifacts` | `artifacts:write` | Create a private draft artifact from a starter template. Then call update_artifact to write its code. |
| `update_artifact` | `PUT /api/artifacts/{id}` | `artifacts:write` | Replace the draft pages of an artifact. Send ALL pages (missing pages are removed; index.html is required). name, css and js are optional — omitted ones keep their current value. Does not publish. |
| `delete_artifact` | `DELETE /api/artifacts/{id}` | `artifacts:write` | Permanently delete an artifact you own. Ask the user to confirm first. |
| `publish_artifact` | `POST /api/artifacts/{id}/publish` | `artifacts:publish` | Publish the current draft to https://<subdomain>.<domain>. Makes it public — ask the user first. |
| `unpublish_artifact` | `POST /api/artifacts/{id}/unpublish` | `artifacts:publish` | Take a published artifact offline (the draft is kept). |
| `get_workspace` | `GET /api/notes/workspace` | `notes:read` | Read your notes workspace (name and URL slug). 404 means none exists yet. |
| `create_workspace` | `POST /api/notes/workspace` | `notes:write` | Create your private notes workspace (idempotent: returns the existing one). |
| `rename_workspace` | `PATCH /api/notes/workspace` | `notes:write` | Change the workspace display name and URL slug. Every notebook URL changes — confirm with the user first. |
| `list_notebooks` | `GET /api/notes/notebooks` | `notes:read` | List your notebooks with revision and publish status. |
| `get_notebook` | `GET /api/notes/notebooks/{id}` | `notes:read` | Read a notebook (Markdown body) and its current revision. Always read before updating. |
| `create_notebook` | `POST /api/notes/notebooks` | `notes:write` | Create a private notebook. Then call update_notebook to write its Markdown. |
| `update_notebook` | `PUT /api/notes/notebooks/{id}` | `notes:write` | Save a notebook: title, slug and full Markdown body, with the revision you last read. 409 means it changed — re-read and merge, never overwrite blindly. |
| `delete_notebook` | `DELETE /api/notes/notebooks/{id}` | `notes:write` | Permanently delete a notebook. Ask the user to confirm first. |
| `publish_notebook` | `POST /api/notes/notebooks/{id}/publish` | `notes:publish` | Publish a snapshot of the notebook at its public URL. Ask the user first. |
| `unpublish_notebook` | `POST /api/notes/notebooks/{id}/unpublish` | `notes:publish` | Remove the public snapshot (the private notebook is kept). |
| `list_diagrams` | `GET /api/diagrams` | `diagrams:read` | List your diagrams. |
| `get_diagram` | `GET /api/diagrams/{id}` | `diagrams:read` | Read a diagram with its nodes and edges. |
| `create_diagram` | `POST /api/diagrams` | `diagrams:write` | Create a diagram (counts toward the plan’s diagram limit). |
| `update_diagram` | `PUT /api/diagrams/{id}` | `diagrams:write` | Update a diagram’s title and/or full data (nodes and edges replace the old ones). |
| `delete_diagram` | `DELETE /api/diagrams/{id}` | `diagrams:write` | Permanently delete a diagram. Ask the user to confirm first. |

Content formats:
- **Artifact pages** — `[{"n":"index.html","h":"<body HTML>"}]`, plus `css` and `js` strings.
  `update_artifact` replaces all pages. Size is limited per plan (artifactKB).
- **Notebook body** — Markdown (headings, lists, task lists, quotes, code, links).
  Saves require the last-read `revision`; `409` means re-read and merge.
- **Diagram data** — Diagram content (version 2): {"nodes":[{"id","shape","icon"?,"label","x","y","w"?,"h"?,"fill"?,"stroke"?,"textColor"?,"fontSize"?,"meta"?:{"ip","model","url","notes"}}],"edges":[{"id","from","to","label"?,"style"?,"arrow"?,"routing"?,"color"?,"fromSide"?,"toSide"?}]}. shape: rect, rounded, ellipse, diamond, parallelogram, hexagon, cylinder, document, cloud, note, text, icon. When shape is "icon", icon is required: internet, router, switch, firewall, wifi, load-balancer, server, database, storage, cloud, container, function, queue, api, laptop, desktop, phone, tablet, printer, camera, recorder, iot, user, users, mail, lock, code, globe, chart, gear. style: solid/dashed/dotted; arrow: end/start/both/none; routing: orthogonal/straight/curved; colours are hex (#rrggbb). Node ids/edge ids: letters, digits, _ or -. x/y are the top-left corner in canvas pixels; space nodes ~200px apart. Limits: 500 nodes, 1000 edges. Old-format diagrams are converted automatically.
  Invalid shapes/icons/colours/links are rejected with a message naming the
  exact field (e.g. `nodes[2].icon must be one of: …`).

## AI instructions

Sent automatically as the MCP `instructions` and in the OpenAPI description.
Paste them into a custom GPT's *Instructions* when using Actions:

```text
You are connected to the user's Biswa Artifacts studio. You can only see and change this user's own artifacts, notebooks and diagrams (plus artifacts others explicitly shared with them).

Rules:
- Read before you write: call get_notebook / get_artifact / get_diagram first and send back the revision or full content you read.
- update_artifact replaces ALL pages: include every page you want to keep. Page bodies are HTML without <html>/<head>; put styles in css and scripts in js. External scripts and network calls to this platform are not allowed.
- Notebook bodies are Markdown. On HTTP 409, re-read the notebook, merge the user's newer text, then save — never overwrite blindly.
- Diagrams use the documented node shapes and icons only (see the create_diagram data description); lay nodes out left-to-right about 200px apart and connect them with edges. update_diagram replaces all nodes and edges, so send the full set.
- update_artifact keeps the current name, CSS and JS when you omit them; it always replaces the pages, and index.html must be included.
- Publishing makes content public on the internet. Only publish, unpublish or delete after the user clearly asks or confirms.
- Respect plan limits: if a call fails with a limit message, tell the user instead of retrying. Use get_usage to check limits.
- Never ask the user for passwords, API keys or secrets; this connection cannot access them.
- After creating or publishing, tell the user what you did and give them the URL from the response.
```

## Data isolation (security model)

- Every token belongs to exactly one user. Every route filters by that user:
  another user's artifact, notebook or diagram id returns **404**.
- The only cross-user access is an artifact whose owner explicitly shared it
  (viewer/editor). Publishing, deleting, sharing and transfer stay owner-only.
- Tokens are limited to the tool endpoints above. Passwords, Secret Keeper,
  billing, admin, AI keys, account settings and token management are never
  reachable — the allowlist is derived from the tool list itself.
- MCP calls are dispatched in-process to the normal REST routes with the
  caller's token; the MCP layer never queries user data directly.
- Revoking a token or disconnecting an app takes effect on the next request;
  banned/deactivated users lose all access.
- Covered by `npm run test:e2e` ("isolation" scenario: 25 cookie/API attempts
  and 8 MCP attempts by a second user, all refused; data verified unchanged).

## Errors

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Missing/expired/revoked token — reconnect |
| 402 | Limit reached (`code: "LIMIT_REACHED"`, see below) or needs a paid plan |
| 403 | Missing permission, or not the owner |
| 404 | Not found, or not yours |
| 409 | Revision conflict or name taken |
| 413 | Artifact larger than the plan allows (also `LIMIT_REACHED`) |
| 429 | Rate limited, or daily AI limit (`LIMIT_REACHED`) |

### Limit reached

Every plan limit answers with the same body, so apps and assistants can tell the
user what happened and where to get more:

```json
{
  "error": "Limit reached: you have used 2 of 2 artifacts on your plan. ...",
  "code": "LIMIT_REACHED",
  "limit": {
    "key": "artifacts", "label": "artifacts", "used": 2, "max": 2, "unit": "",
    "upgradeUrl": "https://biswa.io/pricing?limit=artifacts",
    "addons": ["artifact_week", "artifact_pack"],
    "manageUrl": "https://biswa.io/artifacts"
  }
}
```

Keys: `artifacts`, `published`, `diagrams`, `images`, `imageMB`, `fileMB`,
`collaborators`, `notebooks`, `apiTokens`, `aiPerDay`, `artifactKB`. Through MCP
the tool error text adds a note telling the assistant not to retry and to give
the user the upgrade link. The web app opens its "Limit reached" dialog for any
response with this code.

## Code map

| File | Purpose |
|---|---|
| `server/services/integration-schema.js` | Tools, scopes, AI instructions, OpenAPI |
| `server/services/api-tokens.js` | Token auth + allowlist derived from tools |
| `server/routes/mcp.js` | Hosted MCP server |
| `server/routes/oauth.js` | OAuth server, dynamic registration, connections |
| `server/services/internal-request.js` | In-process dispatch used by MCP |
| `scripts/mcp-server.js` | Local stdio MCP adapter |
| `frontend/src/components/AiConnections.tsx` | Settings → Connect panel |
| `frontend/src/routes/developers.tsx` | In-app developer docs |
| `frontend/src/routes/oauth.authorize.tsx` | Consent screen |
| `frontend/src/routes/device.tsx` | Sign-in-link approval page |
| `server/services/diagram-schema.js` + `shared/diagram-catalog.json` | Diagram format, shapes, icons, validation |
| `server/services/lifecycle.js` + `routes/lifecycle.js` | Plan expiry: grace, offline, archive, purge (opt-in), export ZIP |
| `server/services/status-pages.js` | Animated pages for sites that cannot be shown |
| `server/services/profile.js` | Profile detail rules and picture byte-checks |

## Profile

`PUT /api/settings/profile` takes `full_name`, `email` and, optionally, `bio`
(280), `phone`, `company`, `location`, `website`. Keys that are not sent stay
unchanged. Phone keeps digits and a leading `+` (7–15 digits) and is only ever
returned to its owner. Websites must be `http(s)`; `https://` is added when no
scheme is given.

`PUT /api/settings/avatar` takes the raw picture bytes (at most 300 KB). Only
PNG, JPEG and WebP are accepted, identified by their bytes, not the declared
type (SVG and GIF are refused). The app crops to 256×256 before upload.
`DELETE /api/settings/avatar` removes it. Pictures are served from
`GET /api/avatars/:userId?v=<avatar_version>` with `nosniff`, a no-script CSP
and a one-year cache, since the version changes on every update.

## Secret Proxy

Call an API that needs a key from a published HTML/CSS/JS project without
exposing the key. The key stays in **Secrets** (AES-256-GCM); the site calls
its own `/__proxy/<name>/…` and the server adds the key.

```js
// in the page's JavaScript, on https://<sub>.biswa.io
const res = await fetch("/__proxy/weather/weather?q=Pune&units=metric");
const data = await res.json();
```

Set it up in the editor → **Secrets** (owner only):

| Field | Meaning |
|---|---|
| Name | URL name: `/__proxy/<name>/` (lowercase, digits, hyphens) |
| API base URL | `https://` public host; calls can only go below this path |
| Secret | One of your Secrets |
| Key goes in | A header (`Authorization: Bearer {{secret}}`, `X-API-Key: {{secret}}`, …) or a query parameter (`?key=`) |
| Methods | Which of GET, POST, PUT, PATCH, DELETE are allowed |
| Limits | Calls per visitor per minute (1–600) and per day (capped by plan) |
| Other origins | Optional extra `https://` sites allowed to call it (CORS) |

**Safety rules (enforced server-side):**
- Upstream must be `https` on port 443, a public host (never private,
  loopback, link-local, CGNAT, cloud metadata or this platform). DNS is
  resolved and checked by the server and the checked address is the one used,
  so DNS rebinding can't redirect a call inside.
- Paths can't leave the base (`..`, encoded dots/slashes, backslashes are
  refused); visitors can't set or override the key's query parameter.
- Forwarded request headers: `content-type`, `accept`, `accept-language`,
  `if-none-match`, `if-modified-since` only. Never cookies or auth headers.
- Redirects aren't followed. Bodies: 1 MB up, 5 MB down. 15 s timeout.
- Responses can't set cookies, are `no-store`, and are sandboxed if opened
  directly. If the upstream echoes the key, it is replaced with `[redacted]`.
- Browser calls from other sites are refused unless listed. Each visitor is
  limited per minute; each proxy per day. Errors are JSON: `{ error, code }`
  with codes `NOT_FOUND`, `ORIGIN`, `PLAN`, `NO_SECRET`, `RATE_MINUTE`,
  `RATE_DAY`, `REDIRECT`, `TIMEOUT`, `TOO_LARGE`, `PRIVATE_ADDRESS`, `UPSTREAM`.

| Plan | Proxies | Calls per day, per proxy |
|---|---|---|
| Free | 1 | 200 |
| Nano | 3 | 1 000 |
| Mini Creator | 5 | 2 000 |
| Creator | 10 | 5 000 |
| Creator Plus | 20 | 10 000 |
| Professional | 30 | 25 000 |
| Studio | 50 | 50 000 |
| Business | 100 | 100 000 |

**AI assistants (MCP / API tokens)** get `list_secret_proxies` (read-only,
`artifacts:read`) so they can write code that calls your proxies. They can't
create or change proxies: that would let them point one of your keys at a
server of their choosing.

API (signed in, owner): `GET/POST /api/artifacts/:id/proxies`,
`PATCH/DELETE /api/proxies/:id`, `POST /api/proxies/:id/test`
(`{ method, path, body }` → `{ ok, status, ms, body }`).

## Neronote sharing

Notes is now called **Neronote** in the interface (URLs and `/api/notes/*`
paths are unchanged, so old links and connectors keep working).

The owner of a notebook can share it with other Biswa Artifacts accounts:

| Role | Can |
|---|---|
| Can view | read the notebook and its comments |
| Can comment | + add comments (optionally quoting a passage) and replies, resolve own threads |
| Can edit | + change the title and text, resolve any thread |
| Owner | + invite, change roles, remove people, publish, change the URL, delete |

- People per notebook follow the plan's collaborator limit (Team Seat adds 3).
- Anyone who isn't a member gets 404, so a notebook's existence isn't revealed.
- Saves use revisions: a stale save gets 409. Open copies check
  `GET /api/notes/notebooks/:id/head` every 15 s and refresh themselves when
  they have no unsaved edits.
- Members can leave; the owner can remove anyone. Deleting a notebook deletes
  its members and comments.

API (signed in): `GET /api/notes/shared`,
`GET/POST /api/notes/notebooks/:id/members`, `PATCH/DELETE …/members/:userId`,
`GET/POST /api/notes/notebooks/:id/comments`, `PATCH/DELETE …/comments/:cid`.

AI assistants (MCP / API tokens) get `list_shared_notebooks`,
`list_notebook_comments` and `add_notebook_comment`, and `get_notebook` /
`update_notebook` work on shared notebooks within the user's role. Member
management is never available to tokens.
