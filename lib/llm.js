'use strict';
// Optional OpenAI-backed speech-to-text and extraction. Everything here is skipped
// (and the app falls back to browser speech + rules) when OPENAI_API_KEY is not set.

const { MACHINES, LANGS } = require('./data');
const { finalize, ACTION_EN, PART_WORDS } = require('./extractor');

const hasKey = () => Boolean(process.env.OPENAI_API_KEY);
const VOCAB = ['grease', 'coolant', 'die', 'jig', 'bearing', 'belt', 'motor', 'wheel', 'patta', 'production', 'pieces', 'band', 'theek', 'safai'];

function systemPrompt(lang) {
  return `You convert short, spoken factory-floor reports in Hindi, Tamil, Marathi, Gujarati, English or any mix of them into one JSON record.
The text comes from speech recognition on a noisy floor and may contain errors, wrong spellings and mixed scripts.
Machines on this floor: ${MACHINES.map((m) => m.id).join(', ')}. Machine numbers may be spoken in any language ("char number", "naalu", "chhe").
Vocabulary hints: ${VOCAB.concat(PART_WORDS).join(', ')}.
Return ONLY JSON with these fields:
machine_id (one of the listed ids, or null if unclear - never guess),
action_type (one of ${Object.keys(ACTION_EN).join(' | ')}),
action_detail (short English description),
outcome (normal | improved | still_faulty | stopped | unknown),
quantity (number or null), unit (string or null), duration_minutes (number or null),
parts_or_materials (list of strings), issue_reported (string or null),
confidence (object with machine_id, action_type, outcome, each 0-1).
Never invent a machine or a number. Normalise numbers spoken in any language ("do sau pachaas" = 250).
The operator's language is ${LANGS[lang] ? lang : 'hi'}.`;
}

async function llmExtract(text, lang) {
  if (!hasKey()) return null;
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0,
      messages: [
        { role: 'system', content: systemPrompt(lang) },
        { role: 'user', content: text },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM request failed: ${res.status}`);
  const data = await res.json();
  const rec = JSON.parse(data.choices[0].message.content);
  return finalize({ ...rec, transcript_raw: text, engine: 'openai' }, lang);
}

// buf: Buffer of recorded audio (webm/ogg/mp4), mime: its content type
async function transcribe(buf, mime, lang) {
  if (!hasKey()) {
    const err = new Error('key_not_set');
    err.code = 'key_not_set';
    throw err;
  }
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mime || 'audio/webm' }), `audio.${ext}`);
  form.append('model', process.env.OPENAI_STT_MODEL || 'whisper-1');
  if (LANGS[lang]) form.append('language', LANGS[lang].whisper);
  form.append('prompt', `Factory floor report. Machines: ${MACHINES.map((m) => m.id).join(', ')}. ${VOCAB.join(', ')}.`);
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Transcription failed: ${res.status}`);
  return (await res.json()).text || '';
}

module.exports = { hasKey, llmExtract, transcribe };
