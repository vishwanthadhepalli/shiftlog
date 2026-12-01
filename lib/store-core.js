'use strict';
// Store logic (entries + supervisor corrections + daily summary) over a plain db object.
// Persistence is injected: lib/store.js saves to a JSON file (Node), worker.mjs saves
// to a Durable Object (Cloudflare).

const { MACHINES, OPERATORS, buildSeed } = require('./data');

const freshDb = () => ({ entries: buildSeed(), corrections: [], counter: 0 });

// "Today" is the calendar day in TZ (Asia/Kolkata on Cloudflare, local time otherwise).
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: process.env.TZ || undefined });
const sameDay = (iso, ref = new Date()) => dayKey(iso) === dayKey(ref);

function createStore(db, persist = () => {}) {
  const save = () => persist(db);

  function list({ machine, day } = {}) {
    let rows = db.entries.slice();
    if (machine) rows = rows.filter((e) => e.machine_id === machine);
    if (day === 'today') rows = rows.filter((e) => sameDay(e.created_at));
    return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  function add(input) {
    const op = OPERATORS.find((o) => o.id === input.operator_id);
    const entry = {
      id: `e${Date.now().toString(36)}${(db.counter++).toString(36)}`,
      operator_id: input.operator_id || null,
      operator_name: op ? op.name : 'Unknown',
      machine_id: input.machine_id || null,
      action_type: input.action_type || 'other',
      action_detail: input.action_detail || '',
      outcome: input.outcome || 'unknown',
      quantity: input.quantity ?? null,
      unit: input.unit ?? null,
      duration_minutes: input.duration_minutes ?? null,
      parts_or_materials: input.parts_or_materials || [],
      issue_reported: input.issue_reported || null,
      transcript_raw: input.transcript_raw || '',
      language: input.language || 'hi',
      min_confidence: input.min_confidence ?? 1,
      status: input.status === 'needs_review' ? 'needs_review' : 'confirmed',
      created_at: input.created_at || new Date().toISOString(),
    };
    db.entries.push(entry);
    save();
    return entry;
  }

  function update(id, patch) {
    const e = db.entries.find((x) => x.id === id);
    if (!e) return null;
    for (const k of ['machine_id', 'action_type', 'action_detail', 'outcome', 'quantity', 'unit', 'status', 'issue_reported']) {
      if (k in patch) e[k] = patch[k];
    }
    save();
    return e;
  }

  function approveToday() {
    let n = 0;
    for (const e of db.entries) {
      if (sameDay(e.created_at) && e.status !== 'approved') {
        e.status = e.status === 'needs_review' ? 'corrected' : 'approved';
        n++;
      }
    }
    save();
    return n;
  }

  function addCorrection(heard, machineId) {
    const word = String(heard || '').toLowerCase().trim();
    if (!word || !MACHINES.some((m) => m.id === machineId)) return null;
    db.corrections = db.corrections.filter((c) => c.heard !== word);
    db.corrections.push({ heard: word, meant: machineId });
    save();
    return { heard: word, meant: machineId };
  }

  const aliasMap = () => Object.fromEntries(db.corrections.map((c) => [c.heard, c.meant]));

  // Owner view: today's numbers, repeated problems, silent machines.
  function summary() {
    const today = db.entries.filter((e) => sameDay(e.created_at));
    const problem = (e) => e.action_type === 'breakdown' || e.outcome === 'still_faulty' || e.outcome === 'stopped';
    const weekAgo = Date.now() - 7 * 864e5;
    const issues = [...new Set(today.filter(problem).map((e) => e.machine_id))].filter(Boolean);

    const repeats = [];
    for (const m of MACHINES) {
      const counts = {};
      for (const e of db.entries) {
        if (e.machine_id === m.id && new Date(e.created_at).getTime() >= weekAgo && (e.action_type === 'breakdown' || e.action_type === 'repair')) {
          counts[e.action_type] = (counts[e.action_type] || 0) + 1;
        }
      }
      const total = (counts.breakdown || 0) + (counts.repair || 0);
      if ((counts.breakdown || 0) >= 3 || total >= 4) repeats.push({ machine: m.id, breakdowns: counts.breakdown || 0, repairs: counts.repair || 0 });
    }

    const logged = new Set(today.map((e) => e.machine_id));
    const silent = MACHINES.filter((m) => !logged.has(m.id)).map((m) => ({ machine: m.id, line: m.line }));
    const needsReview = today.filter((e) => e.status === 'needs_review').length;

    const lines = [
      `ShiftLog summary - ${dayKey(new Date())}`,
      `Entries today: ${today.length}${needsReview ? ` (${needsReview} need review)` : ''}`,
      `Machines with issues: ${issues.join(', ') || 'none'}`,
      `Repeated problems (7 days): ${repeats.map((r) => `${r.machine} (${r.breakdowns} breakdowns, ${r.repairs} repairs)`).join('; ') || 'none'}`,
      `No log today: ${silent.map((s) => s.machine).join(', ') || 'none'}`,
    ];
    return { total_today: today.length, needs_review: needsReview, issues, repeats, silent, text: lines.join('\n') };
  }

  return { list, add, update, approveToday, addCorrection, aliasMap, summary };
}

module.exports = { createStore, freshDb };
