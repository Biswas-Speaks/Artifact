#!/usr/bin/env node
'use strict';
const readline = require('node:readline');
const { tools } = require('../server/services/integration-schema');

/** Dependency-free MCP stdio adapter. The API remains the authority for identity and scope. */
async function handle(message, env = process.env, fetcher = fetch) {
  if (message.method === 'initialize') return { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'biswa-artifacts-notes', version: '1.0.0' } };
  if (message.method === 'ping') return {};
  if (message.method === 'tools/list') return { tools: tools.map(({ method, path, ...tool }) => tool) };
  if (message.method !== 'tools/call') throw Object.assign(new Error('Method not found'), { code: -32601 });
  const tool = tools.find(t => t.name === message.params?.name);
  if (!tool) throw Object.assign(new Error('Unknown tool'), { code: -32602 });
  try {
    const args = message.params?.arguments || {};
    for (const field of tool.inputSchema.required) if (args[field] === undefined) throw new Error(`Missing ${field}`);
    for (const [field, value] of Object.entries(args)) {
      const schema = tool.inputSchema.properties[field];
      if (!schema) throw new Error(`Unknown argument: ${field}`);
      if ((schema.type === 'string' && typeof value !== 'string') || (schema.type === 'boolean' && typeof value !== 'boolean') ||
          (schema.type === 'integer' && !Number.isSafeInteger(value)) || (schema.type === 'array' && !Array.isArray(value))) throw new Error(`Invalid ${field}`);
    }
    if (args.id && !/^[0-9a-f-]{36}$/i.test(args.id)) throw new Error('Invalid id');
    const origin = new URL(env.BISWA_API_URL || 'https://biswa.io');
    if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
        (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)))) throw new Error('BISWA_API_URL must be an HTTPS origin (HTTP localhost is allowed for tests)');
    if (!env.BISWA_API_TOKEN) throw new Error('Set BISWA_API_TOKEN privately in the MCP server environment');
    const path = tool.path.replace('{id}', encodeURIComponent(args.id));
    const { id, ...body } = args;
    const response = await fetcher(new URL(path, origin), { method: tool.method, redirect: 'error',
      headers: { Authorization: `Bearer ${env.BISWA_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: ['GET', 'DELETE'].includes(tool.method) ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const data = await response.json();
    return { content: [{ type: 'text', text: JSON.stringify(data) }], isError: !response.ok };
  } catch (error) { return { content: [{ type: 'text', text: error.message }], isError: true }; }
}
if (require.main === module) {
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', async line => {
    let message;
    try {
      if (line.length > 2000000) throw new Error('Message too large');
      message = JSON.parse(line);
    } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON message' } }) + '\n'); return; }
    if (message.id === undefined) return; // Notifications do not receive responses.
    try {
      const result = await handle(message);
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
    } catch (error) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: error.code || -32603, message: error.message } }) + '\n'); }
  });
}
module.exports = { handle };
