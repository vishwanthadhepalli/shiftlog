'use strict';
// Run with: node test/extractor.test.js
const assert = require('assert');
const { extract } = require('../lib/extractor');

const cases = [
  ['Aaj machine mein grease fill kiya, uske baad production theek ho gaya.', { machine_id: null, action_type: 'lubrication', outcome: 'normal' }],
  ['Press char pe bearing change kiya, dedh ghanta laga, ab chal raha hai.', { machine_id: 'Press-4', action_type: 'repair', outcome: 'normal', duration_minutes: 90 }],
  ['CNC ondru la coolant kammi aachu, refill pannitten, 240 pieces aachu.', { machine_id: 'CNC-1', action_type: 'material_change', quantity: 240, unit: 'pieces' }],
  ['Lathe paanch band padla, motor garam zhala, supervisor la sangitla.', { machine_id: 'Lathe-5', action_type: 'breakdown', outcome: 'stopped' }],
  ['Machine 6 ka wheel ghis gaya hai, abhi bhi awaaz aa rahi hai.', { machine_id: 'Grinder-6', action_type: 'breakdown', outcome: 'still_faulty' }],
  ['CNC-2 ki safai ki', { machine_id: 'CNC-2', action_type: 'cleaning' }],
];

let failed = 0;
for (const [text, expected] of cases) {
  const got = extract(text, { lang: 'hi' });
  for (const [k, v] of Object.entries(expected)) {
    try { assert.strictEqual(got[k], v); } catch { failed++; console.error(`FAIL "${text}" -> ${k}: expected ${v}, got ${got[k]}`); }
  }
}

// a missing machine must trigger a follow-up question in the operator's language
const r = extract('grease dala', { lang: 'ta' });
assert.strictEqual(r.machine_id, null);
assert.ok(r.followup_text && r.needs_clarification.includes('machine_id'));

// a supervisor-taught alias resolves an otherwise unknown word
assert.strictEqual(extract('pehli wali ka grease dala', { aliases: { pehli: 'CNC-1' } }).machine_id, 'CNC-1');

if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log(`ok - ${cases.length} utterances and follow-up checks passed`);
