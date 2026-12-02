'use strict';

/**
 * Single source of truth for AI-client integrations.
 *
 * Every tool maps to exactly one REST endpoint and one OAuth/API-token scope.
 * The same list drives:
 *   - the OpenAPI schema for ChatGPT Actions (GET /api/openapi.json)
 *   - the hosted MCP server (POST /mcp) and the stdio MCP adapter
 *   - the API-token route allowlist (services/api-tokens.js)
 *   - the developer docs page (GET /api/integration)
 *
 * All endpoints act only on the authenticated user's own studio (or artifacts
 * explicitly shared with them); the REST handlers enforce ownership.
 * No credentials live here.
 */

const string = { type: 'string' };
const id = { type: 'string', format: 'uuid', description: 'Resource id (UUID)' };
const revision = { type: 'integer', minimum: 1, description: 'Revision from your last read; a stale revision returns 409' };

const page = {
  type: 'object', additionalProperties: false, required: ['n', 'h'],
  properties: {
    n: { type: 'string', description: 'File name: lowercase letters, digits, hyphens, ending in .html (e.g. index.html)' },
    h: { type: 'string', description: 'HTML for the <body> of the page (no <html>/<head> wrapper)' },
  },
};
const diagramData = {
  type: 'object',
  description: require('./diagram-schema').DESCRIPTION,
  properties: {
    nodes: { type: 'array', items: { type: 'object', additionalProperties: true } },
    edges: { type: 'array', items: { type: 'object', additionalProperties: true } },
  },
  additionalProperties: true,
};

/** Scope descriptions shown on the consent screen, OpenAPI and docs. */
const SCOPES = Object.freeze({
  'artifacts:read': 'Read your artifacts, drafts and usage',
  'artifacts:write': 'Create, edit and delete your artifacts',
  'artifacts:publish': 'Publish and unpublish artifacts on public URLs',
  'notes:read': 'Read your notes workspace and notebooks',
  'notes:write': 'Create, edit and delete notebooks',
  'notes:publish': 'Publish and unpublish notebooks on public URLs',
  'diagrams:read': 'Read your diagrams',
  'diagrams:write': 'Create, edit and delete your diagrams',
});

//   name, method, path, scope, description, properties, required
const definitions = [
  // scope null = available to every connection (public, read-only help content).
  ['get_help', 'GET', '/api/help', null, 'Troubleshooting help for connecting to Biswa: setup steps for Claude/ChatGPT/other apps, fixes for common errors, and ready-made prompts. Use when a call fails or the user is stuck.', { topic: { type: 'string', description: 'Optional: claude, claude-code, chatgpt, other, permission, limit, sign-in-loop, verify-email, prompts…' } }],
  ['get_usage', 'GET', '/api/usage', 'artifacts:read', 'Show your plan, usage and limits (artifacts, live sites, diagrams, storage). Check before creating many items.', {}],

  ['list_artifacts', 'GET', '/api/artifacts', 'artifacts:read', 'List your artifacts and ones shared with you, with publish status and quota.', {}],
  ['get_artifact', 'GET', '/api/artifacts/{id}', 'artifacts:read', 'Read an artifact: pages (HTML), CSS, JS and status.', { id }, ['id']],
  ['create_artifact', 'POST', '/api/artifacts', 'artifacts:write', 'Create a private draft artifact from a starter template. Then call update_artifact to write its code.', { name: string, type: { type: 'string', enum: Object.keys(require('../templates')), default: 'web', description: 'Starter template: web (landing page), doc (document) or slide (slide deck)' } }, ['name']],
  ['update_artifact', 'PUT', '/api/artifacts/{id}', 'artifacts:write', 'Replace the draft pages of an artifact. Send ALL pages (missing pages are removed; index.html is required). name, css and js are optional — omitted ones keep their current value. Does not publish.', { id, name: { type: 'string', description: 'Optional new name; omit to keep the current name' }, pages: { type: 'array', minItems: 1, maxItems: 30, items: page }, css: { type: 'string', description: 'Optional; omit to keep current CSS' }, js: { type: 'string', description: 'Optional; omit to keep current JS' } }, ['id', 'pages']],
  ['delete_artifact', 'DELETE', '/api/artifacts/{id}', 'artifacts:write', 'Permanently delete an artifact you own. Ask the user to confirm first.', { id }, ['id']],
  ['publish_artifact', 'POST', '/api/artifacts/{id}/publish', 'artifacts:publish', 'Publish the current draft to https://<subdomain>.<domain>. Makes it public — ask the user first.', { id, subdomain: { type: 'string', description: '3–40 lowercase letters, digits or single hyphens' }, protect: { type: 'boolean', description: 'Password-protect (paid plans)' }, password: string }, ['id', 'subdomain']],
  ['unpublish_artifact', 'POST', '/api/artifacts/{id}/unpublish', 'artifacts:publish', 'Take a published artifact offline (the draft is kept).', { id }, ['id']],
  ['list_secret_proxies', 'GET', '/api/artifacts/{id}/proxies', 'artifacts:read', 'List the Secret Proxies of an artifact you own: name, upstream API, allowed methods and limits (never the secret). Page code calls a proxy with a relative fetch: fetch("/__proxy/<name>/<path>?<query>"); the server adds the API key. Read-only: only the user can create or change proxies, in the editor.', { id }, ['id']],

  ['get_workspace', 'GET', '/api/notes/workspace', 'notes:read', 'Read your notes workspace (name and URL slug). 404 means none exists yet.', {}],
  ['create_workspace', 'POST', '/api/notes/workspace', 'notes:write', 'Create your private notes workspace (idempotent: returns the existing one).', {}],
  ['rename_workspace', 'PATCH', '/api/notes/workspace', 'notes:write', 'Change the workspace display name and URL slug. Every notebook URL changes — confirm with the user first.', { name: string, slug: string }, ['name', 'slug']],
  ['list_notebooks', 'GET', '/api/notes/notebooks', 'notes:read', 'List your notebooks with revision and publish status.', {}],
  ['get_notebook', 'GET', '/api/notes/notebooks/{id}', 'notes:read', 'Read a notebook (Markdown body) and its current revision. Always read before updating.', { id }, ['id']],
  ['create_notebook', 'POST', '/api/notes/notebooks', 'notes:write', 'Create a private notebook. Then call update_notebook to write its Markdown.', { title: string, slug: { type: 'string', description: 'Optional URL name: lowercase words joined by single hyphens' }, template: { type: 'string', description: 'Optional starting template: blank, meeting, project, lesson, journal, weekly or checklist' } }, ['title']],
  ['update_notebook', 'PUT', '/api/notes/notebooks/{id}', 'notes:write', 'Save a notebook: title, slug and full Markdown body, with the revision you last read. 409 means it changed — re-read and merge, never overwrite blindly.', { id, title: string, slug: string, body: { type: 'string', description: 'Full Markdown content' }, revision }, ['id', 'title', 'slug', 'body', 'revision']],
  ['list_shared_notebooks', 'GET', '/api/notes/shared', 'notes:read', 'List notebooks other people shared with the user, with the user\'s role (viewer, commenter or editor). Open one with get_notebook.', {}],
  ['list_notebook_comments', 'GET', '/api/notes/notebooks/{id}/comments', 'notes:read', 'Read the comment threads on a notebook (own or shared). Replies have parent_id; resolved threads are done.', { id }, ['id']],
  ['add_notebook_comment', 'POST', '/api/notes/notebooks/{id}/comments', 'notes:write', 'Add a comment (or a reply with parent_id) to a notebook where the user may comment. Optional quote: the passage it is about.', { id, body: { type: 'string', description: 'Comment text, up to 5000 characters' }, quote: { type: 'string', description: 'Optional quoted passage, up to 500 characters' }, parent_id: { type: 'string', description: 'Comment id to reply to' } }, ['id', 'body']],
  ['delete_notebook', 'DELETE', '/api/notes/notebooks/{id}', 'notes:write', 'Permanently delete a notebook. Ask the user to confirm first.', { id }, ['id']],
  ['publish_notebook', 'POST', '/api/notes/notebooks/{id}/publish', 'notes:publish', 'Publish a snapshot of the notebook at its public URL. Ask the user first.', { id, revision }, ['id', 'revision']],
  ['unpublish_notebook', 'POST', '/api/notes/notebooks/{id}/unpublish', 'notes:publish', 'Remove the public snapshot (the private notebook is kept).', { id, revision }, ['id', 'revision']],

  ['list_diagrams', 'GET', '/api/diagrams', 'diagrams:read', 'List your diagrams.', {}],
  ['get_diagram', 'GET', '/api/diagrams/{id}', 'diagrams:read', 'Read a diagram with its nodes and edges.', { id }, ['id']],
  ['create_diagram', 'POST', '/api/diagrams', 'diagrams:write', 'Create a diagram (counts toward the plan’s diagram limit).', { title: string, data: diagramData }, ['title']],
  ['update_diagram', 'PUT', '/api/diagrams/{id}', 'diagrams:write', 'Update a diagram’s title and/or full data (nodes and edges replace the old ones).', { id, title: string, data: diagramData }, ['id']],
  ['delete_diagram', 'DELETE', '/api/diagrams/{id}', 'diagrams:write', 'Permanently delete a diagram. Ask the user to confirm first.', { id }, ['id']],
];

const tools = definitions.map(([name, method, path, scope, description, properties, required = []]) => ({
  name, method, path, scope, description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: {
    title: name.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()),
    readOnlyHint: method === 'GET',
    destructiveHint: method === 'DELETE' || /publish/.test(name),
    idempotentHint: method === 'GET' || method === 'PUT',
    openWorldHint: /publish/.test(name),
  },
}));

/** Instructions given to AI assistants (MCP `instructions`, OpenAPI, docs). */
const AI_INSTRUCTIONS = `You are connected to the user's Biswa Artifacts studio. You can only see and change this user's own artifacts, notebooks and diagrams (plus artifacts others explicitly shared with them).

Rules:
- Read before you write: call get_notebook / get_artifact / get_diagram first and send back the revision or full content you read.
- update_artifact replaces ALL pages: include every page you want to keep. Page bodies are HTML without <html>/<head>; put styles in css and scripts in js. External scripts and network calls to this platform are not allowed.
- Notebook bodies are Markdown. On HTTP 409, re-read the notebook, merge the user's newer text, then save — never overwrite blindly.
- Notebooks can be shared (Neronote). get_notebook returns the user's role: only 'owner' and 'editor' may save; 'commenter' may only comment; 'viewer' may only read. Only owners publish, rename the URL or delete. Sharing settings are changed by the user in the app, never through this connection.
- Diagrams use the documented node shapes and icons only (see the create_diagram data description); lay nodes out left-to-right about 200px apart and connect them with edges. update_diagram replaces all nodes and edges, so send the full set.
- update_artifact keeps the current name, CSS and JS when you omit them; it always replaces the pages, and index.html must be included.
- Publishing makes content public on the internet. Only publish, unpublish or delete after the user clearly asks or confirms.
- Respect plan limits: if a call fails with a limit message, tell the user instead of retrying. Use get_usage to check limits.
- Never ask the user for passwords, API keys or secrets; this connection cannot access them.
- Never put an API key in page HTML, CSS or JS. To call a third-party API that needs a key, use a Secret Proxy: call list_secret_proxies, then in the page's JS use a relative fetch("/__proxy/<name>/<path>?<query>") (published sites only). If no suitable proxy exists, ask the user to add one in the editor's Secret Proxy panel and tell them the upstream URL and header the API needs.
- After creating or publishing, tell the user what you did and give them the URL from the response.`;

function scopeFor(method, path) {
  return tools.find(t => t.method === method && matchPath(t.path, path))?.scope ?? null;
}
const templateCache = new Map();
function matchPath(template, path) {
  let re = templateCache.get(template);
  if (!re) {
    re = new RegExp('^' + template.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace('\\{id\\}', '[0-9a-f-]{36}').replace('{id}', '[0-9a-f-]{36}') + '$', 'i');
    templateCache.set(template, re);
  }
  return re.test(path);
}

function openapi(origin) {
  const paths = {};
  for (const tool of tools) {
    const properties = { ...tool.inputSchema.properties }; delete properties.id;
    const required = tool.inputSchema.required.filter(k => k !== 'id');
    const operation = {
      operationId: tool.name, summary: tool.annotations.title, description: `${tool.description} (scope: ${tool.scope})`,
      security: tool.scope ? [{ bearerAuth: [] }, { oauth2: [tool.scope] }] : [],
      'x-openai-isConsequential': tool.method !== 'GET',
      responses: {
        '200': { description: 'Successful JSON response', content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
        '400': { description: 'Validation error' }, '401': { description: 'Missing/expired/revoked token or inactive account' },
        '402': { description: 'Requires a paid plan or a higher plan limit' }, '403': { description: 'Insufficient scope or permissions' },
        '404': { description: 'Not found (or not yours)' }, '409': { description: 'Name conflict, revision conflict or quota reached' },
      },
    };
    if (tool.path.includes('{id}')) operation.parameters = [{ name: 'id', in: 'path', required: true, schema: id }];
    if (Object.keys(properties).length && tool.method !== 'GET' && tool.method !== 'DELETE') {
      operation.requestBody = { required: true, content: { 'application/json': { schema: { type: 'object', properties, required, additionalProperties: false } } } };
    }
    (paths[tool.path] ||= {})[tool.method.toLowerCase()] = operation;
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Biswa Artifacts', version: '1.1.0', description: AI_INSTRUCTIONS },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'Personal API token (Settings → AI and API access)' },
        oauth2: { type: 'oauth2', flows: { authorizationCode: {
          authorizationUrl: `${origin}/oauth/authorize`, tokenUrl: `${origin}/oauth/token`, refreshUrl: `${origin}/oauth/token`,
          scopes: { ...SCOPES },
        } } },
      },
    },
    paths,
  };
}

module.exports = { tools, SCOPES, AI_INSTRUCTIONS, scopeFor, matchPath, openapi };
