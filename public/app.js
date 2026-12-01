'use strict';
// ShiftLog client: voice flow (capture -> extract -> read back -> confirm -> save),
// supervisor review, owner summary and a test mode. No build step, no dependencies.

const $ = (id) => document.getElementById(id);
const api = async (url, opts = {}) => {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.message || body.error || res.statusText), { status: res.status, body });
  return body;
};
const post = (url, data) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

const SAMPLES = [
  'Aaj machine mein grease fill kiya, uske baad production theek ho gaya.',
  'Press char pe bearing change kiya, dedh ghanta laga, ab chal raha hai.',
  'CNC ondru la coolant kammi aachu, refill pannitten, 240 pieces aachu.',
  'Lathe paanch band padla, motor garam zhala, supervisor la sangitla.',
  'Machine 6 ka wheel ghis gaya hai, abhi bhi awaaz aa rahi hai.',
];
const YES_WORDS = ['haan', 'han', 'ha', 'hanji', 'sahi', 'theek', 'ok', 'okay', 'yes', 'aam', 'aamam', 'sariya', 'sari', 'ho', 'hoy', 'saachu', 'हाँ', 'हां', 'सही', 'ठीक', 'हो', 'ஆம்', 'சரி', 'હા', 'સાચું'];
const NO_WORDS = ['nahi', 'nahin', 'nai', 'galat', 'no', 'illa', 'illai', 'nako', 'naahi', 'na', 'नहीं', 'गलत', 'नाही', 'नको', 'இல்லை', 'தவறு', 'ના', 'ખોટું'];

const state = {
  config: null, machines: [], operators: [], lang: 'hi', operatorId: null,
  busy: false, cancelCapture: null, awaitingAnswer: null,
};
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const prompts = () => state.config.prompts[state.lang] || state.config.prompts.en;
const ACTION_LABEL = { lubrication: 'Lubrication', cleaning: 'Cleaning', setup_changeover: 'Setup', repair: 'Repair', material_change: 'Material', inspection: 'Inspection', breakdown: 'Breakdown', production_update: 'Production', other: 'Other' };
const OUTCOME_LABEL = { normal: 'Normal', improved: 'Improved', still_faulty: 'Still faulty', stopped: 'Stopped', unknown: '-' };

/* ---------- audio helpers: TTS, beep, level meter ---------- */

function speak(text) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window) || !text) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = state.config.languages[state.lang].speech;
    u.rate = 0.92;
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 9000); // some browsers never fire onend
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}

function beep(freq = 880, ms = 120) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, ms);
  } catch { /* audio not allowed yet */ }
}

const meterEl = $('meter');
for (let i = 0; i < 24; i++) meterEl.appendChild(document.createElement('i'));
const bars = [...meterEl.children];

// Opens the mic with noise suppression and reports a level; returns a stop() function and stats.
async function openMeter() {
  const stats = { peak: 0, frames: 0, sum: 0 };
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true, channelCount: 1, sampleRate: 16000 },
    });
  } catch { return { stream: null, stats, stop() {} }; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  let raf;
  const tick = () => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / buf.length);
    stats.peak = Math.max(stats.peak, rms);
    stats.sum += rms; stats.frames++;
    stats.current = rms;
    bars.forEach((b, i) => { b.style.height = `${4 + Math.min(1, rms * 6) * 36 * (0.4 + 0.6 * Math.abs(Math.sin(i + stats.frames / 3)))}px`; });
    raf = requestAnimationFrame(tick);
  };
  tick();
  return {
    stream, stats,
    stop() { cancelAnimationFrame(raf); bars.forEach((b) => (b.style.height = '4px')); stream.getTracks().forEach((t) => t.stop()); ctx.close(); },
  };
}

/* ---------- capture: browser speech recognition or recorded audio -> text ---------- */

function setStatus(text, cls = '') { const s = $('status'); s.textContent = text; s.className = `status ${cls}`; }

async function capture({ silenceMs = 2500, maxMs = 60000 } = {}) {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const useServer = state.config.stt === 'openai' && window.MediaRecorder;
  if (!useServer && !Rec) {
    setStatus('Speech input not supported in this browser. Use Test tab.', 'live');
    return '';
  }
  beep(880);
  $('speak').classList.add('live');
  setStatus(prompts().listening, 'live');
  const meter = await openMeter();
  let text = '';
  try {
    text = useServer ? await recordToText(meter, silenceMs, maxMs) : await browserListen(Rec, maxMs);
  } finally {
    meter.stop();
    $('speak').classList.remove('live');
    beep(520);
  }
  if (!text.trim() && meter.stats.frames && meter.stats.peak < 0.02) setStatus(prompts().noisy, 'live'); // heard almost nothing
  return text.trim();
}

function browserListen(Rec, maxMs) {
  return new Promise((resolve) => {
    const rec = new Rec();
    rec.lang = state.config.languages[state.lang].speech;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let out = '';
    const finish = () => { clearTimeout(timer); state.cancelCapture = null; resolve(out); };
    const timer = setTimeout(() => rec.stop(), maxMs);
    rec.onresult = (e) => { for (const r of e.results) out += `${r[0].transcript} `; };
    rec.onerror = finish;
    rec.onend = finish;
    state.cancelCapture = () => rec.abort();
    rec.start();
  });
}

function recordToText(meter, silenceMs, maxMs) {
  return new Promise((resolve) => {
    if (!meter.stream) return resolve('');
    const chunks = [];
    const mr = new MediaRecorder(meter.stream);
    let spoke = false, quietSince = Date.now();
    const started = Date.now();
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      clearInterval(watch);
      state.cancelCapture = null;
      if (!spoke) return resolve('');
      setStatus('…', '');
      try {
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        const r = await api(`/api/transcribe?lang=${state.lang}`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
        resolve(r.text || '');
      } catch (err) { setStatus(err.message, 'live'); resolve(''); }
    };
    // auto-stop after silence, once the person has started speaking
    const watch = setInterval(() => {
      const level = meter.stats.current || 0;
      if (level > 0.03) { spoke = true; quietSince = Date.now(); }
      if ((spoke && Date.now() - quietSince > silenceMs) || Date.now() - started > maxMs) mr.stop();
    }, 150);
    state.cancelCapture = () => { spoke = false; mr.stop(); };
    mr.start();
  });
}

function parseYesNo(text) {
  const words = text.toLowerCase().replace(/[.,!?]/g, ' ').split(/\s+/);
  if (words.some((w) => NO_WORDS.includes(w))) return false;
  if (words.some((w) => YES_WORDS.includes(w))) return true;
  return null;
}

/* ---------- the operator flow ---------- */

function showResult(rec) {
  $('result-card').hidden = false;
  $('r-transcript').textContent = `“${rec.transcript_raw}”`;
  $('r-machine').textContent = rec.machine_id || '?';
  $('r-machine').parentElement.classList.toggle('bad', !rec.machine_id);
  $('r-action').textContent = ACTION_LABEL[rec.action_type] || rec.action_type;
  $('r-outcome').textContent = OUTCOME_LABEL[rec.outcome] || '-';
  $('r-readback').textContent = rec.readback_text;
}

function askYesNo() {
  $('yesno').hidden = false;
  $('lbl-yes').textContent = prompts().yes;
  $('lbl-no').textContent = prompts().no;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      state.cancelCapture?.();
      $('yesno').hidden = true;
      $('btn-yes').onclick = $('btn-no').onclick = null;
      resolve(v);
    };
    $('btn-yes').onclick = () => finish(true);
    $('btn-no').onclick = () => finish(false);
    // also accept a spoken answer; buttons stay available if it can't be understood
    capture({ silenceMs: 1500, maxMs: 8000 }).then((t) => { const v = parseYesNo(t); if (v !== null) finish(v); });
  });
}

async function saveEntry(rec, status) {
  const payload = { ...rec, operator_id: state.operatorId, status, language: state.lang };
  try {
    await post('/api/entries', payload);
  } catch {
    const q = store.get('pending', []);
    q.push(payload);
    store.set('pending', q);
    updatePending();
  }
}

async function flushPending() {
  const q = store.get('pending', []);
  if (!q.length || !navigator.onLine) return;
  const rest = [];
  for (const p of q) { try { await post('/api/entries', p); } catch { rest.push(p); } }
  store.set('pending', rest);
  updatePending();
}
function updatePending() {
  const n = store.get('pending', []).length;
  $('chip-pending').hidden = !n;
  $('chip-pending').textContent = `${n} saved, will send`;
}

async function runFlow(initialText) {
  if (state.busy) return;
  state.busy = true;
  $('speak').disabled = true;
  try {
    let attempts = 0;
    let text = initialText ?? '';
    while (attempts < 2) {
      if (!text) text = await capture();
      if (!text) { setStatus(prompts().again, 'live'); await speak(prompts().again); text = ''; attempts++; continue; }
      setStatus('…');
      let rec = await post('/api/extract', { transcript: text, language: state.lang });
      // at most two spoken follow-ups, only for the missing machine
      for (let f = 0; f < 2 && !rec.machine_id; f++) {
        showResult(rec);
        await speak(rec.followup_text);
        const more = await capture();
        if (!more) break;
        text = `${text} ${more}`;
        rec = await post('/api/extract', { transcript: text, language: state.lang });
      }
      showResult(rec);
      setStatus(rec.readback_text);
      await speak(rec.readback_text);
      const ok = await askYesNo();
      if (ok) {
        await saveEntry(rec, rec.machine_id ? 'confirmed' : 'needs_review');
        beep(1046, 200);
        setStatus(prompts().saved, 'ok');
        await speak(prompts().saved);
        setTimeout(() => ($('result-card').hidden = true), 2500);
        return;
      }
      attempts++;
      if (attempts < 2) { setStatus(prompts().again, 'live'); await speak(prompts().again); text = ''; }
      else {
        await saveEntry(rec, 'needs_review');
        setStatus(prompts().review, 'ok');
        await speak(prompts().review);
      }
    }
  } catch (err) {
    setStatus(`Error: ${err.message}`, 'live');
  } finally {
    state.busy = false;
    $('speak').disabled = false;
    $('yesno').hidden = true;
  }
}

/* ---------- supervisor ---------- */

const opt = (value, label, current) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;

async function loadSupervisor() {
  const rows = await api('/api/entries?day=today');
  rows.sort((a, b) => (b.status === 'needs_review') - (a.status === 'needs_review') || b.created_at.localeCompare(a.created_at));
  $('sup-list').innerHTML = rows.length ? '' : '<p class="hint">No entries yet today. Use the Operator tab or Test tab.</p>';
  for (const e of rows) {
    const el = document.createElement('div');
    el.className = `entry ${e.status === 'needs_review' ? 'review' : ''}`;
    const time = new Date(e.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    el.innerHTML = `
      <div class="meta"><span>${time} · ${e.operator_name}</span><span class="badge ${e.status === 'needs_review' ? 'review' : e.status === 'approved' ? 'approved' : ''}">${e.status.replace('_', ' ')}${e.min_confidence < 0.7 ? ' · low conf' : ''}</span></div>
      <div class="tr">“${e.transcript_raw}”</div>
      <div class="edit">
        <select data-k="machine_id"><option value="">machine?</option>${state.machines.map((m) => opt(m.id, m.id, e.machine_id)).join('')}</select>
        <select data-k="action_type">${Object.entries(ACTION_LABEL).map(([k, v]) => opt(k, v, e.action_type)).join('')}</select>
        <select data-k="outcome">${Object.entries(OUTCOME_LABEL).map(([k, v]) => opt(k, v === '-' ? 'unknown' : v, e.outcome)).join('')}</select>
      </div>`;
    el.querySelectorAll('select').forEach((sel) => {
      sel.onchange = async () => {
        const patch = { [sel.dataset.k]: sel.value || null, status: 'corrected' };
        if (sel.dataset.k === 'machine_id' && sel.value && e.machine_id !== sel.value) {
          const heard = window.prompt('Which spoken word meant this machine? (optional, helps next time)', '');
          if (heard) await post('/api/corrections', { heard, meant: sel.value }).catch(() => {});
        }
        await api(`/api/entries/${e.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
        loadSupervisor();
      };
    });
    $('sup-list').appendChild(el);
  }
}

/* ---------- owner ---------- */

async function loadOwner() {
  const s = await api('/api/summary');
  $('summary-text').textContent = s.text;
  $('wa-share').href = `https://wa.me/?text=${encodeURIComponent(s.text)}`;
  const stat = (n, label, alert) => `<div class="stat ${alert ? 'alert' : ''}"><b>${n}</b><span>${label}</span></div>`;
  $('owner-cards').innerHTML = [
    stat(s.total_today, 'entries today'),
    stat(s.needs_review, 'need review', s.needs_review),
    stat(s.issues.length, 'machines with issues', s.issues.length),
    stat(s.repeats.length, 'repeat problems (7d)', s.repeats.length),
    stat(s.silent.length, 'machines with no log', s.silent.length),
  ].join('');
  if (!$('hist-machine').options.length) {
    $('hist-machine').innerHTML = state.machines.map((m) => `<option>${m.id}</option>`).join('');
    $('hist-machine').onchange = loadTimeline;
  }
  loadTimeline();
}

async function loadTimeline() {
  const rows = await api(`/api/entries?machine=${encodeURIComponent($('hist-machine').value)}`);
  $('timeline').innerHTML = rows.length ? rows.map((e) => {
    const d = new Date(e.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `<div class="tl"><b>${ACTION_LABEL[e.action_type]}</b> · ${OUTCOME_LABEL[e.outcome]}<small>${d} · ${e.operator_name}${e.issue_reported ? ` · ${e.issue_reported}` : ''}</small></div>`;
  }).join('') : '<p class="hint">No history for this machine yet.</p>';
}

/* ---------- test mode ---------- */

async function runTest(flow) {
  const text = $('test-text').value.trim();
  if (!text) return;
  if (flow) { activateTab('operator'); return runFlow(text); }
  const rec = await post('/api/extract', { transcript: text, language: state.lang });
  $('test-out').textContent = JSON.stringify(rec, null, 2);
}

async function testAudio(file) {
  try {
    const r = await api(`/api/transcribe?lang=${state.lang}`, { method: 'POST', headers: { 'Content-Type': file.type || 'audio/webm' }, body: file });
    $('test-text').value = r.text;
    runTest(false);
  } catch (err) {
    $('test-out').textContent = err.status === 501 ? 'Key not set: audio-file transcription needs OPENAI_API_KEY. Type the text instead.' : `Error: ${err.message}`;
  }
}

/* ---------- boot ---------- */

function activateTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
  $('speak').style.display = name === 'operator' ? '' : 'none';
  if (name === 'supervisor') loadSupervisor();
  if (name === 'owner') loadOwner();
}

function setLang(lang) {
  state.lang = lang;
  store.set('lang', lang);
  $('speak-label').textContent = prompts().speak;
  $('lbl-yes').textContent = prompts().yes;
  $('lbl-no').textContent = prompts().no;
}

async function boot() {
  [state.config, state.machines, state.operators] = await Promise.all([api('/api/config'), api('/api/machines'), api('/api/operators')]);
  $('chip-engine').textContent = state.config.key_set ? 'OpenAI speech + AI' : 'Browser speech + rules';
  if (state.config.note) { $('banner').hidden = false; $('banner').textContent = `Key not set: ${state.config.note.replace('key not set: ', '')}`; }

  $('op-select').innerHTML = state.operators.map((o) => `<option value="${o.id}">${o.name}</option>`).join('');
  $('lang-select').innerHTML = Object.entries(state.config.languages).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  state.operatorId = store.get('operator', state.operators[0].id);
  $('op-select').value = state.operatorId;
  $('op-select').onchange = (e) => {
    state.operatorId = e.target.value; store.set('operator', state.operatorId);
    const op = state.operators.find((o) => o.id === state.operatorId);
    if (op) { $('lang-select').value = op.lang; setLang(op.lang); }
  };
  $('lang-select').onchange = (e) => setLang(e.target.value);
  const op = state.operators.find((o) => o.id === state.operatorId);
  const lang = store.get('lang', op ? op.lang : 'hi');
  $('lang-select').value = lang;
  setLang(lang);

  document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => activateTab(t.dataset.tab)));
  $('speak').onclick = () => { if (state.busy) { state.cancelCapture?.(); return; } runFlow(); };
  $('approve').onclick = async () => { await post('/api/approve', {}); loadSupervisor(); };
  $('test-run').onclick = () => runTest(false);
  $('test-flow').onclick = () => runTest(true);
  $('test-audio').onchange = (e) => e.target.files[0] && testAudio(e.target.files[0]);
  $('samples').innerHTML = '';
  SAMPLES.forEach((s) => {
    const b = document.createElement('button');
    b.className = 'sample'; b.textContent = s;
    b.onclick = () => { $('test-text').value = s; runTest(false); };
    $('samples').appendChild(b);
  });
  window.addEventListener('online', flushPending);
  updatePending();
  flushPending();
}

boot().catch((err) => { $('status').textContent = `Could not start: ${err.message}`; });
