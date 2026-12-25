// Everything about days and slots. All calendar maths is in India time (IST, UTC+5:30),
// because the TMS rule is "today to 3 days ahead in IST, never Sunday", and our server runs in UTC.
// The LLM never does date arithmetic: it may name a day ("tomorrow"), and this file turns it into a date.
import type { DayRef, Slot } from '../types.ts';

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
export const MAX_DAYS_AHEAD = 3;

/** Today's date in India, as YYYY-MM-DD. */
export function istToday(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istHour(now: Date): number {
  return new Date(now.getTime() + IST_OFFSET_MS).getUTCHours();
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(iso: string): number {
  return new Date(iso + 'T00:00:00Z').getUTCDay();
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400000);
}

// ---- reading a day out of customer text -------------------------------------

type Pattern = { re: RegExp; ref: DayRef };

// Order matters: longer phrases first, so "day after tomorrow" is not read as "tomorrow".
// Common misspellings are listed because a missed day costs the customer another message.
const TOMORROW = String.raw`\bt[ou]?m+[aou]?r+[aou]w?\b|\b2mor+ow?\b|\btmrw\b|\btmr\b|\btmw\b|\btom\b(?=\s+(?:morning|afternoon|evening|eve|by|at|after|before|\d))`;
/** "Thu evening", "sat 5 pm", or the short name alone. Not "Sun City" and not "I sat at home". */
const SHORT = (name: string) => String.raw`\b${name}\b(?=\s+(?:morn|aft|eve|noon|ni(?:gh)?t|ko|subah|sha*m|dopahar|(?:(?:at|by|b4|before|after)\s+)?\d)|\W*$)`;
/** "मंगल को", "बुध शाम": the short Hindi name. Not "मंगल पांडे नगर". */
const SHORT_HI = (name: string) => `(?<![\\u0900-\\u097F])${name}(?=\\s+(?:को|की|सुबह|दोपहर|शाम|रात)(?![\\u0900-\\u097F])|[\\s.,!?।]*$)`;
const DAY_PATTERNS: Pattern[] = [
  { re: new RegExp(`\\bday af(?:te?r|t)( (${TOMORROW}))?\\b(?!\\s*noon)|\\baf(?:te?r|t) (?:${TOMORROW})|overmorrow|\\bparso[n]?\\b|परसों?|நாளை மறுநாள்|நாளைக்கு மறுநாள்|நாளன்னைக்கு|\\bnaala?i\\s*(ku)?\\s*marunaal\\b|\\bnaalannaiku\\b|\\b(in|after) (2|two) days?\\b|\\b(2|do) din (baad|bad|ke baad)\\b|\\b(2|two) days (later|after)\\b|நாளான்னைக்கு|நாளன்னிக்கு|நாளை ?கழி(த்து|ச்சு)|(2|दो) दिन (के )?बाद|(2|இரண்டு|ரெண்டு) நாள்`, 'gi'), ref: { kind: 'offset', days: 2 } },
  { re: /\b(?:last|latest|farthest) (?:possible |available )?(?:day|date|slot)\b|\b(?:do|2)[ -](?:teen|3) din\b|(?:दो|2)[ -](?:तीन|3) दिन|(?:ரெண்டு|2)[ -](?:மூணு|3) நாள்|\b(?:2|two)[ -](?:3|three) days?\b|\b(in|after) (3|three) days?\b|\b(3|teen) din (baad|bad|ke baad)\b|(3|तीन) दिन (के )?बाद|\bnarso\b|\btarso\b|नरसों|तरसों|(3|மூன்று|மூணு) நாள்/gi, ref: { kind: 'offset', days: 3 } },
  { re: new RegExp(`${TOMORROW}|\\bk[ae]?l\\b|\\bna+la+i(k+u)?\\b|(?<![\\u0900-\\u097F])कल(?![\\u0900-\\u0963\\u0966-\\u097F])|நாளைக்கு|நாளை`, 'gi'), ref: { kind: 'offset', days: 1 } },
  { re: /\btoday\b|\btonight\b|\baa?j\b|\bthis (?=morning|afternoon|evening)|\binn?aikk?[ue]\b|\bindru\b|(?<![\u0900-\u097F])आज(?![\u0900-\u0963\u0966-\u097F])|இன்று|இன்றே|இன்றைக்கு|இன்ன[ைி]க்க[ுே]/gi, ref: { kind: 'offset', days: 0 } },
  { re: new RegExp(`\\bsunday\\b|\\bra[vw]i[vw]aa?r\\b|\\bit[vw]aa?r\\b|रविवार|इतवार|संडे|सन्डे|ஞாயி(?:ற்றுக்கிழமை|று)|\\bg?nyaa?yi\\w*\\b|${SHORT('sun')}`, 'gi'), ref: { kind: 'weekday', weekday: 0 } },
  { re: new RegExp(`\\bmonday\\b|\\bsom[vw]aa?r\\b|सोमवार|मंडे|मन्डे|${SHORT_HI('सोम')}|திங்க(?:ட்கிழமை|ள்(?:கிழமை)?)|\\bthinga\\w*\\s*ki[zl]h?amai\\b|${SHORT('mon')}`, 'gi'), ref: { kind: 'weekday', weekday: 1 } },
  { re: new RegExp(`\\btues?day\\b|\\bmangal[vw]aa?r\\b|${SHORT('mangal')}|मंगलवार|${SHORT_HI('(?:मंगल|ट्यूज?़?डे|ट्यूसडे|मंगलबार)')}|செவ்வாய்(?:க்கிழமை)?|\\b[sc]h?evvaa?i\\w*\\b|${SHORT('tues?')}`, 'gi'), ref: { kind: 'weekday', weekday: 2 } },
  { re: new RegExp(`\\bwed(?:nes|ns|enes)day\\b|\\bbudh[vw]aa?r\\b|${SHORT('budh')}|बुधवार|${SHORT_HI('(?:बुध|वेडनसडे|वेडनेसडे)')}|புதன்(?:கிழமை)?|\\b[pb]udh?a\\w*\\s*ki[zl]h?amai\\b|\\b[pb]udhan\\b|${SHORT('weds?')}`, 'gi'), ref: { kind: 'weekday', weekday: 3 } },
  { re: new RegExp(`\\bthurs?day\\b|\\bguru[vw]aa?r\\b|\\b(?:veer|brihaspati)[vw]aa?r\\b|गुर[ुू]वार|वीरवार|बृहस्पतिवार|${SHORT_HI('(?:गुरु|थर्सडे)')}|வியாழ(?:க்கிழமை|ன்)|\\bviya+[zl]h?a(?:n|\\w*ki[zl]h?amai)\\b|${SHORT('thu(?:rs?)?')}`, 'gi'), ref: { kind: 'weekday', weekday: 4 } },
  { re: new RegExp(`\\bfriday\\b|\\bshukra?[vw]aa?r\\b|शुक्रवार|फ्राइडे|${SHORT_HI('शुक्र')}|வெள்ளி(?:க்கிழமை)?|\\bvelli\\w*\\s*ki[zl]h?amai\\b|${SHORT('fri')}`, 'gi'), ref: { kind: 'weekday', weekday: 5 } },
  { re: new RegExp(`\\bsat(?:ur|er)day\\b|\\bshani[vw]aa?r\\b|शनिवार|सैट(?:र|र्)डे|${SHORT_HI('शनि')}|சனிக்கிழமை|சனி|\\bsani\\w*\\s*ki[zl]h?amai\\b|${SHORT('sat')}`, 'gi'), ref: { kind: 'weekday', weekday: 6 } },
];

// The customer rules a day out: "not tomorrow", "kal nahi", "kal main ghar pe nahi hoon", "I am busy today".
const DAY_WORD = DAY_PATTERNS.map((p) => p.re.source).join('|');
const AWAY = 'busy|away|out(?: of (?:town|station))?|travell?ing|outstation|unavailable|bahar|व्यस्त|बाहर';
const NEGATED_DAY = new RegExp(
  `(?:can'?t|cannot|won'?t|will not|not|don'?t|do not)\\s+(?:(?:come|send|deliver|want|need|able|take|receive|accept|to|available|free|possible|at|home|in|town|it|be|do|on)\\s+){0,4}(?:${DAY_WORD})` +
    `|\\b(?:${AWAY})\\s+(?:(?:on|for|all|the whole)\\s+)?(?:${DAY_WORD})` +
    `|(?:${DAY_WORD})\\s+(?:(?:i'?m|i|am|will|be|main|mein|mai|hum|मैं)\\s+){0,3}(?:${AWAY})(?![\\p{L}\\p{M}])` +
    `|(?:${DAY_WORD})\\s+(?:(?:main|mein|mai|ko|toh|to|ghar|pe|par|available|free|possible|hum|मैं|को|घर|पर|तो|நான்|வீட்டில்)\\s+){0,4}(?:nahi+n?|nhi|mat|नहीं|मत|வேண்டாம்|முடியாது|இல்லை|இல்ல)(?![\\p{L}\\p{M}])`,
  'giu',
);

/** "Kal to main ghar pe hi tha": "kal" is yesterday here, because the sentence is in the past. */
const PAST_DAY = /(?:\b(?:kal|parso)\b|(?<![\u0900-\u097F])(?:कल|परसों)(?![\u0900-\u097F]))(?=[^.,!?।]{0,45}(?:\b(?:th[aie]|kiya tha|nahi+n? aa?y[ae]|nhi aa?y[ae]|aa ga?ya)\b|(?<![\u0900-\u097F])(?:था|थी|थे|आया|आए|आ गया)(?![\u0900-\u097F])))/giu;
/** "Since morning", "subah se wait kar raha hu": how long it has been, not when to come. "Subah se dopahar tak" is a time. */
const SINCE = /\bsince (?:the )?(?:last |yesterday )?(?:morning|afternoon|evening|night|\w+day)\b|\b(?:subah|dopahar|shaam|sham|kal|raat) se\b(?!.{0,18}\btak\b)|(?:सुबह|दोपहर|शाम|कल|रात) से(?!.{0,18}तक)|(?:காலை|மதிய|நேத்து|நேற்று)\S*(?:லேருந்து|லயிருந்து|யிலிருந்து|லிருந்து)/giu;

/** Removes the days the customer rules out, so that only a day they do want is left. */
export function dropNegatedDays(text: string): string {
  return text.replace(NEGATED_DAY, ' ');
}

// "26 Dec", "Dec 26", "26 दिसंबर", "26/12", "the 26th", "26 tarikh".
const MONTHS = [
  'jan(?:uary)?|जनवरी|ஜனவரி', 'feb(?:ruary)?|फ़रवरी|फरवरी|பிப்ரவரி', 'mar(?:ch)?|मार्च|மார்ச்', 'apr(?:il)?|अप्रैल|ஏப்ரல்', 'may|मई|மே', 'june?|जून|ஜூன்',
  'july?|जुलाई|ஜூலை', 'aug(?:ust)?|अगस्त|ஆகஸ்ட்', 'sept?(?:ember)?|सितंबर|சப்டம்பர்|செப்டம்பர்', 'oct(?:ober)?|अक्टूबर|அக்டோபர்', 'nov(?:ember)?|नवंबर|நவம்பர்', 'dec(?:ember)?|दिसंबर|दिसम्बर|டிசம்பர்',
];
const ANY_MONTH = MONTHS.join('|');
const DAY_MONTH = new RegExp(`(?<!\\d)(?<d>\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?<m>${ANY_MONTH})(?![\\p{L}\\p{M}])|(?<![\\p{L}\\p{M}])(?<m2>${ANY_MONTH})\\.?\\s*(?<d2>\\d{1,2})(?:st|nd|rd|th)?(?!\\d)`, 'iu');
const TIME_UNIT = "a\\.?m\\b|p\\.?m\\b|baje|bje|manikk?u\\b|बजे|மணி|o'?clock";
const SLASHED = new RegExp(`(?<![\\d/:-])(\\d{1,2})[/-](\\d{1,2})(?![\\d/:-]|\\s*(?:${TIME_UNIT}))`, 'i');
const DAY_ONLY = /(?<!\d)(\d{1,2})\s*(?:(?:st|nd|rd|th)\b(?!\s*(?:floor|flr|cross|main|street|block|phase|avenue|lane|road|stage|sector|time|attempt|order))|(?:tarikh|taarikh|tareekh)\b|तारीख|(?:ஆம்|ம்)?\s*தேதி|(?:ko|को)(?=\s|$)(?!\s*(?:number|no|call|phone)))/i;

/** A date written with digits. Without a month it means the next time that day of the month comes round. */
function writtenDate(text: string, now: Date): { index: number; iso: string } | undefined {
  const today = istToday(now);
  const [year, month] = today.split('-').map(Number);
  const iso = (y: number, m: number, d: number) => `${m > 12 ? y + 1 : y}-${String(m > 12 ? m - 12 : m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const named = DAY_MONTH.exec(text);
  const slashed = SLASHED.exec(text);
  const bare = DAY_ONLY.exec(text);
  let hit: { index: number; day: number; month: number } | undefined;
  if (named) {
    const word = (named.groups!.m ?? named.groups!.m2).toLowerCase();
    hit = { index: named.index, day: Number(named.groups!.d ?? named.groups!.d2), month: MONTHS.findIndex((re) => new RegExp(`^(?:${re})$`, 'i').test(word)) + 1 };
  } else if (slashed) hit = { index: slashed.index, day: Number(slashed[1]), month: Number(slashed[2]) };
  else if (bare) {
    const day = Number(bare[1]);
    return day >= 1 && day <= 31 ? { index: bare.index, iso: iso(year, iso(year, month, day) < today ? month + 1 : month, day) } : undefined;
  }
  if (!hit || hit.day < 1 || hit.day > 31 || hit.month < 1 || hit.month > 12) return undefined;
  const date = iso(year, hit.month, hit.day);
  return { index: hit.index, iso: date < today ? iso(year + 1, hit.month, hit.day) : date }; // "2 Jan" said in late December
}

/**
 * Finds the day the customer means. When several days are named ("kal nahi, parso"),
 * the last one wins, which is how people correct themselves.
 */
export function extractDay(text: string, now: Date): DayRef | undefined {
  let work = dropNegatedDays(text.replace(SINCE, ' ').replace(PAST_DAY, ' '));
  let best: { index: number; ref: DayRef } | undefined;
  for (const p of DAY_PATTERNS) {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(work)) !== null) {
      if (!best || m.index > best.index) best = { index: m.index, ref: p.ref };
      // Blank the match out so a shorter pattern cannot match inside it.
      work = work.slice(0, m.index) + ' '.repeat(m[0].length) + work.slice(m.index + m[0].length);
    }
  }
  const ahead = daysAhead(work);
  if (ahead && (!best || ahead.index > best.index)) best = { index: ahead.index, ref: { kind: 'offset', days: ahead.days } };
  // "Next Monday", said on a Monday, is a week away.
  if (best?.ref.kind === 'weekday' && /(?:\bnext|\bagl[ei]|अगले|अगली|\badutha|அடுத்த)\s*$/iu.test(text.slice(0, best.index))) best = { index: best.index, ref: { ...best.ref, next: true } };
  const written = writtenDate(work, now);
  if (written && (!best || written.index > best.index)) best = { index: written.index, ref: { kind: 'date', iso: written.iso } };
  return best?.ref;
}

/** "After 5 days", "10 din baad", "next week": further than we can book, but worth hearing: the agent then offers the last day it has. */
function daysAhead(text: string): { index: number; days: number } | undefined {
  const m = /\b(?:in|after) (\d{1,2}) days?\b|\b(\d{1,2}) (?:days? later|din (?:ke )?(?:baad|bad))\b|(\d{1,2}) दिन (?:के )?बाद|(\d{1,2}) (?:நாள்|நாட்கள்|na+l) ?(?:கழி|பிறகு|அப்புறம்|kali)/iu.exec(text);
  if (m) return { index: m.index, days: Number(m.slice(1).find(Boolean)) };
  const week = /\b(?:next|coming) (?:week|month)\b|\bafter (?:a|one|1) week\b|\bagle (?:hafte|hafta|week|mahine)\b|\b(?:ek|1) hafte (?:ke )?ba+d\b|अगले (?:हफ़?्ते|सप्ताह|महीने)|(?:एक|1) हफ़?्ते (?:के )?बाद|அடுத்த (?:வாரம்|மாசம்|மாதம்)|ஒரு வாரம்|\badutha va+ram\b|\bafter (?:new year|christmas|pongal|diwali)\b/iu.exec(text);
  return week ? { index: week.index, days: 7 } : undefined;
}

/** "ASAP", "abhi bhej do", "जितनी जल्दी हो सके": the first slot that is still open. */
export function saysEarliest(text: string): boolean {
  if (/^[\s.,!]*(?:(?:right )?now|ab(?:hi)?(?: hi)?|अभी(?: ही)?|ippo(?:ve)?|ippa(?:ve)?|இப்போ(?:வே|தே)?|இப்பவே)[\s.,!]*$/iu.test(text)) return true;
  return /\ba\.?s\.?a\.?p\b|\bas (?:soon|early|quick(?:ly)?) as\b|\bearliest\b|\b(?:send|come|bring|deliver|want|need)\b[^.,?!]{0,20}\b(?:now|right away|immediately|urgent(?:ly)?)\b|^\W*(?:immediately|right (?:now|away)|urgent(?:ly)?)\b|\bjitn[ai] jaldi\b|\babhi(?: ke)?(?: abhi)? (?:bhej|bhijwa|le ?aa?o|le aa|aa jao|de jao|deliver)\w*|\bjald(?:i)? se jald(?:i)?\b|\bjaldi (?:se )?(?:bhej|bhijwa|le aa|aa jao|aao|la do|de do|deliver)\w*|जल्दी (?:से )?(?:भेज|ले आ|आ जा|आओ|ला दो)|சீக்கிரம் (?:கொண்டு )?(?:வாங்க|அனுப்பு|கொடு|குடு)\S*|\bs[ei]+kk?iram (?:kondu )?(?:vaa?nga|anuppu\w*)|\b(?:turant|fauran)\b|जितनी जल्दी|जल्दी से जल्दी|अभी (?:भेज|ले आ|आ जा|दे जा)|तुरंत|फ़?ौरन|(?:இப்பவே|இப்போதே|உடனே|உடனடியா)|\b(?:ippove|udane)\b|எவ்வளவு சீக்கிரம்/iu.test(text);
}

const SLOT_PATTERNS: { re: RegExp; slot: Slot }[] = [
  { re: /\bmo?r+n?i?n+i?g+s?\b|\bsub(ah?|h|eh|he|ha|hah)\b|\bsbh\b|\bsa[vw]ere\b|first half|\bfore ?noon\b|before (noon|lunch)|प्रातः?|भोर|\bka+lai(?:la|yila)?\b|सुबह|सवेरे|காலை|காலைல/gi, slot: 'morning' },
  { re: /\baf+te?r+\s?-?no+n+s?\b|(?<!before )\bnoon\b|\bdop[ae]?h[ae]?r\b|second half|(after|around|at|post) lunch|lunch ?time|लंच (?:के बाद|टाइम)|\blunch ke baad\b|\bma(?:th|dh?)iya+(?:m|na)\w*\b|दोपहर|दुपहर|மதியம்|மத்தியான|மதியான|பிற்பகல்/gi, slot: 'afternoon' },
  { re: /\bev+e?n+i?n*gs?\b|\beve\b|\bsha+m\b|\bshya+m\b(?= (?:ko|tak|me|mein)\b)|(?<=\b(?:kal|aaj|parso) )shya+m\b|\bni(?:ght|te)\b|\btonight\b|\braat\b|after (office|work)|ऑफिस के बाद|\bmaalai(?:la)?\b|\bsa+yang?a+la\w*\b|\bsa+yan(?:th|dh?)i?ra\w*\b|शाम|सायं|सांझ|साँझ|(?<!प्)रात|மாலை|சாயங்கால|சாய(?:ந்தி|ந்த|ங்கா)ர|சாய்ந்த[ிர]|இரவு|ராத்திரி|நைட்/gi, slot: 'evening' },
];

// "Not morning", "subah nahi": the slot named is the one to avoid.
const SLOT_WORD = SLOT_PATTERNS.map((p) => p.re.source).join('|');
const NEGATED_SLOT = new RegExp(
  `\\b(?:not|don'?t|no|never|avoid|except|can'?t)\\s+(?:(?:in|at|the|come|home|available|free|possible|around|during|on)\\s+){0,3}(?:${SLOT_WORD})` +
    `|(?:${SLOT_WORD})\\s+(?:(?:ko|mein|time|main|ghar|pe|par|को|में|मैं|घर|पर)\\s+){0,3}(?:nahi+n?|nhi|mat|नहीं|मत|வேண்டாம்|முடியாது|இல்லை|இல்ல)(?![\\p{L}\\p{M}])`,
  'giu',
);

/** The message without the slots the customer rules out: "not in the evening, come at 10". */
export function dropNegatedSlots(text: string): string {
  return text.replace(NEGATED_SLOT, ' ');
}

// "paanch baje", "पाँच बजे", "அஞ்சு மணிக்கு", "five o'clock": hours written as words.
const HOUR_WORDS = [
  'ek|एक|ஒரு|one', 'do|दो|ரெண்டு|இரண்டு|two', 'teen|तीन|மூணு|மூன்று|three', 'cha+r|चार|நாலு|நான்கு|four', 'pa+n?ch|पाँच|पांच|அஞ்சு|ஐந்து|five', 'chh?[ae]h?|छह|छः|छे|ஆறு|six',
  'sa+t|सात|ஏழு|seven', 'a+th|आठ|எட்டு|eight', 'nau|नौ|ஒன்பது|nine', 'das|दस|பத்து|ten', 'gya+rah?|ग्यारह|பதினொரு|பதினோரு|eleven', 'ba+rah?|बारह|பன்னிரண்டு|பன்னெண்டு|twelve',
];
function hoursInDigits(text: string): string {
  return HOUR_WORDS.reduce((s, words, i) => s.replace(new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?=\\s*(?:${TIME_UNIT}))`, 'giu'), String(i + 1)), text);
}

/** "I reach home after 9", "9 baje ke baad ghar aata hoon": nobody comes home at 9 in the morning. */
const COMES_HOME = [
  /\b(?:reach|get|come|back|return)\w*(?: \w+){0,3}? (?:after|by|at|around|only after) (\d{1,2})(?!\d|:|\s*(?:a\.?m|p\.?m|days?))/gi,
  /\bafter (\d{1,2})(?= (?:only )?(?:i|we)(?: \w+){0,2} (?:reach|get home|come|be back|return))/gi,
  /(\d{1,2})(?:\s*(?:baje|bje|बजे))?\s*(?:ke ba+d|के बाद)(?= (?:\S+ ){0,3}(?:aa?t[aei]\b|aa?u+ng[ai]\b|pahu[nc]+h|lau?t|आत[ाे]|आती|आऊ|पहु[ँं]च|लौट))/gi,
];
const homeInTheEvening = (text: string): string => COMES_HOME.reduce((s, re) => s.replace(re, (m, h: string) => (Number(h) >= 1 && Number(h) <= 11 ? `${h} pm` : m)), text);

/** The hour a customer names, 0 to 23. For "3 to 5 pm" it is the start. */
function clockHour(rawText: string): number | undefined {
  const text = homeInTheEvening(hoursInDigits(rawText));
  const as24 = (hour: number, unit: string): number => {
    if (/^p/i.test(unit)) return hour < 12 ? hour + 12 : hour;
    if (/^a/i.test(unit)) return hour === 12 ? 0 : hour;
    return hour >= 1 && hour <= 7 ? hour + 12 : hour; // "5 baje" means evening
  };
  const range = new RegExp(`(between|from|around)?\\s*(?<![\\d/])(\\d{1,2})(?::\\d{2})?\\s*(${TIME_UNIT})?\\s*(?:-|–|to|and|se|से|முதல்)\\s*(\\d{1,2})(?::\\d{2})?\\s*(${TIME_UNIT})?(?![\\d/])`, 'i').exec(text);
  if (range && (range[1] || range[3] || range[5])) {
    const end = range[5] ?? '';
    const start = as24(Number(range[2]), range[3] ?? end);
    // "11 to 1 pm" starts at 11 in the morning, not at 11 at night.
    return !range[3] && start > as24(Number(range[4]), end) ? as24(Number(range[2]), 'am') : start;
  }
  const withUnit = new RegExp(`(?<!\\d)(\\d{1,2})(?:[:.]\\d{2})?\\s*(${TIME_UNIT})`, 'i').exec(text);
  if (withUnit) return as24(Number(withUnit[1]), withUnit[2]);
  const digital = /(?<!\d)([01]?\d|2[0-3]):[0-5]\d(?!\d)/.exec(text);
  if (digital) return as24(Number(digital[1]), '');
  const loose = /\b(?:after|around|before|by|post)\s+(1[0-2]|[1-9])(?![\d:/-]|\.\d|\s*(?:st|nd|rd|th|days?|weeks?|months?|h(?:ou)?rs?|min\w*|times?|calls?|attempts?|tries|people|rs|rupees|percent|%|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))|(?<!\d)(\d{1,2})\s*(?:ke baad|ke aas ?paas|के बाद|மணிக்கு)/i.exec(text);
  return loose ? as24(Number(loose[1] ?? loose[2]), '') : undefined;
}

/** "Before 12", "by 4", "12 baje tak": the hour named is the end of the time that suits them, not its start. */
const UNTIL = new RegExp(`\\b(?:before|by|till|until)\\s+\\d|\\d\\s*(?:${TIME_UNIT})?\\s*(?:tak\\b|se pe?hle|तक|से पहले|க்குள்|க்கு முன்)`, 'i');

/** Finds the delivery slot. A clock time ("6 pm", "10 baje", "17:00") is mapped to its slot. */
export function extractSlot(rawText: string): Slot | undefined {
  // "Good morning" is a greeting, not a delivery slot.
  const text = dropNegatedSlots(rawText.replace(/\bb4\b/gi, 'before').replace(SINCE, ' ').replace(/good\s+(morning|afternoon|evening|night)/gi, ' '));
  let best: { index: number; slot: Slot } | undefined;
  for (const p of SLOT_PATTERNS) {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(text)) !== null) {
      if (!best || m.index > best.index) best = { index: m.index, slot: p.slot };
    }
  }
  if (best) return best.slot;
  const named = clockHour(text);
  if (named === undefined) return undefined;
  const hour = UNTIL.test(hoursInDigits(text)) ? named - 1 : named;
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 16) return 'afternoon';
  return hour >= 16 && hour <= 22 ? 'evening' : undefined;
}

/** "After 9 pm", "रात 9 बजे के बाद": later than our last slot ends. The reply has to say so. */
export function namesALateHour(text: string): boolean {
  const s = hoursInDigits(text);
  const hour = clockHour(s) ?? 0;
  const atNight = /(?:\b(?:night|raat|nite)\b|रात|இரவு|ராத்திரி|நைட்)\D{0,8}(?:8|9|1[01])(?!\d)|(?<!\d)(?:8|9|1[01])(?!\d)[^\d.,]{0,14}(?:\b(?:night|raat|nite)\b|रात|இரவு|ராத்திரி|நைட்)/iu.test(s);
  return !UNTIL.test(s) && (hour >= 20 || atNight);
}

/** The message without its day and slot words, to see what else it says. */
export function withoutDayAndSlot(text: string): string {
  let s = hoursInDigits(text);
  for (const p of [...DAY_PATTERNS, ...SLOT_PATTERNS]) s = s.replace(p.re, ' ');
  return s
    .replace(DAY_MONTH, ' ').replace(SLASHED, ' ').replace(DAY_ONLY, ' ')
    .replace(new RegExp(`\\b(after|before|around|by|at)?\\s*\\d{1,2}([:.]\\d{2})?\\s*(${TIME_UNIT})`, 'gi'), ' ')
    .replace(/\b(in the|on|the|by|at|ko|mein|tak)\b|(?<![\u0900-\u097F])(को|में|तक)(?![\u0900-\u097F])/gi, ' ');
}

/** "Any time is fine": the customer leaves the slot to us. */
export function saysAnyTime(text: string): boolean {
  return /any ?time|whenever|all day|any slot|कोई भी (?:टाइम|समय|वक़?्त)|किसी भी (?:टाइम|वक़?्त)|kabhi bhi|kabhi v\b|(kisi|koi) bhi (time|samay|waqt)|(din|poora din) bhar|कभी भी|किसी भी समय|எப்போ(து)?(ன்னாலும்| ?வேண்டுமானாலும்| ?வேணும்னாலும்| ?வேணா)|எந்த நேரமும்|எப்பவும்/i.test(text);
}

/** The first slot on that day that has not ended yet. The customer still confirms it. */
export function firstOpenSlot(iso: string, now: Date): Slot {
  return (['morning', 'afternoon', 'evening'] as const).find((s) => !checkDate(iso, s, now)) ?? 'morning';
}

/** Turns a day reference into a calendar date. A weekday means its next occurrence, today included. */
export function resolveDay(ref: DayRef, now: Date): string {
  const today = istToday(now);
  if (ref.kind === 'offset') return addDays(today, ref.days);
  if (ref.kind === 'date') return ref.iso;
  const diff = (ref.weekday - weekdayOf(today) + 7) % 7;
  return addDays(today, diff === 0 && ref.next ? 7 : diff);
}

// ---- the TMS re-attempt rules -------------------------------------------------

const SLOT_ENDS_AT_HOUR: Record<Slot, number> = { morning: 12, afternoon: 16, evening: 20 };

export type DateProblem = 'sunday' | 'too_far' | 'past' | 'slot_passed';

/** Is this date and slot bookable right now? Mirrors what the TMS will accept. */
export function checkDate(iso: string, slot: Slot | undefined, now: Date): DateProblem | null {
  const today = istToday(now);
  if (iso < today) return 'past';
  if (iso > addDays(today, MAX_DAYS_AHEAD)) return 'too_far';
  if (weekdayOf(iso) === 0) return 'sunday';
  if (iso === today && slot && istHour(now) >= SLOT_ENDS_AT_HOUR[slot]) return 'slot_passed';
  return null;
}

/** Every date and slot the desk may still book, for the console's form. */
export function bookable(now: Date): { date: string; slots: Slot[] }[] {
  const today = istToday(now);
  return Array.from({ length: MAX_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i))
    .map((date) => ({ date, slots: (['morning', 'afternoon', 'evening'] as Slot[]).filter((s) => !checkDate(date, s, now)) }))
    .filter((d) => d.slots.length > 0);
}

/**
 * The closest bookable date to the one the customer asked for.
 * Search forward first (a Sunday request becomes Monday); if the window ends, search backward
 * (a request for next week becomes the last bookable day).
 */
export function nearestValidDate(iso: string, slot: Slot | undefined, now: Date): string | null {
  const today = istToday(now);
  const last = addDays(today, MAX_DAYS_AHEAD);
  const start = iso < today ? today : iso;
  for (let d = start; d <= last; d = addDays(d, 1)) if (!checkDate(d, slot, now)) return d;
  for (let d = start > last ? last : addDays(start, -1); d >= today; d = addDays(d, -1)) if (!checkDate(d, slot, now)) return d;
  return null;
}
