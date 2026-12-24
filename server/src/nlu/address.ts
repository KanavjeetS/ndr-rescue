// Local address parser. Address text never goes to the LLM, so this file does the whole job:
// it splits a customer message into line1 (house and street), landmark and pincode.
//
// The desk's rule: an address fix needs the house number, a landmark and the pincode.
// The parser works from cue words ("near", "landmark", "ke paas", "pincode") and commas.
// When it cannot find a part, the agent asks for that part on its own and stores the answer as typed.
import type { ParsedAddress } from '../types.ts';

const PIN_CUE = '(?:pin\\s*code|pincode|postal\\s*code|zip\\s*code|zip|pin|पिन\\s*कोड|पिनकोड|पिन|பின்\\s*கோடு|பின்கோடு)';

/** Sentences that only introduce the address: "The address is wrong.", "पता गलत है।" */
const LEAD_IN_WORDS = /(address|wrong|missing|incorrect|correct|galat|sahi|number|पता|गलत|सही|முகவரி|தவறு|சரியான)/i;

const PREFIXES =
  /^(?:it\s+is|it's|its|(?:(?:the|my|full|complete|correct|new|right|actual|updated|sahi|mera|naya|poora|pura)\s+)*(?:address|addr|pata)\s*(?:is|hai)?|(?:the\s+)?(?:correct|right|new)\s+one\s*(?:is)?|(?:(?:मेरा|पूरा|सही|नया)\s+)*पता\s*(?:है)?|(?:(?:என்|எனது|சரியான|புதிய|புது|முழு)\s+)*(?:முகவரி|விலாசம்))(?=[\s:\-–]|$)\s*[:\-–]?\s*/i;

/** Small words before the real content: "no, pincode is ...", "sorry, ...". "No 12" is a house number and stays. */
const INTERJECTION = /^(?:(?:no|nahi|nope|sorry|yes|haan|ok|okay|ji|actually|oh|नहीं|हाँ|जी|सॉरी|माफ़ कीजिए|இல்லை|ஆம்|சாரி|மன்னிக்கவும்)(?:\s*[,.!]+\s*|\s+(?=(?:it|the|my|its|address|pin)))(?!\s*\d))+/i;

// The landmark is stored as the bare name, as in every pilot sample: "near SBI ATM" and "opposite SBI ATM" -> "SBI ATM".
const LANDMARK_PREFIX = /^(?:near\s+to|nearby|near|landmark\s*(?:is|hai)?|land\s*mark|next\s+to|beside|close\s+to|opposite(?:\s+to)?|opp\.?|behind|in\s+front\s+of|across\s+from)\s*[:\-–]?\s*(.+)$/i;
const LANDMARK_SUFFIX =
  /^(.+?)\s+(?:ke\s+pa+s+|ke\s+nazdeek|ke\s+kareeb|ke\s+bagal(?:\s+mein)?|के\s+पास|के\s+नज़दीक|के\s+नजदीक|के\s+करीब|के\s+बगल(?:\s+में)?|அருகில்|அருகே|அருகாமையில்|பக்கத்தில்|பக்கத்துல|கிட்ட)(?:\s+(?:mein|hai|में|है|உள்ளது|இருக்கு))*$|^(.+?)\s+(?:ke\s+sa+mne|ke\s+pe*i?ch+h?e|ke\s+aage|के\s+सामने|के\s+पीछे|के\s+आगे|எதிரில்|எதிரே|எதிர்ல|பின்னால்|பின்புறம்|பின்னாடி|முன்னால்)(?:\s+(?:hai|है|உள்ளது|இருக்கு))?$/i;
// "Above the bakery" says which door it is, so there the word stays.
const LANDMARK_KEEP = /^(?:above|below)\s+.+$|^.+\s+(?:ke\s+upar|ke\s+ne+che|ke\s+niche|के\s+ऊपर|के\s+नीचे|மேலே|கீழே)(?:\s+(?:hai|है|உள்ளது|இருக்கு))?$/i;
/** Notes for the courier inside an address: "call me on arrival". Not part of it. */
const NOTE = /^(?:(?:please|pls|kindly|and)\s+)?(?:call|contact|ring|phone|deliver|come|send|leave|thanks?|thank you)\b/i;
/** "It's behind X", "the nearest landmark is X": the sentence around a landmark. */
const LANDMARK_INTRO = /^(?:(?:it'?s|it\s+is|its|there\s+is|there's|we\s+are|i\s+am|just|right|(?:the\s+)?(?:nearest\s+)?landmark(?:\s+is|\s+hai)?|लैंडमार्क(?:\s+है)?)\s*[:,\-–]?\s+)+(?:(?:a|an|the)\s+(?=near|opp|behind))?/i;

function isSixDigitPin(s: string): boolean {
  return /^[1-9]\d{5}$/.test(s);
}

/** "411 045" is one pincode. Joined only where a pincode is expected: after the word, or at the end. */
function joinSplitPin(s: string): string {
  return s
    .replace(new RegExp(`(${PIN_CUE}\\W*(?:is|hai|no\\.?)?\\W*)([1-9]\\d{2})[\\s-](\\d{3})(?!\\d)`, 'i'), '$1$2$3')
    .replace(/(^|[^\d\s-][\s,-]+)([1-9]\d{2})\s(\d{3})(?=\s*(?:hai|है)?[\s.!।]*$)/i, '$1$2$3');
}

/** Pulls the first pincode-like number out of a short reply such as "Sorry, 411021 hai". */
export function extractPincodeCandidate(text: string): string | undefined {
  const m = /(?<!\d)(\d{3,8})(?!\d)/.exec(joinSplitPin(text.replace(/\s+/g, ' ')));
  return m ? m[1] : undefined;
}

export function parseAddress(text: string): ParsedAddress {
  let s = joinSplitPin(text.trim().replace(/\s+/g, ' '));
  const out: ParsedAddress = {};

  // 1. Pincode: after a cue word, else a 5-7 digit number at the very end, else any 6-digit number.
  let pin: string | undefined;
  const cued = new RegExp(`[,\\s]*${PIN_CUE}\\s*(?:is|hai|no\\.?|number)?\\s*[:\\-–=]?\\s*(\\d{3,8})`, 'i').exec(s);
  if (cued) {
    pin = cued[1];
    s = (s.slice(0, cued.index) + s.slice(cued.index + cued[0].length)).trim();
  } else {
    const trailing = /[,\s]+(\d{5,7})\s*(?:hai|है)?[.।]?\s*$/.exec(s);
    const anywhere = /(?<![\d-])([1-9]\d{5})(?!\d)/.exec(s);
    const hit = trailing ?? anywhere;
    if (hit) {
      pin = hit[1];
      s = (s.slice(0, hit.index) + ' ' + s.slice(hit.index + hit[0].length)).trim();
    }
  }
  if (pin) {
    if (isSixDigitPin(pin)) out.pincode = pin;
    else out.pincodeCandidate = pin; // looks like a pincode but is malformed; the agent rejects it
  }
  s = s.replace(/[,\s.।]+$/, '');

  // 2. Drop a lead-in sentence, then lead-in phrases.
  const sentence = /^([^.।\d]{3,60})[.।]\s+(.+)$/.exec(s);
  if (sentence && LEAD_IN_WORDS.test(sentence[1])) s = sentence[2];
  s = s.replace(/^[^\d:]{0,40}(?:address|pata|पता|முகவரி|விலாசம்)[^\d:]{0,30}:\s*/i, ''); // "please correct my address: ..."
  for (let i = 0; i < 2; i++) s = s.replace(INTERJECTION, '').replace(PREFIXES, '');

  // 3. Split on commas; one segment may be the landmark.
  const rest: string[] = [];
  for (const seg of s.split(/[,;]|\s+-\s+/).map((x) => x.trim()).filter((x) => x && !NOTE.test(x))) {
    if (!out.landmark) {
      const pre = LANDMARK_PREFIX.exec(seg);
      const suf = LANDMARK_SUFFIX.exec(seg);
      if (pre) { out.landmark = clean(pre[1]); continue; }
      if (suf) { out.landmark = clean(suf[1] ?? suf[2]); continue; }
      if (LANDMARK_KEEP.test(seg)) { out.landmark = clean(seg); continue; }
    }
    rest.push(seg);
  }

  // 4. No commas around the landmark: "Flat 302 Shanti Apartments near SBI ATM".
  if (!out.landmark && rest.length > 0) {
    const joined = rest.join(', ');
    const inline = /^(.*?)[\s,]+(?:near|landmark|opposite|opp\.?|behind|beside|next\s+to)\s+(.+)$/i.exec(joined);
    if (inline && inline[1].trim()) {
      out.landmark = clean(inline[2]);
      rest.length = 0;
      rest.push(inline[1].trim());
    }
  }

  // "My house number is 45" -> "house number 45".
  const line1 = clean(rest.join(', ')).replace(/^(?:(?:my|the|it\s+should\s+be)\s+)?((?:house|flat|plot|door)\s+(?:no\.?|number))\s+(?:is|hai)\s+/i, '$1 ').replace(/^it\s+should\s+be\s+/i, '');
  if (line1) out.line1 = line1;
  return out;
}

function clean(s: string): string {
  return s.replace(/^[\s,.:;\-–]+|[\s,.:;।\-–]+$/g, '').trim();
}

/** A reply to "what is the nearest landmark?" is the landmark, with the words around it removed. */
export function landmarkFromReply(text: string): string {
  const t = clean(clean(text).replace(INTERJECTION, '').replace(LANDMARK_INTRO, '').replace(/\s+(?:hai|है)$/i, ''));
  const pre = LANDMARK_PREFIX.exec(t);
  const suf = LANDMARK_SUFFIX.exec(t);
  return clean(pre ? pre[1] : suf ? suf[1] ?? suf[2] : t).replace(/^the\s+/i, '');
}
