'use strict';
// Rule-based extractor for short spoken factory reports (Hindi / Tamil / Marathi /
// Gujarati / English, romanised or native script, freely mixed). It is the no-key
// fallback; when OPENAI_API_KEY is set, lib/llm.js does the extraction and this
// module still validates and finalises the result.

const { MACHINES } = require('./data');
const { readback, PROMPTS, pick } = require('./i18n');

const NUM_WORDS = {
  ek: 1, ondru: 1, onnu: 1, one: 1,
  do: 2, rendu: 2, be: 2, don: 2, two: 2,
  teen: 3, moonu: 3, mooru: 3, tran: 3, three: 3,
  char: 4, chaar: 4, naalu: 4, naangu: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, pach: 5, paach: 5, anju: 5, aindhu: 5, five: 5,
  chhe: 6, che: 6, chha: 6, aaru: 6, saha: 6, six: 6,
  saat: 7, sat: 7, ezhu: 7, seven: 7,
  aath: 8, aat: 8, ettu: 8, eight: 8,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8,
  'ஒன்று': 1, 'இரண்டு': 2, 'மூன்று': 3, 'நான்கு': 4, 'ஐந்து': 5, 'ஆறு': 6, 'ஏழு': 7, 'எட்டு': 8,
};

const TYPE_WORDS = {
  cnc: ['cnc', 'सीएनसी', 'சிஎன்சி'],
  press: ['press', 'pres', 'प्रेस', 'பிரஸ்'],
  lathe: ['lathe', 'lath', 'लेथ', 'லேத்'],
  grinder: ['grinder', 'grinding', 'ग्राइंडर', 'கிரைண்டர்'],
  packing: ['packing', 'पैकिंग', 'பேக்கிங்'],
  furnace: ['furnace', 'bhatti', 'भट्टी', 'ஃபர்னேஸ்'],
};
const MACHINE_WORDS = ['machine', 'machin', 'masheen', 'मशीन', 'இயந்திரம்', 'மெஷின்', 'મશીન'];

// Build a case-insensitive regex from fragments with ASCII-letter boundaries
// (\b does not work for Devanagari / Tamil / Gujarati).
const rx = (words) => new RegExp(`(?<![a-z])(?:${words.join('|')})(?![a-z])`, 'i');

const ACTION_RULES = [
  ['lubrication', rx(['grease\\w*', 'oil(?:ed|ing)?', 'lubric\\w*', 'tel dal\\w*', 'ennai', 'கிரீஸ்', 'எண்ணெய்', 'ग्रीस', 'तेल', 'ગ્રીસ'])],
  ['cleaning', rx(['saaf', 'safai', 'clean\\w*', 'sutham', 'suthham', 'सफाई', 'साफ', 'சுத்தம்', 'સફાઈ'])],
  ['setup_changeover', rx(['set ?up', 'changeover', 'die change', 'die lagaya', 'सेटअप'])],
  ['repair', rx(['repair\\w*', 'replac\\w*', 'change (?:kiya|kela|panni\\w*|kari|kar)', 'changed', 'badla', 'badal\\w*', 'maathi\\w*', 'theek kiya', 'durusti', 'fix(?:ed)?', 'रिपेयर', 'बदला', 'दुरुस्ती'])],
  ['material_change', rx(['coolant', 'refill\\w*', 'raw material', 'material', 'kachcha', 'कूलेंट', 'மெட்டீரியல்'])],
  ['inspection', rx(['check\\w*', 'inspect\\w*', 'jaanch', 'jach', 'tapas\\w*', 'चेक', 'जांच', 'તપાસ'])],
  ['breakdown', rx(['band', 'breakdown', 'break down', 'stopped', 'ruk\\w*', 'nilai', 'nindru\\w*', 'toot\\w*', 'tut\\w*', 'kharab\\w*', 'bigad\\w*', 'bighad\\w*', 'garam', 'overheat\\w*', 'ghis\\w*', 'ghasa\\w*', 'awaaz', 'aawaz', 'noise', 'sound', 'leak\\w*', 'problem', 'issue', 'खराब', 'பழுது', 'બંધ'])],
  ['production_update', rx(['production', 'pieces?', 'pcs', 'units', 'nag', 'प्रोडक्शन', 'उत्पादन'])],
];

const OUTCOME_RULES = [
  ['still_faulty', rx(['abhi bhi', 'ab bhi', 'still', 'innum', 'ajun', 'haji', 'nahi chal\\w*', 'not working'])],
  ['stopped', rx(['band', 'stopped', 'ruk\\w*', 'nilai', 'nindru\\w*', 'बंद'])],
  ['improved', rx(['behtar', 'better', 'improv\\w*', 'kam ho gaya', 'saru'])],
  ['normal', rx(['chal raha', 'chal rahi', 'chalu', 'theek ho', 'theek hai', 'theek chal', 'sari', 'normal', 'ok', 'all good', 'sahi chal', 'barabar', 'ठीक', 'சரி'])],
];

const ACTION_EN = {
  lubrication: 'Lubrication', cleaning: 'Cleaning', setup_changeover: 'Setup / changeover', repair: 'Repair',
  material_change: 'Material change', inspection: 'Inspection', breakdown: 'Breakdown',
  production_update: 'Production update', other: 'Other',
};
const PART_WORDS = ['bearing', 'belt', 'motor', 'coolant', 'grease', 'oil', 'wheel', 'die', 'coupling', 'fuse', 'filter', 'hose', 'valve', 'cutter', 'tool', 'insert', 'chain'];

function tokenize(text) {
  return text.toLowerCase().replace(/[.,!?;:()"']/g, ' ').split(/\s+/).filter(Boolean);
}
function numFrom(tok) {
  if (tok == null) return null;
  if (/^\d+$/.test(tok)) return Number(tok);
  return NUM_WORDS[tok] ?? null;
}

function byTypeNumber(type, n) {
  return MACHINES.find((m) => m.type === type && m.number === n) || null;
}

function findMachine(text, tokens, aliases = {}) {
  // 0. supervisor-taught aliases ("heard word" -> machine)
  for (const t of tokens) if (aliases[t]) return { machine: MACHINES.find((m) => m.id === aliases[t]), confidence: 0.85 };

  // 1. explicit id, "cnc-1", "press 4"
  const direct = text.toLowerCase().match(/(cnc|press|lathe|grinder|packing|furnace)[\s-]*(\d)(?!\d)/);
  if (direct) {
    const m = byTypeNumber(direct[1], Number(direct[2]));
    if (m) return { machine: m, confidence: 0.95 };
  }
  // 2. type word with a number word nearby: "Press char pe", "CNC ondru la"
  for (let i = 0; i < tokens.length; i++) {
    const type = Object.keys(TYPE_WORDS).find((k) => TYPE_WORDS[k].includes(tokens[i]));
    if (!type) continue;
    const window = [tokens[i + 1], tokens[i + 2], tokens[i + 3], tokens[i - 1]];
    for (const w of window) {
      const m = byTypeNumber(type, numFrom(w));
      if (m) return { machine: m, confidence: 0.9 };
    }
    const sameType = MACHINES.filter((m) => m.type === type);
    if (sameType.length === 1) return { machine: sameType[0], confidence: 0.75 };
  }
  // 3. "machine 6" style: number only, numbers are unique across the floor
  for (let i = 0; i < tokens.length; i++) {
    if (!MACHINE_WORDS.includes(tokens[i])) continue;
    for (const w of [tokens[i + 1], tokens[i + 2]]) {
      const n = numFrom(w);
      const m = n && MACHINES.find((x) => x.number === n);
      if (m) return { machine: m, confidence: 0.8 };
    }
  }
  return { machine: null, confidence: 0 };
}

function findDuration(tokens) {
  const joined = tokens.join(' ');
  if (/dedh ghant/.test(joined)) return 90;
  if (/(adha|aadha|aadha) ghant/.test(joined)) return 30;
  for (let i = 0; i < tokens.length; i++) {
    if (/^(ghanta|ghante|ghanta|hours?|hrs?|mani)$/.test(tokens[i])) {
      const n = numFrom(tokens[i - 1]);
      if (n) return n * 60;
    }
    if (/^(minute|minutes|min|mins|minit)$/.test(tokens[i])) {
      const n = numFrom(tokens[i - 1]);
      if (n) return n;
    }
  }
  return null;
}

function findQuantity(text) {
  const m = text.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(pieces|piece|pcs|units|nos|kg|litres|litre|liters|liter|ltr)\b/);
  if (!m) return { quantity: null, unit: null };
  const unit = /^piece/.test(m[2]) || m[2] === 'pcs' ? 'pieces' : m[2];
  return { quantity: Number(m[1]), unit };
}

function firstMatch(rules, text) {
  for (const [key, re] of rules) if (re.test(text)) return key;
  return null;
}

function findIssue(text, action, outcome) {
  if (action !== 'breakdown' && outcome !== 'still_faulty') return null;
  const clauses = text.split(/[,;]| aur | and /i).map((c) => c.trim()).filter(Boolean);
  const fault = ACTION_RULES.find(([k]) => k === 'breakdown')[1];
  return clauses.find((c) => fault.test(c)) || null;
}

function extract(text, opts = {}) {
  const lang = opts.lang || 'hi';
  const clean = String(text || '').trim();
  const tokens = tokenize(clean);
  const { machine, confidence: mConf } = findMachine(clean, tokens, opts.aliases || {});
  const action = firstMatch(ACTION_RULES, clean) || 'other';
  const outcome = firstMatch(OUTCOME_RULES, clean) || 'unknown';
  const { quantity, unit } = findQuantity(clean);
  const parts = PART_WORDS.filter((p) => new RegExp(`(?<![a-z])${p}`, 'i').test(clean));

  return finalize({
    machine_id: machine ? machine.id : null,
    action_type: action,
    outcome,
    quantity,
    unit,
    duration_minutes: findDuration(tokens),
    parts_or_materials: parts,
    issue_reported: findIssue(clean, action, outcome),
    confidence: {
      machine_id: mConf,
      action_type: action === 'other' ? 0.3 : 0.8,
      outcome: outcome === 'unknown' ? 0.4 : 0.7,
    },
    transcript_raw: clean,
    engine: 'rules',
  }, lang);
}

// Validate whatever an engine returned (rules or LLM) and add read-back text.
function finalize(rec, lang) {
  const machine = MACHINES.find((m) => m.id === rec.machine_id);
  const out = { ...rec, machine_id: machine ? machine.id : null };
  if (!ACTION_EN[out.action_type]) out.action_type = 'other';
  if (!['normal', 'improved', 'still_faulty', 'stopped', 'unknown'].includes(out.outcome)) out.outcome = 'unknown';
  out.parts_or_materials = out.parts_or_materials || [];
  const detailParts = out.parts_or_materials.slice(0, 2).join(', ');
  out.action_detail = out.action_detail || `${ACTION_EN[out.action_type]}${detailParts ? ` (${detailParts})` : ''}`;
  out.confidence = out.confidence || {};
  const low = Object.entries(out.confidence).filter(([, v]) => v < 0.7).map(([k]) => k);
  out.needs_clarification = out.machine_id ? low.filter((k) => k !== 'outcome') : ['machine_id', ...low.filter((k) => k !== 'machine_id' && k !== 'outcome')];
  out.min_confidence = Math.min(...Object.values(out.confidence).concat(1));
  out.language = lang;
  out.readback_text = readback(out, lang);
  out.followup_text = out.machine_id ? null : pick(PROMPTS, lang).ask_machine;
  return out;
}

module.exports = { extract, finalize, ACTION_EN, PART_WORDS };
