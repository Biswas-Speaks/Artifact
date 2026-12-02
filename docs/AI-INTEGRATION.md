# ChatGPT, Claude and API access

Status: scoped API tokens, OAuth 2.1 sign-in (with dynamic client
registration), a **hosted MCP server at `/mcp`** for Claude and ChatGPT
connectors, an OpenAPI schema and an MCP stdio bridge are implemented and
tested end-to-end against PostgreSQL. For the complete reference (tools,
scopes, AI instructions, isolation model) see [DEVELOPERS.md](DEVELOPERS.md).
Simplest path for users: Settings → Connect Claude & ChatGPT → paste the MCP
URL into the assistant. Connections from a real ChatGPT GPT and a real Claude client still
need to be tried once on the deployed domain.

## Authentication

1. Sign in to Biswa Artifacts using the existing browser login.
2. Open Settings → AI and API access.
3. Create a named token for one integration. Select only the scopes it needs.
4. Copy the token immediately. The server stores its SHA-256 hash, not the token.
5. Store it privately in the client configuration. Never include it in prompts,
   published notes, source code, screenshots, or task logs.

The UI creates 90-day tokens. The API accepts 1–365 days and at most 20 active
tokens per account. Revocation takes effect on the next request. Banned/inactive
accounts cannot use existing tokens. Requests are limited to 120/minute per user
per application process. This limiter is not distributed across multiple servers.

Send requests to the main application origin, not an artifact/workspace subdomain:

```http
Authorization: Bearer <your-private-biswa-token>
Content-Type: application/json
```

| Scope | Permitted operations |
|---|---|
| `artifacts:read` | List owned/shared artifacts and read accessible drafts |
| `artifacts:write` | Create drafts, update allowed drafts, delete owned artifacts |
| `artifacts:publish` | Publish/unpublish owned artifacts |
| `notes:read` | Read workspace, notebook lists and notebook content |
| `notes:write` | Create/rename workspace; create/update/delete owned notebooks |
| `notes:publish` | Publish/unpublish owned notebook snapshots |

Scopes never bypass ownership, collaborator role, account-state, quota or verified
email checks. Tokens cannot manage other tokens, accounts, administration, payment
settings, stored secrets or AI provider keys. Browser sessions continue to use
host-only HttpOnly cookies. Do not copy those cookies into an AI client.

## ChatGPT: custom GPT Actions

The application serves its schema at `GET /api/openapi.json`, using `SITE_URL` as
the server origin. Configure a publicly reachable HTTPS staging/production origin.

In a custom GPT supporting Actions:

1. Import the schema from `https://YOUR-DOMAIN/api/openapi.json`.
2. Choose API Key authentication and Bearer mode.
3. Supply the dedicated Biswa token privately in the action configuration.
4. Use instructions that require confirmation before publication, deletion or
   workspace renaming. Read the current notebook revision before updating it.
5. Test read-only access first, then create/update a private test artifact/notebook.

The schema marks writes as consequential. Feature availability depends on your
ChatGPT account/workspace. A configured API key acts as its owner: for a GPT that
other people use, configure **OAuth** instead (below) so each person signs in to
their own Biswa account.

### OAuth (per-user sign-in)

Biswa is an OAuth 2.0 authorization server (authorization code, optional PKCE
S256, rotating refresh tokens). Metadata: `GET /.well-known/oauth-authorization-server`.

1. Generate a client secret: `openssl rand -hex 32`.
2. Register the client in the server environment and restart:

   ```dotenv
   OAUTH_CLIENTS='[{"id":"chatgpt","name":"ChatGPT","secret":"<secret>","redirect_uris":["https://chatgpt.com/aip/g-XXXX/oauth/callback","https://chat.openai.com/aip/g-XXXX/oauth/callback"]}]'
   ```

   Use the exact callback URL(s) ChatGPT shows after you save the OAuth settings
   (update `OAUTH_CLIENTS` and restart if the GPT id changes). Redirect URIs must
   be HTTPS (HTTP only for localhost). Invalid JSON stops the server at startup.
3. In the GPT Action, choose **OAuth** and set: Client ID `chatgpt`, Client Secret,
   Authorization URL `https://YOUR-DOMAIN/oauth/authorize`, Token URL
   `https://YOUR-DOMAIN/oauth/token`, Scope e.g. `artifacts:read artifacts:write notes:read notes:write`,
   Token exchange method: default (POST) or Basic — both are accepted.

Users see a consent screen listing the requested permissions; email verification
is required to approve. Each approval issues a scoped API token (30-day access,
180-day rotating refresh) and replaces that user's previous token for the same
client; OAuth tokens do not count toward the plan's API-token limit. Users can
disconnect an application by revoking its "OAuth: …" token in Settings, which
also invalidates its refresh token.

Official references:
- https://developers.openai.com/api/docs/actions/getting-started
- https://developers.openai.com/api/docs/actions/introduction

## Claude: MCP stdio bridge

The local Node.js adapter is `scripts/mcp-server.js`. It exposes fixed named tools,
not arbitrary URLs. It uses the same scoped REST API as ChatGPT Actions.

Configure your MCP-capable Claude client with an absolute local script path:

```json
{
  "mcpServers": {
    "biswa": {
      "command": "node",
      "args": ["/absolute/path/Biswa-Artifact/scripts/mcp-server.js"],
      "env": {
        "BISWA_API_URL": "https://YOUR-DOMAIN",
        "BISWA_API_TOKEN": "<configure-privately>"
      }
    }
  }
}
```

Keep this configuration outside Git or use your client's supported secret mechanism.
The script writes only JSON-RPC responses to stdout. It implements `initialize`,
`ping`, `tools/list` and `tools/call` for protocol `2025-06-18`; notifications do not
receive responses. This is a local stdio adapter, not a hosted remote-MCP/OAuth
connector. Real-client compatibility still needs testing.

References:
- https://code.claude.com/docs/en/mcp
- https://modelcontextprotocol.io/specification/2025-06-18/server/tools
- https://modelcontextprotocol.io/specification/2025-06-18/basic/transports

## Workflow examples

### Create and edit an artifact

1. `POST /api/artifacts` with `{"name":"Landing page","type":"web"}`.
2. Read `GET /api/artifacts/{id}`.
3. Save with `PUT /api/artifacts/{id}`:

```json
{
  "name": "Landing page",
  "pages": [{ "n": "index.html", "h": "<h1>Hello</h1>" }],
  "css": "body { font-family: system-ui; }",
  "js": ""
}
```

This saves a draft. Publishing is a separate POST to `/api/artifacts/{id}/publish`
with `{"subdomain":"chosen-name"}` and requires the publishing scope, ownership
and verified email. Ask before making private content public.

### Create and update a notebook

1. `POST /api/notes/workspace` creates or returns the user's workspace.
2. `POST /api/notes/notebooks` with `{"title":"Project notes","slug":"project-notes"}`.
3. `GET /api/notes/notebooks/{id}` returns content and revision.
4. `PUT /api/notes/notebooks/{id}` with the full edited title, slug, body and revision:

```json
{
  "title": "Project notes",
  "slug": "project-notes",
  "body": "Meeting notes\n\nNext steps: review the prototype.",
  "revision": 1
}
```

Use the returned revision for subsequent changes. HTTP 409 means the notebook
changed or is no longer available; reload and reconcile edits. Never overwrite a
newer revision automatically. Notebook bodies are Markdown — the same text the
in-app AFFiNE and Markdown editors read and write.

### Publish a notebook

After user confirmation, POST `/api/notes/notebooks/{id}/publish` with the current
`revision`. The response includes the URL and new revision. The URL is:

```text
https://workspace-name.biswa.io/notebook-slug
```

Publication snapshots saved content. Later draft edits remain private until another
publish. Unpublish uses `/api/notes/notebooks/{id}/unpublish` with the latest revision.

## Help Center

People who get stuck can use the public **Help Center** at `/help/connect-ai`. It has setup guides, a "Test my connection" check, troubleshooting and copy-ready prompts. Connected assistants can read the same content with the `get_help` tool (no permission needed), e.g. `get_help({ topic: "permission" })`.

## Errors and recovery

- 400: invalid payload, name, token challenge or filename.
- 401: invalid/expired/revoked token or inactive account; obtain legitimate access.
- 403: missing scope/role or unverified email; do not work around the restriction.
- 404: resource not found or not accessible to the user.
- 409: revision conflict, duplicate name, quota or competing operation; inspect before retry.
- 429: rate limit; back off.
- 503: application/database/provider configuration unavailable; retry after recovery.

Do not automatically retry creation/deletion/publication after an ambiguous network
failure. Read back state first. Workspace creation is idempotent; artifact/notebook
creation does not yet support general idempotency keys.

## Outstanding integration checks

Done: token issuance/scopes/revocation, notebook APIs and the full OAuth flow
(consent, PKCE, single-use codes, refresh rotation, scope enforcement) are covered
by `npm run test:e2e` against PostgreSQL; MCP initialization, tool listing,
argument validation and bearer forwarding are covered by unit tests.

Still requires a real client (cannot be automated here):
- Import the schema and complete an OAuth sign-in from a real custom GPT.
- Run the stdio MCP adapter from a real Claude Desktop/Claude Code configuration.
