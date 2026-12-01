'use strict';
// JSON API routes, shared by the Node server (server.js) and the Cloudflare Worker (worker.mjs).
//
// req: { method, pathname, searchParams, contentType, json(): Promise<object>, bytes(): Promise<Uint8Array> }
// returns { status, body } where body is a JSON-serialisable value.

const { MACHINES, OPERATORS, LANGS } = require('./data');
const { PROMPTS } = require('./i18n');
const { extract } = require('./extractor');
const { hasKey, llmExtract, transcribe } = require('./llm');

const ok = (body, status = 200) => ({ status, body });

async function runExtract(store, text, lang) {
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

async function handle(req, store) {
  const { method, pathname, searchParams } = req;

  if (pathname === '/healthz') return ok({ ok: true });

  if (pathname === '/api/config' && method === 'GET') {
    return ok({
      key_set: hasKey(),
      stt: hasKey() ? 'openai' : 'browser',
      extraction: hasKey() ? 'openai' : 'rules',
      note: hasKey() ? null : 'key not set: using browser speech recognition and the built-in rule-based extractor',
      languages: LANGS,
      prompts: PROMPTS,
    });
  }
  if (pathname === '/api/machines' && method === 'GET') return ok(MACHINES);
  if (pathname === '/api/operators' && method === 'GET') return ok(OPERATORS);

  if (pathname === '/api/extract' && method === 'POST') {
    const body = await req.json();
    if (!body.transcript || !String(body.transcript).trim()) return ok({ error: 'transcript_required' }, 400);
    return ok(await runExtract(store, String(body.transcript), body.language));
  }

  if (pathname === '/api/transcribe' && method === 'POST') {
    if (!hasKey()) return ok({ error: 'key_not_set', message: 'OPENAI_API_KEY is not set. Use browser speech recognition or type the text in Test mode.' }, 501);
    const audio = await req.bytes();
    if (!audio.length) return ok({ error: 'empty_audio' }, 400);
    try {
      return ok({ text: await transcribe(audio, req.contentType || 'audio/webm', searchParams.get('lang') || 'hi') });
    } catch (err) {
      return ok({ error: 'transcription_failed', message: err.message }, 502);
    }
  }

  if (pathname === '/api/entries' && method === 'GET') {
    return ok(store.list({ machine: searchParams.get('machine'), day: searchParams.get('day') }));
  }
  if (pathname === '/api/entries' && method === 'POST') return ok(store.add(await req.json()), 201);

  const entryMatch = pathname.match(/^\/api\/entries\/([\w-]+)$/);
  if (entryMatch && method === 'PATCH') {
    const updated = store.update(entryMatch[1], await req.json());
    return updated ? ok(updated) : ok({ error: 'not_found' }, 404);
  }
  if (pathname === '/api/approve' && method === 'POST') return ok({ approved: store.approveToday() });
  if (pathname === '/api/corrections' && method === 'POST') {
    const body = await req.json();
    const c = store.addCorrection(body.heard, body.meant);
    return c ? ok(c, 201) : ok({ error: 'invalid_correction' }, 400);
  }
  if (pathname === '/api/summary' && method === 'GET') return ok(store.summary());

  return ok({ error: 'not_found' }, 404);
}

module.exports = { handle };
