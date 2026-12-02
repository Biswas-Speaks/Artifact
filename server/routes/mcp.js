'use strict';

/**
 * Hosted MCP server (Streamable HTTP transport, JSON responses, stateless).
 *
 *   POST /mcp   JSON-RPC 2.0 message (or batch) → JSON result
 *   GET  /mcp   405 (no server-initiated stream)
 *
 * Authentication: `Authorization: Bearer <token>` — an OAuth token issued to a
 * connector (Claude, ChatGPT) or a personal API token. Missing/invalid tokens
 * get 401 with a WWW-Authenticate header pointing at the protected-resource
 * metadata, which is how clients discover the OAuth sign-in flow.
 *
 * Isolation: every tool call is dispatched in-process to the regular REST
 * route with the caller's own token, so the same scope check, ownership
 * filters, quotas and plan rules apply as for any API request. This module
 * never queries user data directly.
 */

const { assistantNote } = require('../services/limits');
const express = require('express');
const rateLimit = require('express-rate-limit');
const C = require('../config');
const { q, isReady } = require('../db');
const { hashToken } = require('../services/api-tokens');
const { tools, AI_INSTRUCTIONS } = require('../services/integration-schema');
const { internalRequest } = require('../services/internal-request');

const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'biswa-artifacts', title: 'Biswa Artifacts', version: '1.1.0' };

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });

/** Resolve a bearer token to its user and scopes (no scope check yet). */
async function tokenOwner(header) {
  const token = /^Bearer\s+(biswa_[a-f0-9]{64})$/i.exec(header || '')?.[1];
  if (!token) return null;
  const { rows } = await q(
    `SELECT t.scopes, u.id FROM api_tokens t JOIN users u ON u.id=t.user_id
     WHERE t.token_hash=$1 AND t.revoked_at IS NULL AND t.expires_at>now() AND u.active=TRUE AND u.banned=FALSE`,
    [hashToken(token)]);
  return rows[0] ? { userId: rows[0].id, scopes: rows[0].scopes, token } : null;
}

/** Validate arguments against the tool's JSON schema (top level). */
function validateArgs(tool, args) {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return 'Arguments must be an object';
  for (const field of tool.inputSchema.required) if (args[field] === undefined) return `Missing required argument "${field}"`;
  for (const [field, value] of Object.entries(args)) {
    const schema = tool.inputSchema.properties[field];
    if (!schema) return `Unknown argument "${field}"`;
    const ok = schema.type === 'string' ? typeof value === 'string'
      : schema.type === 'boolean' ? typeof value === 'boolean'
      : schema.type === 'integer' ? Number.isSafeInteger(value)
      : schema.type === 'array' ? Array.isArray(value)
      : schema.type === 'object' ? typeof value === 'object' && value !== null && !Array.isArray(value)
      : true;
    if (!ok) return `Argument "${field}" must be ${schema.type === 'array' ? 'an array' : `a ${schema.type}`}`;
  }
  if (args.id !== undefined && !/^[0-9a-f-]{36}$/i.test(args.id)) return 'Argument "id" must be a UUID';
  return null;
}

/** Run one tool through the REST API as the token's owner. */
async function callTool(app, auth, name, args = {}) {
  const tool = tools.find(t => t.name === name);
  if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown tool "${name}"` }] };
  if (tool.scope && !auth.scopes.includes(tool.scope)) {
    return { isError: true, content: [{ type: 'text', text: `This connection does not have the "${tool.scope}" permission. Reconnect the app and allow it.` }] };
  }
  const invalid = validateArgs(tool, args);
  if (invalid) return { isError: true, content: [{ type: 'text', text: invalid }] };

  const { id, ...body } = args;
  const withBody = !['GET', 'DELETE'].includes(tool.method);
  // GET tools pass their (non-id) arguments as query parameters.
  const query = !withBody && Object.keys(body).length ? `?${new URLSearchParams(body)}` : '';
  const path = tool.path.replace('{id}', encodeURIComponent(id ?? '')) + query;
  const response = await internalRequest(app, {
    method: tool.method, path,
    headers: { authorization: `Bearer ${auth.token}` },
    body: withBody ? body : undefined,
  });
  const payload = response.body ?? { message: response.text.slice(0, 2000) };
  const isError = response.status >= 400;
  const text = isError ? `Error ${response.status}: ${payload.error || JSON.stringify(payload)}${assistantNote(payload)}` : JSON.stringify(payload);
  return {
    isError,
    content: [{ type: 'text', text }],
    ...(!isError && payload && typeof payload === 'object' && !Array.isArray(payload) ? { structuredContent: payload } : {}),
  };
}

async function handleMessage(app, auth, message) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return rpcError(message?.id, -32600, 'Invalid JSON-RPC request');
  }
  const { id, method, params = {} } = message;
  const isNotification = id === undefined || id === null;
  if (isNotification) return null; // notifications/initialized, cancellations, …

  switch (method) {
    case 'initialize': {
      const requested = params.protocolVersion;
      return rpcResult(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: AI_INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, {
        tools: tools.filter(t => !t.scope || auth.scopes.includes(t.scope))
          .map(({ name, description, inputSchema, annotations }) => ({ name, title: annotations.title, description, inputSchema, annotations })),
      });
    case 'tools/call': {
      if (typeof params.name !== 'string') return rpcError(id, -32602, 'params.name is required');
      try {
        return rpcResult(id, await callTool(app, auth, params.name, params.arguments ?? {}));
      } catch (error) {
        console.error('[mcp] tool error:', error.message);
        return rpcResult(id, { isError: true, content: [{ type: 'text', text: 'The tool failed unexpectedly. Try again.' }] });
      }
    }
    case 'resources/list': return rpcResult(id, { resources: [] });
    case 'prompts/list': return rpcResult(id, { prompts: [] });
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

const limiter = rateLimit({
  windowMs: 60_000, limit: 240, standardHeaders: true, legacyHeaders: false, validate: false,
  keyGenerator: req => req.mcpUser || req.headers['cf-connecting-ip'] || req.ip,
  handler: (req, res) => res.status(429).json(rpcError(null, -32000, 'Too many requests; slow down.')),
});

/** @param {import('express').Express} app the application used for tool dispatch */
function mcpRouter(app) {
  const router = express.Router();
  router.use('/mcp', (req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID');
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.set('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
    res.set('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });
  router.get('/mcp', (_req, res) => res.status(405).set('Allow', 'POST').json(rpcError(null, -32000, 'Use POST for MCP messages')));
  router.delete('/mcp', (_req, res) => res.status(405).set('Allow', 'POST').end());

  router.post('/mcp', express.json({ limit: '2mb' }), async (req, res, next) => {
    try {
      if (!isReady()) return res.status(503).json(rpcError(null, -32000, 'Server is starting; retry shortly.'));
      const auth = await tokenOwner(req.headers.authorization);
      if (!auth) {
        return res.status(401)
          .set('WWW-Authenticate', `Bearer resource_metadata="${C.SITE_URL}/.well-known/oauth-protected-resource/mcp"`)
          .json(rpcError(null, -32001, 'Sign in required: connect this app to your Biswa account.'));
      }
      req.mcpUser = auth.userId;
      await new Promise((resolve, reject) => limiter(req, res, err => (err ? reject(err) : resolve())));
      if (res.headersSent) return;

      const batch = Array.isArray(req.body);
      const messages = batch ? req.body : [req.body];
      if (!messages.length || messages.length > 20) return res.status(400).json(rpcError(null, -32600, 'Send 1–20 messages'));
      const replies = (await Promise.all(messages.map(m => handleMessage(app, auth, m)))).filter(Boolean);
      if (!replies.length) return res.status(202).end(); // only notifications
      res.json(batch ? replies : replies[0]);
    } catch (error) { next(error); }
  });
  return router;
}

module.exports = { mcpRouter, handleMessage, callTool, validateArgs, SUPPORTED_VERSIONS };
