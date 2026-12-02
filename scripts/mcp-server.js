#!/usr/bin/env node
'use strict';

/**
 * Biswa Artifacts — local MCP stdio adapter (dependency-free).
 *
 * Sign-in is automatic: if no token is configured, the assistant gets a
 * `sign_in` tool that returns a link + short code. Approve it in the browser and
 * the adapter captures the token by itself (OAuth device flow, RFC 8628), saves
 * it to ~/.config/biswa/credentials.json (mode 600) and refreshes it when needed.
 *
 * Usage
 *   node scripts/mcp-server.js            run as an MCP server (stdio)
 *   node scripts/mcp-server.js login      sign in from a terminal (prints a link)
 *   node scripts/mcp-server.js status     show who is signed in
 *   node scripts/mcp-server.js logout     forget the saved sign-in
 *
 * Environment (all optional)
 *   BISWA_API_URL           server origin (default https://biswa.io)
 *   BISWA_API_TOKEN         fixed personal API token (skips the saved sign-in)
 *   BISWA_CREDENTIALS_FILE  where to keep the saved sign-in
 *
 * The API stays the authority for identity, scopes, ownership and quotas.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { tools, AI_INSTRUCTIONS } = require('../server/services/integration-schema');

const CLIENT_ID = 'biswa-cli';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

// ── Configuration & saved credentials ────────────────────────────────────────

function credentialsPath(env = process.env) {
  if (env.BISWA_CREDENTIALS_FILE) return env.BISWA_CREDENTIALS_FILE;
  const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'biswa', 'credentials.json');
}
function loadCredentials(env) {
  try { return JSON.parse(fs.readFileSync(credentialsPath(env), 'utf8')); } catch { return null; }
}
function saveCredentials(env, creds) {
  const file = credentialsPath(env);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(creds, null, 2), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

/** Validated API origin: HTTPS, or plain HTTP only for local/private test servers. */
function apiOrigin(env, creds) {
  const origin = new URL(env.BISWA_API_URL || creds?.url || 'https://biswa.io');
  const localHttp = origin.protocol === 'http:' && (['localhost', '127.0.0.1'].includes(origin.hostname) || env.BISWA_ALLOW_HTTP === '1');
  if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || (origin.protocol !== 'https:' && !localHttp)) {
    throw new Error('BISWA_API_URL must be an HTTPS origin (HTTP is allowed for localhost, or with BISWA_ALLOW_HTTP=1 for a private test server)');
  }
  return origin;
}

async function postForm(fetcher, url, form) {
  const response = await fetcher(url, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(30000) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

/** Current bearer token: fixed env token, else the saved sign-in (refreshed when near expiry). */
async function getToken(env, fetcher) {
  if (env.BISWA_API_TOKEN) return env.BISWA_API_TOKEN;
  const creds = loadCredentials(env);
  if (!creds?.access_token) return null;
  if (creds.refresh_token && creds.expires_at && Date.parse(creds.expires_at) - Date.now() < 86_400_000) {
    const origin = apiOrigin(env, creds);
    const r = await postForm(fetcher, new URL('/oauth/token', origin), { grant_type: 'refresh_token', refresh_token: creds.refresh_token, client_id: CLIENT_ID });
    if (r.status === 200 && r.body.access_token) {
      const next = { ...creds, access_token: r.body.access_token, refresh_token: r.body.refresh_token,
        expires_at: new Date(Date.now() + r.body.expires_in * 1000).toISOString() };
      saveCredentials(env, next);
      return next.access_token;
    }
    if (Date.parse(creds.expires_at) < Date.now()) return null; // expired and refresh failed
  }
  return creds.access_token;
}

// ── Device sign-in (link + code, token captured automatically) ───────────────

async function startDeviceSignIn(env, fetcher) {
  const origin = apiOrigin(env, loadCredentials(env));
  const r = await postForm(fetcher, new URL('/oauth/device_authorization', origin), { client_id: CLIENT_ID });
  if (r.status !== 200) throw new Error(r.body.error_description || `Could not start sign-in (HTTP ${r.status})`);
  return { origin, ...r.body };
}

/** Poll until the user approves; saves and returns the credentials. */
async function waitForApproval(env, fetcher, start, sleep = ms => new Promise(res => setTimeout(res, ms))) {
  let interval = (start.interval || 5) * 1000;
  const deadline = Date.now() + (start.expires_in || 600) * 1000;
  while (Date.now() < deadline) {
    await sleep(interval);
    const r = await postForm(fetcher, new URL('/oauth/token', start.origin), { grant_type: DEVICE_GRANT, device_code: start.device_code, client_id: CLIENT_ID });
    if (r.status === 200 && r.body.access_token) {
      const creds = { url: start.origin.origin, access_token: r.body.access_token, refresh_token: r.body.refresh_token,
        scope: r.body.scope, expires_at: new Date(Date.now() + r.body.expires_in * 1000).toISOString() };
      saveCredentials(env, creds);
      return creds;
    }
    if (r.body.error === 'slow_down') interval += 5000;
    else if (r.body.error !== 'authorization_pending') throw new Error(r.body.error_description || r.body.error || 'Sign-in failed');
  }
  throw new Error('The sign-in link expired. Start again.');
}

// ── MCP handling ─────────────────────────────────────────────────────────────

const SIGN_IN_TOOLS = [
  { name: 'sign_in', title: 'Sign in to Biswa', description: 'Connect this assistant to the user’s Biswa studio. Returns a sign-in link and code for the user to open; the connection completes automatically after they approve.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'check_sign_in', title: 'Check sign-in', description: 'Check whether the user finished signing in.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
];
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

/** Shared state between calls (pending sign-in, notifier for list changes). */
const state = { pending: null, notify: () => {} };

function validateArgs(tool, args) {
  for (const field of tool.inputSchema.required) if (args[field] === undefined) throw new Error(`Missing ${field}`);
  for (const [field, value] of Object.entries(args)) {
    const schema = tool.inputSchema.properties[field];
    if (!schema) throw new Error(`Unknown argument: ${field}`);
    if ((schema.type === 'string' && typeof value !== 'string') || (schema.type === 'boolean' && typeof value !== 'boolean') ||
        (schema.type === 'integer' && !Number.isSafeInteger(value)) || (schema.type === 'array' && !Array.isArray(value)) ||
        (schema.type === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value)))) throw new Error(`Invalid ${field}`);
  }
  if (args.id && !/^[0-9a-f-]{36}$/i.test(args.id)) throw new Error('Invalid id');
}

async function signInTool(name, env, fetcher) {
  if (await getToken(env, fetcher).catch(() => null)) return text('Already connected to Biswa. You can use the tools now.');
  if (name === 'check_sign_in') {
    if (!state.pending) return text('Not signed in. Call sign_in to get a link.');
    return text(state.pending.done ? 'Signed in.' : `Still waiting for approval at ${state.pending.link} (code ${state.pending.code}).`);
  }
  if (!state.pending || state.pending.failed) {
    const start = await startDeviceSignIn(env, fetcher);
    const pending = { link: start.verification_uri_complete, code: start.user_code, done: false, failed: false };
    state.pending = pending;
    waitForApproval(env, fetcher, start)
      .then(() => { pending.done = true; state.notify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }); })
      .catch(() => { pending.failed = true; });
  }
  return text(`To connect your Biswa studio, open this link and approve the request:\n\n${state.pending.link}\n\nCode: ${state.pending.code}\n\n` +
    'The connection completes automatically after you approve (no need to copy anything). Then ask me again.');
}

async function handle(message, env = process.env, fetcher = fetch) {
  if (message.method === 'initialize') {
    return { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: true } },
      serverInfo: { name: 'biswa-artifacts', version: '1.2.0' }, instructions: AI_INSTRUCTIONS };
  }
  if (message.method === 'ping') return {};
  const token = await getToken(env, fetcher).catch(() => null);
  if (message.method === 'tools/list') {
    if (!token) return { tools: SIGN_IN_TOOLS };
    return { tools: tools.map(({ method, path: p, scope, ...tool }) => tool) };
  }
  if (message.method !== 'tools/call') throw Object.assign(new Error('Method not found'), { code: -32601 });
  const name = message.params?.name;
  if (name === 'sign_in' || name === 'check_sign_in') {
    try { return await signInTool(name, env, fetcher); } catch (error) { return text(error.message, true); }
  }
  const tool = tools.find(t => t.name === name);
  if (!tool) throw Object.assign(new Error('Unknown tool'), { code: -32602 });
  try {
    const args = message.params?.arguments || {};
    validateArgs(tool, args);
    const origin = apiOrigin(env, loadCredentials(env));
    if (!token) return text('Not connected to Biswa yet. Call the sign_in tool and open the link it returns.', true);
    const url = new URL(tool.path.replace('{id}', encodeURIComponent(args.id)), origin);
    const { id, ...body } = args;
    if (['GET', 'DELETE'].includes(tool.method)) for (const [k, v] of Object.entries(body)) url.searchParams.set(k, String(v));
    const response = await fetcher(url, { method: tool.method, redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: ['GET', 'DELETE'].includes(tool.method) ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) return text('The Biswa connection expired or was disconnected. Call sign_in to reconnect.', true);
    return { content: [{ type: 'text', text: response.ok ? JSON.stringify(data) : `Error ${response.status}: ${data.error || JSON.stringify(data)}` }], isError: !response.ok };
  } catch (error) { return text(error.message, true); }
}

// ── CLI ──────────────────────────────────────────────────────────────────────

async function cli(command, env = process.env) {
  if (command === 'logout') {
    try { fs.unlinkSync(credentialsPath(env)); console.log('Signed out (saved sign-in removed). Revoke the app in Settings if needed.'); }
    catch { console.log('Not signed in.'); }
    return;
  }
  if (command === 'status') {
    const creds = loadCredentials(env);
    console.log(creds ? `Signed in to ${creds.url} (scopes: ${creds.scope}; token expires ${creds.expires_at}).\nSaved at ${credentialsPath(env)}` : 'Not signed in. Run: node scripts/mcp-server.js login');
    return;
  }
  // login
  const start = await startDeviceSignIn(env, fetch);
  console.log(`\nOpen this link to connect Biswa:\n\n  ${start.verification_uri_complete}\n\nCode: ${start.user_code}  (expires in ${Math.round(start.expires_in / 60)} minutes)\n\nWaiting for approval…`);
  const creds = await waitForApproval(env, fetch, start);
  console.log(`\nSigned in to ${creds.url}. Saved to ${credentialsPath(env)} (only you can read it).`);
}

if (require.main === module) {
  const command = process.argv[2];
  if (['login', 'logout', 'status'].includes(command)) {
    cli(command).catch(error => { console.error(`Error: ${error.message}`); process.exit(1); });
  } else {
    const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
    state.notify = write;
    const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    lines.on('line', async line => {
      let message;
      try {
        if (line.length > 2_000_000) throw new Error('Message too large');
        message = JSON.parse(line);
      } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON message' } }); return; }
      if (message.id === undefined || message.id === null) return; // notifications get no response
      try { write({ jsonrpc: '2.0', id: message.id, result: await handle(message) }); }
      catch (error) { write({ jsonrpc: '2.0', id: message.id, error: { code: error.code || -32603, message: error.message } }); }
    });
  }
}

module.exports = { handle, startDeviceSignIn, waitForApproval, getToken, credentialsPath, state, SIGN_IN_TOOLS };
