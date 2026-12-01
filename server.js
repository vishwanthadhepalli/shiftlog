'use strict';
// ShiftLog server: static files + a small JSON API. No npm dependencies.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { MACHINES, OPERATORS, LANGS } = require('./lib/data');
const { PROMPTS } = require('./lib/i18n');
const { extract } = require('./lib/extractor');
const { hasKey, llmExtract, transcribe } = require('./lib/llm');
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

const readJson = async (req) => {
  const buf = await readBody(req);
  return buf.length ? JSON.parse(buf.toString('utf8')) : {};
};

async function runExtract(text, lang) {
  const language = LANGS[lang] ? lang : 'hi';
  if (hasKey()) {
    try {
      const rec = await llmExtract(text, language);
      if (rec) return rec;
    } catch (err) {
      const rec = extract(text, { lang: language, aliases: store.aliasMap() });
      rec.engine = `rules (llm failed: ${err.message})`;
      return rec;
    }
  }
  return extract(text, { lang: language, aliases: store.aliasMap() });
}

async function api(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;

  if (pathname === '/healthz') return send(res, 200, { ok: true });

  if (pathname === '/api/config' && method === 'GET') {
    return send(res, 200, {
      key_set: hasKey(),
      stt: hasKey() ? 'openai' : 'browser',
      extraction: hasKey() ? 'openai' : 'rules',
      note: hasKey() ? null : 'key not set: using browser speech recognition and the built-in rule-based extractor',
      languages: LANGS,
      prompts: PROMPTS,
    });
  }
  if (pathname === '/api/machines' && method === 'GET') return send(res, 200, MACHINES);
  if (pathname === '/api/operators' && method === 'GET') return send(res, 200, OPERATORS);

  if (pathname === '/api/extract' && method === 'POST') {
    const body = await readJson(req);
    if (!body.transcript || !String(body.transcript).trim()) return send(res, 400, { error: 'transcript_required' });
    return send(res, 200, await runExtract(String(body.transcript), body.language));
  }

  if (pathname === '/api/transcribe' && method === 'POST') {
    if (!hasKey()) return send(res, 501, { error: 'key_not_set', message: 'OPENAI_API_KEY is not set. Use browser speech recognition or type the text in Test mode.' });
    const audio = await readBody(req);
    if (!audio.length) return send(res, 400, { error: 'empty_audio' });
    try {
      const text = await transcribe(audio, req.headers['content-type'] || 'audio/webm', searchParams.get('lang') || 'hi');
      return send(res, 200, { text });
    } catch (err) {
      return send(res, 502, { error: 'transcription_failed', message: err.message });
    }
  }

  if (pathname === '/api/entries' && method === 'GET') {
    return send(res, 200, store.list({ machine: searchParams.get('machine'), day: searchParams.get('day') }));
  }
  if (pathname === '/api/entries' && method === 'POST') {
    const body = await readJson(req);
    return send(res, 201, store.add(body));
  }
  const entryMatch = pathname.match(/^\/api\/entries\/([\w-]+)$/);
  if (entryMatch && method === 'PATCH') {
    const updated = store.update(entryMatch[1], await readJson(req));
    return updated ? send(res, 200, updated) : send(res, 404, { error: 'not_found' });
  }
  if (pathname === '/api/approve' && method === 'POST') return send(res, 200, { approved: store.approveToday() });
  if (pathname === '/api/corrections' && method === 'POST') {
    const body = await readJson(req);
    const c = store.addCorrection(body.heard, body.meant);
    return c ? send(res, 201, c) : send(res, 400, { error: 'invalid_correction' });
  }
  if (pathname === '/api/summary' && method === 'GET') return send(res, 200, store.summary());

  return send(res, 404, { error: 'not_found' });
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
