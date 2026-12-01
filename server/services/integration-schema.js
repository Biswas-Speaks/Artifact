'use strict';
/** Shared descriptions for OpenAPI Actions and the stdio MCP bridge. No credentials here. */
const string = { type: 'string' };
const id = { type: 'string', format: 'uuid' };
const notebookBody = { title: string, slug: string, body: string, revision: { type: 'integer', minimum: 1 } };
const definitions = [
  ['list_artifacts', 'GET', '/api/artifacts', 'List owned and shared artifacts', {}],
  ['create_artifact', 'POST', '/api/artifacts', 'Create a private draft artifact; use update_artifact to set code', { name: string, type: { type: 'string', default: 'web' } }, ['name']],
  ['get_artifact', 'GET', '/api/artifacts/{id}', 'Read an artifact and current draft', { id }, ['id']],
  ['update_artifact', 'PUT', '/api/artifacts/{id}', 'Save a draft without publishing', { id, name: string, pages: { type: 'array', items: { type: 'object', properties: { n: string, h: string }, required: ['n', 'h'] } }, css: string, js: string }, ['id', 'name', 'pages', 'css', 'js']],
  ['delete_artifact', 'DELETE', '/api/artifacts/{id}', 'Permanently delete an owned artifact; confirm with the user', { id }, ['id']],
  ['publish_artifact', 'POST', '/api/artifacts/{id}/publish', 'Publish draft to a public subdomain; confirm with the user first', { id, subdomain: string, protect: { type: 'boolean' }, password: string }, ['id', 'subdomain']],
  ['unpublish_artifact', 'POST', '/api/artifacts/{id}/unpublish', 'Remove an owned artifact from public access', { id }, ['id']],
  ['get_workspace', 'GET', '/api/notes/workspace', 'Read your notes workspace', {}],
  ['create_workspace', 'POST', '/api/notes/workspace', 'Create your private workspace with a random readable name (idempotent)', {}],
  ['rename_workspace', 'PATCH', '/api/notes/workspace', 'Change workspace display name and URL slug; existing notebook URLs change', { name: string, slug: string }, ['name', 'slug']],
  ['list_notebooks', 'GET', '/api/notes/notebooks', 'List your private and published notebooks', {}],
  ['create_notebook', 'POST', '/api/notes/notebooks', 'Create a private notebook in your workspace', { title: string, slug: string }, ['title']],
  ['get_notebook', 'GET', '/api/notes/notebooks/{id}', 'Read notebook content and revision before editing', { id }, ['id']],
  ['update_notebook', 'PUT', '/api/notes/notebooks/{id}', 'Save text with the last read revision; 409 means reload, do not overwrite blindly', { id, ...notebookBody }, ['id', 'title', 'slug', 'body', 'revision']],
  ['delete_notebook', 'DELETE', '/api/notes/notebooks/{id}', 'Permanently delete a notebook; confirm with the user', { id }, ['id']],
  ['publish_notebook', 'POST', '/api/notes/notebooks/{id}/publish', 'Publish a text snapshot to the workspace URL; confirm public disclosure', { id, revision: { type: 'integer' } }, ['id', 'revision']],
  ['unpublish_notebook', 'POST', '/api/notes/notebooks/{id}/unpublish', 'Remove the public snapshot while retaining the private notebook', { id, revision: { type: 'integer' } }, ['id', 'revision']],
];
const tools = definitions.map(([name, method, path, description, properties, required = []]) => ({ name, method, path, description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: { readOnlyHint: method === 'GET', destructiveHint: method !== 'GET', openWorldHint: false },
}));
function openapi(origin) {
  const paths = {};
  for (const tool of tools) {
    const properties = { ...tool.inputSchema.properties }; delete properties.id;
    const required = tool.inputSchema.required.filter(k => k !== 'id');
    const operation = { operationId: tool.name, description: tool.description, security: [{ bearerAuth: [] }, { oauth2: [] }],
      'x-openai-isConsequential': tool.method !== 'GET',
      responses: { '200': { description: 'Successful JSON response', content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
        '400': { description: 'Validation error' }, '401': { description: 'Missing/expired/revoked token or inactive account' }, '403': { description: 'Insufficient scope or permissions' }, '409': { description: 'Name conflict, revision conflict or quota reached' } },
    };
    if (tool.path.includes('{id}')) operation.parameters = [{ name: 'id', in: 'path', required: true, schema: id }];
    if (Object.keys(properties).length) operation.requestBody = { required: true, content: { 'application/json': { schema: { type: 'object', properties, required, additionalProperties: false } } } };
    (paths[tool.path] ||= {})[tool.method.toLowerCase()] = operation;
  }
  return { openapi: '3.1.0', info: { title: 'Biswa Artifacts and Notes', version: '1.0.0', description: 'User-scoped artifact and notebook management. Publication is always explicit.' }, servers: [{ url: origin }],
    components: { securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' },
      // Per-user sign-in for hosted clients (see server/routes/oauth.js).
      oauth2: { type: 'oauth2', flows: { authorizationCode: {
        authorizationUrl: `${origin}/oauth/authorize`, tokenUrl: `${origin}/oauth/token`, refreshUrl: `${origin}/oauth/token`,
        scopes: Object.fromEntries(['artifacts:read', 'artifacts:write', 'artifacts:publish', 'notes:read', 'notes:write', 'notes:publish']
          .map(s => [s, s.replace(':', ' ')])),
      } } },
    } }, paths };
}
module.exports = { tools, openapi };
