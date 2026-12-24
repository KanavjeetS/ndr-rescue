// Local address parser. Address text never goes to the LLM, so this file does the whole job:
// it splits a customer message into line1 (house and street), landmark and pincode.
//
// The desk's rule: an address fix needs the house number, a landmark and the pincode.
// The parser works from cue words ("near", "landmark", "ke paas", "pincode") and commas.
// When it cannot find a part, the agent asks for that part on its own and stores the answer as typed.
import type { ParsedAddress } from '../types.ts';

const PIN_CUE = '(?:pin\\s*code|pincode|postal\\s*code|zip\\s*code|zip|pin|पिन\\s*कोड|पिनकोड|पिन|பின்\\s*கோடு|பின்(?=[\\s:.-]*\\d))';

const ADDRESS_WORD = '(?:address|addr|adress|pata|पता|[एऐअ]ड्रेस|முகவரி|விலாசம்|அட்ரஸ்)';
/** Talk about the address, not the address: "The address is wrong.", "पता गलत है।", "delivery boy could not find my house". */
const TALK = new RegExp(`${ADDRESS_WORD}|नमस्ते|வணக்கம்|\\b(?:hi|hello|hey|namaste|sir|madam|wrong|missing|incorrect|correct|galat|sahi|number|is|was|hai|tha|not|nahi+n?|couldn'?t|could|please|kya|mila|find|change|update)\\b|पता|गलत|सही|नहीं|है|था|தவறு|தப்பு|தப்பா|சரியான|நம்பர்|இருக்கு|இல்ல|கண்டுபிடி|மாத்த|மாற்ற|மாறி|\\b(?:shifted|moved|badal|thappa)\\b|बदल`, 'i');
/** "correct address is ...", "naya address likho - ...", "சரியான அட்ரஸ்: ...": the address starts right after this. */
const HERE_IT_IS = new RegExp(`^.*${ADDRESS_WORD}\\s*(?:(?:is|its|it's|hai|ye|yeh|this|likho|likh lo|likhiye|note kar(?:o|lo| lo)|है|ये|यह|लिखो|लिखिए|இது|இதுதான்)\\s*)*(?::|-|–|(?<=\\s(?:is|its|it's|hai|है|likho|लिखो|இது)\\s))\\s*(?=.*\\d)`, 'i');
/** "Rd. 5" and "H.No. 12" are not the end of a sentence. */
const SENTENCE_END = /(?<!(?:^|[\s.])(?:no|rd|st|opp|apt|bldg|dr|mr|mrs|sri|shri|smt|sec|flr|ph|nr|blk|h|s|p|plot|\p{L}\p{M}*))\.\s+|[।?？!]\s*/iu;

const PREFIXES =
  /^(?:it\s+is|it's|its|(?:(?:the|my|full|complete|correct|new|right|actual|updated|sahi|mera|naya|poora|pura)\s+)*(?:address|addr|adress|pata)\s*(?:is|hai)?|(?:the\s+)?(?:correct|right|new)\s+one\s*(?:is)?|(?:(?:the|my|our)\s+)?new\s+(?:place|house|home|flat)\s*(?:is)?|(?:(?:hai|है)\s+)?(?:(?:aur|and|और)\s+)?(?:(?:mera|मेरा)\s+)?(?:ghar|घर)(?:\s+(?:hai|है))?(?=\s+\d)|(?:(?:मेरा|पूरा|सही|नया)\s+)*(?:पता|[एऐअ]ड्रेस)\s*(?:है)?|(?:(?:என்|எனது|சரியான|புதிய|புது|முழு)\s+)*(?:முகவரி|விலாசம்|அட்ரஸ்))(?=[\s:\-–]|$)\s*[:\-–]?\s*/i;

/** Small words before the real content: "no, pincode is ...", "sorry, ...". "No 12" is a house number and stays. */
const INTERJECTION = /^(?:(?:no|nahi|nope|sorry|wait|yes|haan|ok|okay|ji|actually|oh|नहीं|हाँ|जी|सॉरी|माफ़ कीजिए|இல்லை|ஆம்|சாரி|மன்னிக்கவும்)(?:\s*[,.!]+\s*|\s+(?=(?:it|the|my|its|address|pin)))(?!\s*\d))+/i;

// The landmark is stored as the bare name, as in every pilot sample: "near SBI ATM" and "opposite SBI ATM" -> "SBI ATM".
const LANDMARK_PREFIX = /^(?:near\s+to|nearby|near|(?:land\s*mark|लैंड\s*मार्क|லேண்ட்\s*மார்க்|அடையாளம்)\s*(?:is|hai|है)?|next\s+to|beside|close\s+to|opposite(?:\s+to)?|opp\.?|behind|in\s+front\s+of|across\s+from)\s*[:\-–]?\s*(.+)$/i;
/** "... ke bagal wali gali mein hai mera ghar": what may follow the landmark. */
const AFTER = '(?:\\s+(?:wal[iea]|waal[iea]|gali|lane|building|mein|me|mai|hai|h|mera|meri|hamara|ghar|makaa?n|वाली|वाला|गली|में|मेरा|हमारा|घर|मकान|है|உள்ளது|இருக்கு|வீடு))*';
const LANDMARK_SUFFIX = new RegExp(
  '^(.+?)\\s+(?:ke\\s+(?:pa+s+|nazdeek|kareeb|bagal|sa+mne|pe*i?ch+h?e|aage)|के\\s+(?:पास|नज़दीक|नजदीक|करीब|बगल|सामने|पीछे|आगे)' +
    '|அருகில்|அருகே|அருகாமையில்|பக்கத்தில்|பக்கத்துல|கிட்ட|எதிரில்|எதிரே|எதிர்ல|பின்னால்|பின்புறம்|பின்னாடி|முன்னால்)' + AFTER + '$', 'i');
const LANDMARK_CUED = { test: (x: string) => LANDMARK_PREFIX.test(x) || LANDMARK_SUFFIX.test(x) };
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

  // 2. Drop the sentences around the address, then the phrase that introduces it.
  s = s.replace(HERE_IT_IS, '').replace(/^[^\d:]{0,40}(?:address|pata|पता|முகவரி|விலாசம்|அட்ரஸ்)[^\d:]{0,30}:\s*/i, '');
  const sentences = s.split(SENTENCE_END).map((x) => x.trim()).filter(Boolean);
  while (sentences.length > 1 && !/\d/.test(sentences[0]) && TALK.test(sentences[0]) && !LANDMARK_CUED.test(sentences[0])) sentences.shift();
  // The same with commas: "ghar badal liya hai maine, naya pata Room 12, Patil Chawl".
  const pieces = sentences.join(', ').split(/,\s*/);
  while (pieces.length > 1 && !/\d/.test(pieces[0]) && TALK.test(pieces[0]) && !LANDMARK_CUED.test(pieces[0]) && /\d/.test(pieces.slice(1).join())) pieces.shift();
  s = pieces.join(', ');
  for (let i = 0; i < 2; i++) s = s.replace(INTERJECTION, '').replace(PREFIXES, '');

  // 3. Split on commas; one segment may be the landmark.
  const rest: string[] = [];
  for (const seg of s.split(/[,;]|\s+-\s+/).map((x) => x.trim()).filter((x) => x && !NOTE.test(x))) {
    if (!out.landmark) {
      const pre = LANDMARK_PREFIX.exec(seg);
      const suf = LANDMARK_SUFFIX.exec(seg);
      if (pre) { out.landmark = clean(pre[1]); continue; }
      if (suf) { out.landmark = clean(suf[1]); continue; }
      if (LANDMARK_KEEP.test(seg)) { out.landmark = clean(seg); continue; }
    }
    rest.push(seg);
  }

  // 4. No commas around the landmark: "Flat 302 Shanti Apartments near SBI ATM".
  if (!out.landmark && rest.length > 0) {
    const joined = rest.join(', ');
    const inline = /^(.*?)[\s,]+(?:near|landmark|लैंड\s*मार्क|லேண்ட்\s*மார்க்|opposite|opp\.?|behind|beside|next\s+to)\s+(.+)$/i.exec(joined);
    if (inline && inline[1].trim()) {
      out.landmark = clean(inline[2]);
      rest.length = 0;
      rest.push(inline[1].trim());
    }
  }

  if (out.landmark) out.landmark = out.landmark.replace(/^the\s+/i, '');
  // "My house number is 45" -> "house number 45".
  const line1 = clean(rest.join(', ')).replace(/^(?:(?:my|the|it\s+should\s+be)\s+)?((?:house|flat|plot|door)\s+(?:no\.?|number))\s+(?:is|hai)\s+/i, '$1 ').replace(/^it\s+should\s+be\s+/i, '');
  if (line1) out.line1 = line1;
  return out;
}

function clean(s: string): string {
  return s.replace(/^[\s,.:;\-–]+|[\s,.:;।\-–]+$/g, '').trim();
}

const UNIT = "(?:flat|house|makan|makaan|plot|door|h\\.?\\s?no|floor|gali|lane|street|road|sector|block|tower|wing|फ्लैट|फ़्लैट|मकान|गली|सेक्टर|பிளாட்|வீட்டு|தெரு)";
const NUMBER = '[\\p{L}]?-?\\d[\\p{L}\\d/-]*';

/**
 * "Flat 204 hai, 402 nahi": swap one number inside the line we just read back. Returns nothing unless it is plain
 * which number is wrong: one number of the message is in the line and one is not, or both name the same unit.
 */
export function fixOneNumber(line1: string, text: string): string | undefined {
  const all = (s: string) => s.match(new RegExp(NUMBER, 'giu')) ?? [];
  const has = (n: string) => all(line1).some((x) => x.toLowerCase() === n.toLowerCase());
  const said = all(text);
  if (/(?<!\d)\d{6}(?!\d)/.test(text) || said.length < 1 || said.length > 2) return undefined;
  const fresh = said.filter((n) => !has(n));
  if (fresh.length !== 1) return undefined;
  const old = said.find(has) ?? sameUnit(line1, text);
  return old ? line1.replace(new RegExp(`(?<![\\p{L}\\d])${old.replace(/[/]/g, '\\/')}(?![\\p{L}\\d])`, 'iu'), fresh[0]) : undefined;
}

/** "Flat number is 204" and the line says "Flat 402": the 402 is the one to replace. */
function sameUnit(line1: string, text: string): string | undefined {
  const unit = new RegExp(`(${UNIT})`, 'iu').exec(text)?.[1];
  return unit && new RegExp(`${unit}\\W*(?:no\\.?|number)?\\W*(${NUMBER})`, 'iu').exec(line1)?.[1];
}

/** A reply to "what is the nearest landmark?" is the landmark, with the words around it removed. */
export function landmarkFromReply(text: string): string {
  const t = clean(clean(text).replace(INTERJECTION, '').replace(LANDMARK_INTRO, '').replace(/\s+(?:hai|है)$/i, ''));
  const pre = LANDMARK_PREFIX.exec(t);
  const suf = LANDMARK_SUFFIX.exec(t);
  return clean(pre ? pre[1] : suf ? suf[1] : t).replace(/^the\s+/i, '');
}
