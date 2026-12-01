'use strict';
// Static factory data (machines, operators) and seed history for the demo.

const MACHINES = [
  { id: 'CNC-1', type: 'cnc', number: 1, line: 'A' },
  { id: 'CNC-2', type: 'cnc', number: 2, line: 'A' },
  { id: 'Press-3', type: 'press', number: 3, line: 'B' },
  { id: 'Press-4', type: 'press', number: 4, line: 'B' },
  { id: 'Lathe-5', type: 'lathe', number: 5, line: 'A' },
  { id: 'Grinder-6', type: 'grinder', number: 6, line: 'C' },
  { id: 'Packing-7', type: 'packing', number: 7, line: 'C' },
  { id: 'Furnace-8', type: 'furnace', number: 8, line: 'C' },
];

const OPERATORS = [
  { id: 'op1', name: 'Ramesh Kumar', lang: 'hi' },
  { id: 'op2', name: 'Murugan S', lang: 'ta' },
  { id: 'op3', name: 'Santosh Patil', lang: 'mr' },
  { id: 'op4', name: 'Kiran Patel', lang: 'gu' },
  { id: 'op5', name: 'Anita Singh', lang: 'hi' },
];

const LANGS = {
  hi: { label: 'हिन्दी', speech: 'hi-IN', whisper: 'hi' },
  ta: { label: 'தமிழ்', speech: 'ta-IN', whisper: 'ta' },
  mr: { label: 'मराठी', speech: 'mr-IN', whisper: 'mr' },
  gu: { label: 'ગુજરાતી', speech: 'gu-IN', whisper: 'gu' },
  en: { label: 'English', speech: 'en-IN', whisper: 'en' },
};

// [daysAgo, hour, operator, machine, action, outcome, transcript, detail, issue, qty, unit]
const SEED_ROWS = [
  [6, 9, 'op1', 'Press-4', 'breakdown', 'stopped', 'Press char band pad gaya, belt toot gaya', 'Breakdown (belt)', 'belt toot gaya'],
  [6, 11, 'op1', 'Press-4', 'repair', 'normal', 'Press char pe belt change kiya, ab chal raha hai', 'Repair (belt)', null],
  [5, 10, 'op2', 'CNC-1', 'lubrication', 'normal', 'CNC ondru la grease potten, sari', 'Lubrication (grease)', null],
  [5, 14, 'op3', 'Lathe-5', 'cleaning', 'normal', 'Lathe paanch chi safai keli', 'Cleaning', null],
  [4, 9, 'op1', 'Press-4', 'breakdown', 'still_faulty', 'Press char se phir awaaz aa rahi hai, bearing se', 'Breakdown (bearing)', 'awaaz from bearing'],
  [4, 12, 'op4', 'Grinder-6', 'inspection', 'normal', 'Grinder chha check karyu, badhu barabar', 'Inspection', null],
  [3, 10, 'op1', 'Press-4', 'repair', 'improved', 'Press char bearing change kiya, pehle se behtar hai', 'Repair (bearing)', null],
  [3, 15, 'op2', 'CNC-2', 'material_change', 'normal', 'CNC rendu coolant refill pannen', 'Material change (coolant)', null],
  [2, 9, 'op5', 'Furnace-8', 'inspection', 'normal', 'Furnace aath ka temperature check kiya, theek hai', 'Inspection', null],
  [2, 11, 'op1', 'Press-4', 'breakdown', 'stopped', 'Press char ka motor garam ho gaya, band kiya', 'Breakdown (motor)', 'motor garam ho gaya'],
  [2, 16, 'op3', 'Packing-7', 'production_update', 'normal', 'Packing saat 600 pieces zhale', 'Production update', null, 600, 'pieces'],
  [1, 9, 'op2', 'CNC-1', 'production_update', 'normal', 'CNC ondru la 240 pieces aachu', 'Production update', null, 240, 'pieces'],
  [1, 10, 'op4', 'Grinder-6', 'breakdown', 'still_faulty', 'Grinder chha nu wheel ghasai gayu, haji awaaz che', 'Breakdown (wheel)', 'wheel worn, noise'],
  [1, 13, 'op1', 'Press-3', 'lubrication', 'normal', 'Press teen mein grease dala, theek chal raha hai', 'Lubrication (grease)', null],
  [1, 15, 'op5', 'Lathe-5', 'setup_changeover', 'normal', 'Lathe paanch ka setup change kiya', 'Setup / changeover', null],
  [0, 8, 'op1', 'Press-4', 'lubrication', 'normal', 'Press char mein grease dala, ab theek hai', 'Lubrication (grease)', null],
  [0, 9, 'op2', 'CNC-1', 'material_change', 'normal', 'CNC ondru coolant refill pannitten', 'Material change (coolant)', null],
  [0, 10, 'op3', 'Lathe-5', 'production_update', 'normal', 'Lathe paanch 180 pieces zhale', 'Production update', null, 180, 'pieces'],
  [0, 11, 'op4', 'Grinder-6', 'repair', 'improved', 'Grinder chha nu wheel badlyu, have saru che', 'Repair (wheel)', null],
  [0, 12, 'op5', 'Packing-7', 'cleaning', 'normal', 'Packing saat ki safai ki', 'Cleaning', null],
];

function buildSeed(now = new Date()) {
  const byOp = Object.fromEntries(OPERATORS.map((o) => [o.id, o]));
  return SEED_ROWS.map((r, i) => {
    const [daysAgo, hour, op, machine, action, outcome, transcript, detail, issue, qty, unit] = r;
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(Math.min(hour, daysAgo === 0 ? Math.max(now.getHours(), 8) : hour), 0, 0, 0);
    return {
      id: `seed${i + 1}`,
      operator_id: op,
      operator_name: byOp[op].name,
      machine_id: machine,
      action_type: action,
      action_detail: detail,
      outcome,
      quantity: qty ?? null,
      unit: unit ?? null,
      duration_minutes: null,
      parts_or_materials: [],
      issue_reported: issue ?? null,
      transcript_raw: transcript,
      language: byOp[op].lang,
      min_confidence: 0.85,
      status: 'confirmed',
      created_at: d.toISOString(),
    };
  });
}

module.exports = { MACHINES, OPERATORS, LANGS, buildSeed };
