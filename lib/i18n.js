'use strict';
// Spoken read-back phrases and prompts in each supported language.
// Written in plain shop-floor style, in native script so browser TTS can read them.

const ACTION = {
  hi: {
    lubrication: 'ग्रीस डाला', cleaning: 'सफाई की', repair: 'रिपेयर किया', breakdown: 'खराबी आई',
    setup_changeover: 'सेटअप बदला', material_change: 'मटेरियल बदला', inspection: 'चेक किया',
    production_update: 'प्रोडक्शन अपडेट', other: 'काम किया',
  },
  ta: {
    lubrication: 'கிரீஸ் போட்டீர்கள்', cleaning: 'சுத்தம் செய்தீர்கள்', repair: 'பழுது பார்த்தீர்கள்',
    breakdown: 'பழுது ஆனது', setup_changeover: 'செட்டப் மாற்றினீர்கள்', material_change: 'மெட்டீரியல் மாற்றினீர்கள்',
    inspection: 'சரிபார்த்தீர்கள்', production_update: 'உற்பத்தி பதிவு', other: 'வேலை செய்தீர்கள்',
  },
  mr: {
    lubrication: 'ग्रीस भरले', cleaning: 'साफसफाई केली', repair: 'दुरुस्ती केली', breakdown: 'बिघाड झाला',
    setup_changeover: 'सेटअप बदलला', material_change: 'मटेरियल बदलले', inspection: 'तपासले',
    production_update: 'उत्पादन अपडेट', other: 'काम केले',
  },
  gu: {
    lubrication: 'ગ્રીસ ભર્યું', cleaning: 'સફાઈ કરી', repair: 'રિપેર કર્યું', breakdown: 'ખરાબી થઈ',
    setup_changeover: 'સેટઅપ બદલ્યું', material_change: 'મટીરિયલ બદલ્યું', inspection: 'ચેક કર્યું',
    production_update: 'પ્રોડક્શન અપડેટ', other: 'કામ કર્યું',
  },
  en: {
    lubrication: 'lubricated', cleaning: 'cleaned', repair: 'repaired', breakdown: 'breakdown',
    setup_changeover: 'setup changed', material_change: 'material changed', inspection: 'inspected',
    production_update: 'production update', other: 'work done',
  },
};

const OUTCOME = {
  hi: { normal: 'प्रोडक्शन ठीक है', improved: 'पहले से बेहतर', still_faulty: 'अभी भी खराब', stopped: 'मशीन बंद है', unknown: '' },
  ta: { normal: 'உற்பத்தி சரி', improved: 'முன்னேற்றம்', still_faulty: 'இன்னும் பிரச்சனை', stopped: 'இயந்திரம் நின்றுவிட்டது', unknown: '' },
  mr: { normal: 'उत्पादन ठीक आहे', improved: 'आधीपेक्षा चांगले', still_faulty: 'अजूनही बिघाड', stopped: 'मशीन बंद आहे', unknown: '' },
  gu: { normal: 'પ્રોડક્શન બરાબર છે', improved: 'પહેલા કરતાં સારું', still_faulty: 'હજી પણ ખરાબ', stopped: 'મશીન બંધ છે', unknown: '' },
  en: { normal: 'production normal', improved: 'better than before', still_faulty: 'still faulty', stopped: 'machine stopped', unknown: '' },
};

const PROMPTS = {
  hi: { ask_machine: 'कौन सी मशीन?', confirm: 'सही है?', again: 'फिर से बोलो', saved: 'सेव हो गया', listening: 'बोलिए…', noisy: 'आवाज़ कम है, फोन के पास बोलिए', yes: 'हाँ', no: 'नहीं', speak: 'बोलो', review: 'सुपरवाइज़र देखेगा' },
  ta: { ask_machine: 'எந்த இயந்திரம்?', confirm: 'சரியா?', again: 'மீண்டும் சொல்லுங்கள்', saved: 'சேமிக்கப்பட்டது', listening: 'சொல்லுங்கள்…', noisy: 'சத்தம் குறைவு, போனுக்கு அருகில் பேசுங்கள்', yes: 'ஆம்', no: 'இல்லை', speak: 'பேசு', review: 'சூப்பர்வைசர் பார்ப்பார்' },
  mr: { ask_machine: 'कोणती मशीन?', confirm: 'बरोबर आहे का?', again: 'पुन्हा सांगा', saved: 'सेव्ह झाले', listening: 'बोला…', noisy: 'आवाज कमी आहे, फोनजवळ बोला', yes: 'हो', no: 'नाही', speak: 'बोला', review: 'सुपरवायझर पाहील' },
  gu: { ask_machine: 'કયું મશીન?', confirm: 'સાચું છે?', again: 'ફરી બોલો', saved: 'સેવ થયું', listening: 'બોલો…', noisy: 'અવાજ ઓછો છે, ફોનની નજીક બોલો', yes: 'હા', no: 'ના', speak: 'બોલો', review: 'સુપરવાઇઝર જોશે' },
  en: { ask_machine: 'Which machine?', confirm: 'Is that correct?', again: 'Please say it again', saved: 'Saved', listening: 'Listening…', noisy: 'Too quiet or noisy, speak closer to the phone', yes: 'Yes', no: 'No', speak: 'Speak', review: 'Supervisor will review' },
};

function pick(table, lang) {
  return table[lang] || table.en;
}

function machineSpoken(id) {
  return id ? id.replace('-', ' ') : '';
}

// One short sentence in the operator's language: machine, action, outcome, then "correct?"
function readback(rec, lang) {
  const p = pick(PROMPTS, lang);
  if (!rec.machine_id) return p.ask_machine;
  const parts = [machineSpoken(rec.machine_id), pick(ACTION, lang)[rec.action_type] || pick(ACTION, lang).other];
  if (rec.quantity) parts.push(`${rec.quantity} ${rec.unit || ''}`.trim());
  const outcome = pick(OUTCOME, lang)[rec.outcome] || '';
  if (outcome) parts.push(outcome);
  parts.push(p.confirm);
  return parts.join('. ');
}

module.exports = { ACTION, OUTCOME, PROMPTS, pick, readback };
