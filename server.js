'use strict';
// ShiftLog Node server: static files + the JSON API in lib/api.js. No npm dependencies.
// On Cloudflare, worker.mjs serves the same API instead.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { hasKey } = require('./lib/llm');
const { handle } = require('./lib/api');
const store = require('./lib/store');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isObj ? 'application/json' : 'text/plain', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function api(req, res, url) {
  const { status, body } = await handle({
    method: req.method,
    pathname: url.pathname,
    searchParams: url.searchParams,
    contentType: req.headers['content-type'],
    json: async () => {
      const buf = await readBody(req);
      return buf.length ? JSON.parse(buf.toString('utf8')) : {};
    },
    bytes: () => readBody(req),
  }, store);
  send(res, status, body);
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return await api(req, res, url);
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    const status = err.message === 'too_large' ? 413 : err instanceof SyntaxError ? 400 : 500;
    send(res, status, { error: err.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ShiftLog running on http://localhost:${PORT} (${hasKey() ? 'OpenAI key set' : 'no API key: rules + browser speech'})`);
});
