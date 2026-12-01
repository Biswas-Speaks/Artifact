'use strict';

/**
 * Dispatch a request through the Express app in-process (no network socket).
 *
 * The hosted MCP server uses this to run each tool through the exact same REST
 * route — authentication, token scope, ownership checks, quotas and plan rules
 * included — as a direct API call with the caller's own bearer token.
 */

const { IncomingMessage, ServerResponse } = require('node:http');
const { Duplex } = require('node:stream');

function internalRequest(app, { method, path, headers = {}, body, timeoutMs = 30_000 }) {
  return new Promise((resolve, reject) => {
    const socket = new Duplex({ read() {}, write(_c, _e, cb) { cb(); } });
    socket.remoteAddress = '127.0.0.1';
    const req = new IncomingMessage(socket);
    req.method = method;
    req.url = path;
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    req.headers = { host: '127.0.0.1', ...headers };
    if (payload) { req.headers['content-type'] = 'application/json'; req.headers['content-length'] = String(payload.length); }
    const res = new ServerResponse(req);
    const chunks = [];
    const timer = setTimeout(() => reject(new Error(`Internal request timed out: ${method} ${path}`)), timeoutMs);
    const write = res.write.bind(res);
    res.write = (chunk, ...rest) => { if (chunk) chunks.push(Buffer.from(chunk)); return write(chunk, ...rest); };
    res.end = (chunk) => {
      clearTimeout(timer);
      if (chunk) chunks.push(Buffer.from(chunk));
      const text = Buffer.concat(chunks).toString('utf8');
      let json; try { json = JSON.parse(text); } catch { json = undefined; }
      resolve({ status: res.statusCode, body: json, text });
      return res;
    };
    app(req, res);
    if (payload) req.push(payload);
    req.push(null);
  });
}

module.exports = { internalRequest };
