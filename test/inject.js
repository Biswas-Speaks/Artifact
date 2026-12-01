'use strict';
const { IncomingMessage, ServerResponse } = require('node:http');
const { Duplex } = require('node:stream');
/** Exercise Express routing/body parsing without requiring an OS listening socket. */
module.exports = function inject(app, { path, method = 'GET', body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const socket = new Duplex({ read() {}, write(_data, _encoding, callback) { callback(); } });
    socket.remoteAddress = '127.0.0.1';
    const req = new IncomingMessage(socket);
    req.url = path; req.method = method;
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    req.headers = { host: 'localhost', ...headers };
    if (payload) { req.headers['content-type'] ||= 'application/json'; req.headers['content-length'] = String(payload.length); }
    const res = new ServerResponse(req);
    const timer = setTimeout(() => reject(new Error(`No response: ${method} ${path}`)), 3000);
    res.end = function(data) {
      clearTimeout(timer);
      let result = data?.toString() || '';
      try { result = JSON.parse(result); } catch { /* HTML/text responses are intentional. */ }
      resolve({ status: res.statusCode, body: result, headers: res.getHeaders() });
      return res;
    };
    app(req, res);
    if (payload) req.push(payload);
    req.push(null);
  });
};
