// Everything about days. All calendar maths is in India time (IST, UTC+5:30),
// because the TMS rule is "today to 3 days ahead in IST, never Sunday", and our server runs in UTC.
// The LLM never does date arithmetic: it may name a day ("tomorrow"), and this file turns it into a date.
// The words themselves are in dayWords.ts, the parts of the day and the clock times in hours.ts.
import type { DayRef, HourWish, Slot } from '../types.ts';
import {
  ASK,
  AWAY,
  D,
  DAY_MONTH,
  DAY_PATTERNS,
  EVENT,
  FIRST_DAY,
  LEFT_OUT,
  MONTHS,
  NOT,
  NOT_ABOUT_TIME,
  NOT_THERE,
  OR,
  re,
  REPLACED,
  SINCE,
  SLOT_PATTERNS,
  SLOT_WORD,
  STOP_AT,
  TIME_UNIT,
  TOKEN,
  withoutAlso,
  word,
} from './dayWords.ts';
import {
  backAtNight,
  BEFORE_THAT,
  extractSlot,
  GOES_OUT,
  HOURS,
  hoursNamed,
  IS_BACK,
  isHourRange,
  NIGHT,
  plainTime,
  ruledOutSlots,
  withoutTheirNight,
} from './hours.ts';
import { tidy } from './tidy.ts';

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

// ---- dates written with digits ---------------------------------------------------

// "26/12", "the 26th", "26 tarikh", "31 morning". The names of the months are in dayWords.ts.
const SLASHED = new RegExp(`(?<![\\d/:-])\\d{1,2}[/-]\\d{1,2}(?:[/-](?:20)?\\d{2})?(?![\\d/:-]|\\s*(?:${TIME_UNIT}))`, 'giu');
const PAY = 'salary|sambalam|pension|pay ?day|சம்பளம்|சேலரி|பென்ஷன்|सैलरी|तनख़?्वाह|वेतन|पेंशन';
const DAY_ONLY = new RegExp(
  [
    // "31 than sambalam varum", "salary 31 varum"
    `(?<![\\d₹:/.-])(?:[12]?\\d|3[01])(?=\\s+(?:(?:than|dhan|dhaan|thaan|தான்|की|का|ki|ka)\\s+)?(?:${PAY})(?![\\p{L}\\p{M}]))`,
    `(?<=(?<![\\p{L}\\p{M}])(?:${PAY})\\s+(?:is |on |comes? (?:on )?)?)(?:[12]?\\d|3[01])(?!\\d|\\s*(?:k|rs|rupees?|thousand|haza+r|lakhs?|days?|din|நாள்|दिन)(?![\\p{L}\\p{M}]))`,
    '(?<!\\d)\\d{1,2}\\s*(?:(?:st|nd|rd|th)\\b(?!\\s*(?:floor|flr|cross|main|street|block|phase|avenue|lane|road|stage|sector|time|attempt|order|half|call)|\\s*(?:फ्लोर|फ़्लोर|मंज़?िल|माला|क्रॉस|मेन|ब्लॉक|फेज|சந்து|தளம்|மாடி|பிளாக்|கிராஸ்|மெயின்))|(?:tari[kq]h?|taa?re+kh?)\\b|तारीख|(?:ஆம்|ம்)?\\s*தேதி|(?:a?a?m)?\\s*th?[ei]+(?:dh?|th)i(?:la|ku)?\\b|(?:ko|को)(?![\\p{L}\\p{M}])(?!\\s*(?:number|no|call|phone)))',
    // No clock shows 13 to 31, so "31 morning", "31 ke baad" and "30 or 31 ko" name days.
    // "30 ku evening vaanga", "30க்கு"
    `(?<![\\d₹:/.-]|\\b(?:flat|no|rs|house|plot|sector|door)\\.?\\s*)(?:1[3-9]|2\\d|3[01])\\s*(?:k+u\\b|க்கு(?![\\p{L}\\p{M}]))(?!\\s*(?:kam+i|discount|off\\b))`,
    // "On 29", "6 pm on 31", "on 31 after 5". Not "on 14 Main Road".
    `(?<=\\bon\\s+(?:the\\s+)?)(?:1[3-9]|2\\d|3[01])(?=\\s*(?:$|[.,!?;]|(?:please|pls|plz|thanks|thank|thx|sir|madam|bhai|ji|sharp|pakka|sure|for sure|definitely|possible|i|we|you|he|it|can|come|deliver|bring|send|only|itself|if|and|after|before|between|at|around|by|from|is|will|would|works?|ok|okay|then|anytime|any time)\\b|${SLOT_WORD}|\\d{1,2}(?::\\d\\d)?\\s*[ap]m\\b))`,
    `(?<![\\d₹:/.-]|\\b(?:flat|no|rs|house|plot|sector)\\.?\\s*)(?:1[3-9]|2\\d|3[01])(?=\\s+(?:(?:ko\\s+)?(?:${SLOT_WORD})|(?:ke baad|tak|se pehle|के बाद|तक|से पहले|varai\\w*|வரை\\p{M}*(?:க்கும்)?)(?![\\p{L}\\p{M}])|(?:or|ya|या|aur)\\s+(?:2\\d|3[01])(?!\\d)))`,
  ].join('|'),
  'giu',
);
/** A customer who writes "12/4" means a house. No parcel is wished for that far ahead. */
const FAR = 60;

/** A date written with digits. Without a month it means the next time that day of the month comes round. */
function writtenDate(said: string, before: string, now: Date, far: number): string | undefined {
  const today = istToday(now);
  const [year, month] = today.split('-').map(Number);
  const iso = (y: number, m: number, d: number) =>
    `${m > 12 ? y + 1 : y}-${String(m > 12 ? m - 12 : m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const [day, second] = said.match(/\d+/g)!.map(Number);
  if (day < 1 || day > 31) return undefined;
  const named =
    MONTHS.findIndex((re) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${re})(?![\\p{L}\\p{M}])`, 'iu').test(said.replace(/\d+(?:st|nd|rd|th)?/gi, ' '))) + 1;
  const slashed = /^\d+[/-]\d/.test(said);
  // "On 31" said in February is the 31st of March, and "30 Feb" is no day at all.
  const exists = (date: string) => new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8))).toISOString().startsWith(date);
  if (!named && !slashed) return [0, 1, 2].map((ahead) => iso(year, month + ahead, day)).find((date) => date >= today && exists(date));
  const m = named || second;
  if (m < 1 || m > 12) return undefined;
  const thisYear = iso(year, m, day);
  const date = thisYear < today ? iso(year + 1, m, day) : thisYear; // "2 Jan" said in late December
  if (!exists(date)) return undefined;
  // "12-2" and "tomorrow 12/2" are hours, "2-1" and "on 12-2" are dates.
  const hours = isHourRange(day, second) && !/\bon\s+$/iu.test(before) && (said.includes('-') || new RegExp(`${D}\\s*$`, 'u').test(before));
  return slashed && (hours || daysBetween(today, date) > far) ? undefined : date;
}

// ---- reading a day out of customer text -------------------------------------

const DD = `${D}(?:\\s*(?:/|&|(?:or|and|aur|ya|n|या|और)(?=\\s))\\s*${D})*`;
type DaySigns = { text: string; found: { said: string; ref: DayRef }[] };

function markDays(raw: string, now: Date, far = FAR): DaySigns {
  const found: DaySigns['found'] = [];
  const sign = (said: string, ref: DayRef) => String.fromCharCode(FIRST_DAY + found.push({ said, ref }) - 1);
  let text = DAY_PATTERNS.reduce((s, p) => s.replace(p.re, (said) => sign(said, p.ref)), raw);
  for (const written of [DAY_MONTH, SLASHED, DAY_ONLY]) {
    text = text.replace(written, (said: string, ...rest) => {
      const iso = writtenDate(said, (rest.at(-1) as string).slice(0, rest.at(-2) as number), now, far);
      return iso ? sign(said, { kind: 'date', iso }) : said;
    });
  }
  text = text.replace(MONTH_END, (said) => sign(said, { kind: 'date', iso: lastOfMonth(now) }));
  for (const [re, date] of FEASTS) text = text.replace(re, (said) => sign(said, { kind: 'date', iso: nextOn(date, now) }));
  text = text.replace(FAR_AHEAD, (said) => sign(said, { kind: 'offset', days: Number(/\d+/.exec(said)?.[0] ?? 7) }));
  // "Next week Monday", "somvar, agle hafte": that Monday, and not the one in front of us.
  text = text.replace(NEXT_WEEKS_DAY, (all: string, ...signs: string[]) => {
    const two = signs.slice(0, 2).map((c) => found[c.charCodeAt(0) - FIRST_DAY]);
    const day = two.find((d) => d.ref.kind === 'weekday')?.ref;
    return day?.kind === 'weekday' && two.some((d) => SAYS_NEXT_WEEK.test(d.said))
      ? sign(all, { kind: 'date', iso: inNextWeek(day.weekday, now) })
      : all;
  });
  // "Monday 4 Jan" is one day, and the date says which Monday.
  const same = (a: DayRef, b: DayRef) => a.kind === 'weekday' && b.kind === 'date' && a.weekday === weekdayOf(b.iso);
  const m = { text, found };
  m.text = withoutAlso(text).replace(TWO_DAYS, (all, a, b) => (same(refOf(m, a), refOf(m, b)) ? b : same(refOf(m, b), refOf(m, a)) ? a : all));
  return m;
}
const TWO_DAYS = re(`(${D})[\\s,(]*(?:(?:is|ko|को)\\s+)?(${D})`);
const NEXT_WEEKS_DAY = re(`(${D})[\\s,]*(?:(?:on|of|ke|के|ka|का|ko|को|the|coming)\\s+){0,2}(${D})`);
const SAYS_NEXT_WEEK = /\bnext week\b|\bagle (?:hafte|hafta|week)\b|अगले (?:हफ़?्ते|सप्ताह)|அடுத்த வாரம்|\badutha va+ram\b/iu;
export const saysNextWeek = (text: string): boolean => SAYS_NEXT_WEEK.test(text);
/** That weekday in the calendar week after this one. A week begins on Monday. */
export const inNextWeek = (weekday: number, now: Date): string => {
  const today = istToday(now);
  return addDays(today, 7 - ((weekdayOf(today) + 6) % 7) + ((weekday + 6) % 7));
};
const refOf = (m: DaySigns, sign: string): DayRef => m.found[sign.charCodeAt(0) - FIRST_DAY].ref;

/** "Mahine ke end me paise aayenge", "at the end of the month" */
const MONTH_END =
  /\b(?:(?:end|last) of (?:the |this )?month|month ?end|(?:is )?mahine (?:ke|ki|k) (?:end|aa?kh?i?r\w*|last)(?: (?:din|day))?|maa?tham? ?(?:kadaisi\w*|end)|maasa ?kadaisi\w*)\b|(?:इस )?महीने (?:के|की) (?:आख़?िर\S*|अंत|एंड|लास्ट)|(?:இந்த )?மா(?:த|ச)(?:க்|ம்)? ?(?:கடைசி|இறுதி)\S*/giu;
const lastOfMonth = (now: Date): string => {
  const [y, m] = istToday(now).split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** Days with a name and a fixed date. "Happy new year" is a greeting. */
const FEASTS: [RegExp, string][] = [
  [/(?<!\bhappy )\bnew ?year(?:'?s)?(?: day)?\b|(?<!शुभ )(?:नए साल|नये साल|न्यू ईयर)|(?:புத்தாண்டு|நியூ இயர்)/giu, '01-01'],
  [/(?<!\bhappy )\b(?:pongal|sankra+nti?)\b|(?:பொங்கல்|(?:मकर )?संक्रांति)/giu, '01-14'],
  [/\brepublic day\b/giu, '01-26'],
];
const nextOn = (date: string, now: Date): string => {
  const today = istToday(now),
    year = Number(today.slice(0, 4));
  return `${year}-${date}` < today ? `${year + 1}-${date}` : `${year}-${date}`;
};

/** "After 5 days", "10 din baad", "next week": further than we can book, but worth hearing: the agent then offers the last day it has. */
const FAR_AHEAD =
  /\b(?:hold|wait)\b[^.,;!?]{0,12}? for \d{1,2} days?\b|(?:वापस|लौट|घर|पहुँच|पहुंच)[^।.,!?]{0,14}?\d{1,2} दिन (?:और )?लग\S*|\b(?:wapas|laut\w*|ghar|pahunch\w*)\b[^.,!?]{0,14}?\b\d{1,2} din (?:aur )?lag\w*|\b(?:back|return|home|reach)\b[^.,!?]{0,12}?\btakes? (?:me |us )?\d{1,2} days?\b|\btakes? (?:me |us )?\d{1,2} days? to (?:come|get|be|reach|return)\w*(?: back| home)?|(?:திரும்பி|ஊர்ல இருந்து|வீட்டுக்கு) வர\S* \d{1,2} நாள் ஆகும்|(?:चार|पाँच|पांच|छह|छः|सात|आठ|दस|पंद्रह) दिन (?:के )?बाद|\b(?:in|after) (?:four|five|six|seven|eight|ten|fifteen) days?\b|\b(?:char|chaar|paa?nch|chh?a?h?|saa?t|aa?th|das) din (?:ke )?ba+d\b|(?:நாலு|நான்கு|அஞ்சு|ஐந்து|ஆறு|ஏழு|எட்டு|பத்து) (?:நாள்|நாட்கள்) ?(?:கழி|பிறகு|அப்புறம்)|\b(?:in|after) \d{1,2} days?\b|\b\d{1,2} (?:days? later|din (?:ke )?ba+d)\b|\d{1,2} दिन (?:के )?बाद|\d{1,2} (?:நாள்|நாட்கள்|na+l) ?(?:கழி|பிறகு|அப்புறம்|kali)|\b(?:next|coming) (?:week|month)\b|\bafter (?:a|one|1) week\b|\bagle (?:hafte|hafta|week|mahine)\b|\b(?:ek|1) hafte (?:ke )?ba+d\b|अगले (?:हफ़?्ते|सप्ताह|महीने)|(?:एक|1) हफ़?्ते (?:के )?बाद|அடுத்த (?:வாரம்|மாசம்|மாதம்)|ஒரு வாரம்|\b(?:oru|1) va+ram (?:ka(?:zh|l)i\w*|ap+[ua]*ram|piragu)|\badutha va+ram\b|\bafter (?:new year|christmas|pongal|diwali)\b|பொங்க\S* (?:அப்புறம்|பிறகு|கழி)|\bpongal\w* (?:ap+[ua]*ram|apr[ou]m)|(?:दिवाली|दीवाली|नए साल|न्यू ईयर|क्रिसमस) के बाद|\b(?:pongal|christmas|diwali) ke ba+d\b|\bnew year ke baad\b/giu;

/** "Kal to main ghar pe hi tha": "kal" is yesterday here, because the sentence is in the past. */
const PAST_DAY =
  /(?:\b(?:kal|kl|parso)\b|(?<![\u0900-\u097F])(?:कल|परसों)(?![\u0900-\u097F]))(?=[^.,!?।]{0,45}(?:\b(?:th[aie]|kiya tha|nahi+n? aa?y[ae]|nhi aa?y[ae]|aa ga?ya)\b|(?<![\u0900-\u097F])(?:था|थी|थे|आया|आए|आ गया)(?![\u0900-\u097F])))/giu;

const NO_ASK = `(?!\\s+(?:${TOKEN}\\s+){0,2}${word(ASK)})`;
/** "Bahar hu, 2 jan ko aaunga": they come back that day. */
const COMES_BACK =
  "aa?u+ng[ai]|aa?ye?nge|aa?yeg[ai]|laut\\w*|wapas a\\w*|आऊ\\S*|आएंगे|आएँगे|लौट\\S*|வருவேன்|varuve+n|i(?:'?ll| will) (?:be back|return|come back)";
const BE = 'hai|h|hu|hoon|hun|is|on|for|all|the|whole|this|hoga|hogi|rahega|rahunga|rahungi|milunga|milungi|है|हूँ|होगा|रहेगा|रहूँगा';
/** Behind a day: the no is about this part of it. "Not tomorrow morning", "not home tomorrow after 3", "parso busy hu shaam ko". */
const A_PART = `\\s+(?:(?:in|at|on|the|ko|को|hai|h|hu|hoon|hun|है|हूँ|हूं)\\s+){0,2}(?:${SLOT_WORD})|\\s+(?:after|before|till|until|from|between|by)\\s+(?:\\w+\\s+)?\\d|\\s+\\d{1,2}(?::\\d{2})?\\s*(?:${TIME_UNIT})`;
/** "Not tomorrow", "kal nahi", "kal ghar pe koi nahi hoga", "I am busy today", "Wednesday instead of Thursday": days they rule out.
 *  `rest`: what may not stand behind, and `skip`: what may not stand in between, for the days that are out as a whole. */
const ruledOut = (rest = '', skip = '') =>
  re(
    `\\bin place of\\s+(?:on\\s+)?${D}(?:\\s+(?:${SLOT_WORD}))?`,
    `${D}(?:\\s+(?:wal[aei]|ke|ko|${SLOT_WORD}))?\\s*${REPLACED}`,
    `${D}(?:\\s+(?:wal[aei]|ke|ko${rest ? '' : `|${SLOT_WORD}`}))?\\s*${LEFT_OUT}`,
    `(?<!\\bif\\s+)(?:\\b(?:can'?t|cannot|won'?t|will not|not|don'?t|do not|except|excluding|other than|apart from|avoid|skip)|\\bany(?:time| ?day)? but)\\s+(?:(?:come|send|deliver|want|need|able|take|receive|accept|to|available|free|possible|at|home|in|town|it|be|do|on|this)\\s+){0,4}${DD}${rest}`,
    `\\b(?:nobody|no ?one)(?:'s|'ll)?\\s+(?:(?:will|is|be|at|home|there|available|in|on|around)\\s+){1,5}${DD}${rest}`,
    `${word('nahi+n?|nhi|नहीं|नही')}\\s+(?:${BE})\\s+(?:(?:ghar|pe|par|main|घर|पर|पे)\\s+){0,3}${DD}${rest}${NO_ASK}`,
    `${word(`${AWAY}|${EVENT}`)}\\s+(?:(?:${BE})\\s+){0,3}${DD}${rest}${NO_ASK}(?!\\s+(?:${TOKEN}\\s+){0,3}(?:${COMES_BACK}))`,
    `${DD}\\s+(?:(?:main|mein|mai|me|ko|toh|to|ghar|pe|par|available|free|possible|hum|मैं|को|घर|पर|तो|நான்|வீட்டில்|veetla)\\s+){0,4}${word(NOT)}(?!\\s+(?:aa?y[aei]|na+)\\b)`,
    `${DD}\\s+(?:(?!${STOP_AT}|${D}|${SLOT_WORD})${TOKEN}\\s+){0,6}(?<!${word(`${OR}|ki|कि`)}\\s+)(?:${word(NOT)}${NOT_ABOUT_TIME}|${NOT_THERE})${rest}`,
    `(?<!\\b(?:till?|until) \\d{1,2}(?::\\d{2})? ?(?:[ap]m )?)${DD}\\s+(?:(?!${STOP_AT}|${D}${skip})${TOKEN}\\s+){0,6}${word(`${AWAY}|${EVENT}`)}${rest}`,
    `${D}\\s+(?:${SLOT_WORD})\\s+(?:se|से|to)\\s+(?:${SLOT_WORD})\\s+(?:tak\\s+|तक\\s+)?(?:(?!${word(ASK)})${TOKEN}\\s+){0,3}${word(`${AWAY}|${EVENT}`)}`,
  );
const RULED_OUT = ruledOut();
/** Not "kal subah meeting hai": that day is still open in the evening. */
const DAY_OUT = ruledOut(`(?!${A_PART})`, `|${SLOT_WORD}`);
/** "I was home on Saturday", "monday ko aaya tha": a day that is over. */
const PAST_VISIT = re(
  `\\b(?:was|were|came|called|waited)\\b[^.,;!?।]{0,30}?\\b(?:on|last)\\s+${DD}(?:\\s+also)?`,
  `${DD}\\s+(?:(?!${word(ASK)})${TOKEN}\\s+){0,4}(?:aa?y[ae]|kiya|gay[ae]|आया|आए|किया|गया)\\s+(?:th[aei]|था|थे|थी)(?![\\p{L}\\p{M}])`,
);
/** "I am out tomorrow, but back by 6 in the evening": later that day they are there. */
const AWAY_THEN = new RegExp(`(${D})[^.,;!?।]*${word(`${AWAY}|${EVENT}`)}|${word(`${AWAY}|${EVENT}`)}\\s+(${D})`, 'iu');
/** "Out of town till the 5th", "kal tak bahar hu": they are back the day after. */
const AWAY_TILL = re(
  `((?:${word(`${AWAY}|not (?:at )?(?:home|there|here)|won'?t be (?:at )?(?:home|there|here)`)}|\\bin \\p{L}+)[^.,;!?।]{0,20}\\b(?:till|until|til|upto|up to)\\s+(?:the\\s+)?)(${D})`,
  `(${D})(\\s+(?:tak|तक|வரை\\S*|varai\\w*)\\s+(?:(?!${STOP_AT})${TOKEN}\\s+){0,4}${word(`${AWAY}|(?:nahi+n?|nhi) (?:hu|hoon|hun|rahung[ai]|rahenge)|(?:नहीं|नही) (?:हूँ|हूं|हू|रह\\S*)|(?:இருக்க|irukka) (?:மாட்\\S+|ma+t+\\w+)`)})`,
);
/** "Bahar hu, 2 jan ko aaunga", "travelling, back on Thursday": the day they return. */
const RETURNS = re(
  `(${D})\\s+(?:(?:ko|को|tak|तक|hi|ही|night|raat|रात|wapas|वापस|ghar|घर|காலை\\S*|நைட்)\\s+){0,3}(?:${COMES_BACK})`,
  `\\b(?:back|return(?:ing)?|come home|reach(?:ing)?)\\s+(?:(?:home|only|on|by|in town|the)\\s+){0,3}(${D})`,
);
/** "Shaadi hai, 2 January ke baad": free the day after it. */
const FREE_AFTER = re(
  `(${D})\\p{M}*\\s*(?:க்கு\\s*|k*u\\s+)?(?:ke ba+d|के बाद|ap+[uoa]*ram|apr[ou]m|அப்புறம்|பிறகு)`,
  `\\b(?:after|post)\\s+(?:the\\s+)?(${D})`,
);
const AWAY_NOW = new RegExp(word(`${AWAY}|${EVENT}`), 'iu');
/** The first day they are there again, if they are away until then. */
function backOn(m: DaySigns, text: string, now: Date): string | undefined {
  const away = AWAY_NOW.test(m.text),
    last = (p: RegExp) => [...m.text.matchAll(p)].at(-1);
  const till = last(AWAY_TILL),
    after = away ? last(FREE_AFTER) : undefined,
    back = last(RETURNS);
  const said = till ? (till[2] ?? till[3]) : (after?.[1] ?? after?.[2]);
  if (said) return addDays(resolveDay(refOf(m, said), now), 1);
  if (!back || !(away || IS_BACK.test(text))) return undefined;
  return addDays(resolveDay(refOf(m, back[1] ?? back[2]), now), backAtNight(text) ? 1 : 0);
}
/** "Out till the 5th", "2 jan ko wapas aaunga": they are away and say until when. That names a day, however long the sentence. */
export const saysWhenBack = (text: string, now: Date): boolean => backOn(markDays(plainDays(text), now), text, now) !== undefined;
/** "Uske agle din", "make it one day later", "இன்னும் ஒரு நாள் தள்ளி": counted from the day we are speaking of, and not from today. */
const A_DAY_LATER =
  /\b(?:the )?(?:next|following) day\b|\bday after (?:that|it|this)\b|\b(?:one|1|a|another) (?:more )?day (?:later|more|after)\b|\bone more day\b|\b(?:us ?ke )?agle din\b|\b(?:ek|1) din (?:aur |or )?(?:ba+d|aage|late)\b|\badh?uk+u adh?uth+u na+l\w*|(?:उसके )?अगले दिन|एक दिन (?:और )?(?:बाद|आगे)|(?:(?:அதுக்கு|அதற்கு) )?அடுத்த நாள்\S*|ஒரு நாள் (?:தள்ளி|கழி\S*|லேட்\S*)|\boru na+l (?:thalli|ka(?:zh|l)i\w*|late)\b|\badutha na+l\w*/iu;
const A_DAY_EARLIER =
  /\bday before (?:that|it|this)\b|\b(?:one|1|a) day (?:earlier|before)\b|\b(?:ek|1) din pe?hle\b|एक दिन पहले|ஒரு நாள் முன்\S*|\boru na+l mun\w*/iu;
export function countedFrom(date: string | undefined, text: string, now: Date): DayRef | undefined {
  if (!date) return undefined;
  const by = A_DAY_LATER.test(text) ? 1 : A_DAY_EARLIER.test(text) ? -1 : 0;
  if (!by || extractDay(text.replace(A_DAY_LATER, ' ').replace(A_DAY_EARLIER, ' '), now)) return undefined;
  return { kind: 'date', iso: addDays(date, by) };
}

/** "My salary comes on the 30th, come next day morning", "29 ko paise milenge, uske baad aana": the day after the one they have just named.
 *  The message with that day written out. "After that" counts from a day only when money is waited for: after a meeting it is an hour. */
export function theDayAfterIt(text: string, now: Date): string {
  const hit = A_DAY_LATER.exec(text) ?? (MONEY.test(text) ? AFTER_THAT.exec(text) : null);
  const m = hit && markDays(plainDays(text.slice(0, hit.index)), now);
  const named = m && [...m.text.matchAll(re(D))].at(-1)?.[0];
  if (!hit || !named) return text;
  const [, month, day] = addDays(resolveDay(refOf(m, named), now), 1)
    .split('-')
    .map(Number);
  return `${text.slice(0, hit.index)}${day} ${MONTHS[month - 1].slice(0, 3)}${text.slice(hit.index + hit[0].length)}`;
}

/** "I asked for Wednesday", "maine bola tha kal lana": the day they asked our courier for is the day they want. */
export const askedForDay = (text: string): boolean =>
  /\b(?:i|we) (?:had |have |already |clearly )*(?:asked|told|said|wanted|requested)\b|\b(?:maine|mene|mai?ne|hum ?ne)\b[^.!?]{0,30}\b(?:bol[ae]|kaha|maa?nga)\b|\bcha+h?i+ye th[ai]\b|(?:मैंने|मैने|हमने)[^.!?।]{0,30}(?:बोला|कहा|माँगा|मांगा)|चाहिए था|சொன்னேன்|கேட்டேன்|\b(?:son+e+n|ke+t+e+n)\b/iu.test(
    text,
  );

/** "Ok but nobody will be home", "ok aana naan irukka matten": away on the day we are speaking of. */
const ABSENT = re(
  `\\b(?:nobody|no ?one)(?:'s|'ll)?\\s+(?:(?:will|is|be|may|might)\\s+){0,2}(?:(?:at|in)\\s+)?(?:home|there|available|around)`,
  `\\b(?:i|we)(?:'?m| am|'re| are|'?ll| will| may| might)?(?: probably| maybe)? (?:not|won'?t|wont)(?: be)?(?: at| in)? (?:home|there|available|around|town)`,
  `(?:\\bghar|घर) (?:pe|par|pr|me|mein|पे|पर|में)\\s+(?:(?!${STOP_AT})${TOKEN}\\s+){0,3}(?:nahi+n?|nhi|na|नहीं|नही|न)\\s+(?:hai|hu|hoon|hog[ai]|rah|mil|है|हूँ|हूं|होग|होंग|रह|मिल)`,
  `(?:இருக்க|irukka) (?:மாட்|ma+t+)`,
  `(?:வீட்ல|வீட்டில்|veet(?:la|il)) (?:யாரும்|ya+rum) (?:இல்ல|il+a)`,
);
/** Then somebody else takes it, it depends, or it is about now and not about that day. */
const NOT_ABSENT =
  /\b(?:if|agar|when|now|right now|abhi|ippo|today|wife|husband|mother|father|mom|mummy|papa|son|daughter|brother|sister|bhai|friend|neighbou?rs?|padosi|guard|security|watchman|leave it|give it|hand it|de ?d(?:o|ena)|someone|somebody)\b|अगर|अभी|பக்கத்து|இப்போ|இப்ப|செக்யூரிட்டி|वाइफ|पत्नी|पड़ोसी|गार्ड|मम्मी|पापा/iu;
const AFTER_DAY = /^\p{M}*\s*(?:க்கு|k*u\b)?\s*(?:ke baad|के बाद|ap+[uoa]*ram|apr[ou]m|piragu|mela|அப்புறம்|பிறகு|மேல)/iu;
const BEFORE_DAY = /^\p{M}*\s*(?:க்கு|k*u\b)?\s*(?:se pehle|से पहले|mun+[ae]\w*|முன்\S*)/iu;
/** A choice: "tuesday or wednesday", "kal/parso", "நாளைக்கு இல்லன்னா புதன்". Two days without it are a change of mind. */
const EITHER = new RegExp(
  `^(?:[^!?।\\d]{0,28}(?<![\\p{L}\\p{M}])(?:${OR})(?![\\p{L}\\p{M}])[^.!?।\\d]{0,16}|\\s*(?:/|&|and|aur|n|और|மற்றும்)\\s*)$`,
  'iu',
);
const MY_NIGHT = new RegExp(`(${D})(?:\\s+(?:ko|को|at))?\\s+${NIGHT}|${NIGHT}\\s+(?:ko\\s+)?(${D})`, 'giu');
/** When money is the matter, its day counts only if no other day is asked for. */
const MONEY = /\b(?:salary|pension|cash|money|pais[ae]|pagaa?r|payday|kaa?su|panam|sambalam)\b|वेतन|सैलरी|तनख|पगार|पेंशन|पैस|காசு|பணம்|சம்பள|பென்ஷன்/iu;
export const ASKS = new RegExp(word(ASK), 'iu');
/** "Pension comes on Wednesday", "no cash till Thursday": the day of the money, with no word that asks us to come. */
export const aboutMoney = (part: string): boolean => MONEY.test(part) && !ASKS.test(part);
const PART_END = /[.,;!?।\n]+|\b(?:but|lekin|magar|so|then)\b|लेकिन|मगर|ஆனா(?:ல்)?(?![\p{L}\p{M}])/iu;

const plainDays = (text: string): string => plainTime(inThatMonth(text)).replace(SINCE, ' ').replace(PAST_DAY, ' ');
/** "Send it in January", "जनवरी में भेजना": from the first of it. Said in December, that is too far for us, and we can say so. */
const IN_JANUARY = /\bin jan(?:uary)?\b|\bjan(?:uary)? (?:me|mein|la|ku)\b|जनवरी में|ஜனவரி(?:ல|யில்|ல்)(?![\p{L}\p{M}])/iu;
const inThatMonth = (text: string): string => (/\d/.test(text) ? text : text.replace(IN_JANUARY, '1 jan'));
/** "5 ke baad hi", after "not before 5 January": the date again, and no hour. */
export function theDateAgain(text: string, before: string): string {
  const [said] = before.match(DAY_MONTH) ?? [];
  const day = said && /\d+/.exec(said)![0];
  return day && !extractDay(text, new Date())
    ? text.replace(
        new RegExp(`(?<!\\d)${day}(?:st|nd|rd|th)?(?=\\s*(?:ke ba+d|के बाद|tari+kh|तारीख|க்கு|ku\\b|$|[.,!।]))(?!\\s*(?:baje|pm|am))`, 'iu'),
        said!,
      )
    : text;
}
/** "Kal nahi to parso", "if not tomorrow then Wednesday": an offer of two days, not a no to the first. */
const orElse = (text: string): string =>
  text
    .replace(new RegExp(`(${D})\\s+(?:nahi+n?|nhi|नहीं|नही)\\s+(?:to+h?|तो)\\s+(?=${D})`, 'giu'), '$1 or ')
    .replace(new RegExp(`\\bif not (${D})\\s*,?\\s*(?:then\\s+)?(?=${D})`, 'giu'), '$1 or ');

/** Removes the days the customer rules out, so that only a day they do want is left. Which date a day is does not matter here. */
export function dropNegatedDays(text: string): string {
  const m = markDays(plainTime(text), new Date(), Infinity);
  if (!m.found.length) return text;
  const left = orElse(m.text).replace(RULED_OUT, ' ');
  // Nothing ruled out: the message comes back as it was, because callers compare the two.
  return left === orElse(m.text) ? text : left.replace(new RegExp(D, 'gu'), (c) => m.found[c.charCodeAt(0) - FIRST_DAY].said);
}

/** Every day a message rules out, as dates: none of them may be offered. `about`: the day we are speaking of, for "ok but
 *  nobody will be home", which names none. A day that is only partly out ("kal subah meeting hai") is not among them. */
export function ruledOutDays(text: string, now: Date, about?: string): string[] {
  const m = markDays(plainDays(text), now);
  if (about && !m.found.length)
    return text.search(ABSENT) >= 0 && !NOT_ABSENT.test(text) && !hoursNamed(text) && !ruledOutSlots(text).length ? [about] : [];
  const back = backOn(m, text, now),
    today = istToday(now);
  const away = back ? Array.from({ length: MAX_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i)).filter((d) => d < back) : [];
  return [
    ...away,
    ...[...orElse(m.text).matchAll(DAY_OUT)].flatMap(([said]) =>
      [...said].filter((c) => c.charCodeAt(0) >= FIRST_DAY && c.charCodeAt(0) < FIRST_DAY + m.found.length).map((c) => resolveDay(refOf(m, c), now)),
    ),
  ];
}

/** The parts of that day a message rules out. "Kal subah meeting hai" speaks of tomorrow only, "subah office rehta hu" of every day. */
export function slotsOutOn(text: string, date: string, now: Date): Slot[] {
  const { found } = markDays(plainDays(text), now);
  return !found.length || found.some(({ ref }) => resolveDay(ref, now) === date) ? ruledOutSlots(text) : [];
}

const AFTER_THAT =
  /\bafter (?:that|those|this|it)\b|\bafterwards\b|\b(?:us|is|un) ?ke ba+d\b|(?:उस|इस|उन) ?के बाद|அதுக்க?ு?(?:ப்| )?\s?(?:அப்(?:பு|ப)றம்|பிறகு)|அதுக்கப்(?:பு|ப)றம்|அதற்குப் ?பிறகு|\bath?uk+(?:u |a)p+[ua]*ram\b|\badhuk+(?:u |a)p+[ua]*ram\b/iu;
/** The day after. "After Sunday", said on a Monday, is the Monday in a week, not today. */
const later = (ref: DayRef, now: Date): DayRef => {
  if (ref.kind === 'offset') return { kind: 'offset', days: ref.days + 1 };
  if (ref.kind === 'date') return { kind: 'date', iso: addDays(ref.iso, 1) };
  const weekday = (ref.weekday + 1) % 7;
  return { ...ref, weekday, ...(weekday === weekdayOf(istToday(now)) ? { next: true as const } : {}) };
};

/**
 * Finds the day the customer means. When several days are named ("kal nahi, parso"), the last one wins, which is how people
 * correct themselves. When they are offered as a choice ("tuesday or wednesday"), the first one we can book wins.
 */
export function extractDay(text: string, now: Date): DayRef | undefined {
  const parts = text.split(/(?<=[.!?।])\s+/),
    wanted = parts.filter((p) => !IS_BACK.test(p));
  if (wanted.length && wanted.length < parts.length) {
    const day = extractDay(wanted.join(' '), now);
    if (day) return day;
  }
  const m = markDays(plainDays(text), now);
  if (!m.found.length) return undefined;
  const dayAfter = (said: string) => ` ${String.fromCharCode(FIRST_DAY + m.found.push({ said, ref: later(refOf(m, said), now) }) - 1)} `;
  const all = (
    backAtNight(text) ? orElse(m.text).replace(MY_NIGHT, (_, d1?: string, d2?: string) => dayAfter((d1 ?? d2)!)) : withoutTheirNight(orElse(m.text))
  ).replace(AWAY_TILL, (_, _before, d1?: string, d2?: string) => dayAfter((d1 ?? d2)!));
  const left = all.replace(RULED_OUT, ' ').replace(PAST_VISIT, ' ');
  /** "Kal subah meeting hai": nothing else is named, and only a part of that day is out. */
  const partly = () => (left.search(re(D)) >= 0 ? undefined : [...all.replace(DAY_OUT, ' ').replace(PAST_VISIT, ' ').matchAll(re(D))].at(-1)?.[0]);
  type Named = { at: number; end: number; ref: DayRef; money: boolean };
  let days: Named[] = [];
  for (const hit of left.matchAll(new RegExp(D, 'gu'))) {
    const pre = left.slice(0, hit.index),
      post = left.slice(hit.index + 1);
    let ref = refOf(m, hit[0]);
    const part = `${pre.split(PART_END).pop()}${hit[0]}${post.split(PART_END)[0]}`;
    if (BEFORE_THAT.test(post) && !hoursNamed(text)) continue; // "his birthday is on Friday, so before that"
    if (
      /\bbefore\s+$/iu.test(pre)
        ? !/(?:not|n[o']?t|never)[^.,]{0,20}\s+before\s+$/iu.test(pre)
        : BEFORE_DAY.test(post) && !new RegExp(`^(?:\\s*${TOKEN}){1,5}?\\s*${word(NOT)}`, 'iu').test(post)
    )
      continue; // "I need it before Thursday" names no day
    if (/\b(?:after|post)\s+$/iu.test(pre) || AFTER_DAY.test(post)) ref = later(ref, now);
    // "Next Monday", said on a Monday, is a week away.
    else if (ref.kind === 'weekday' && /(?:\bnext|\bagl[aei]|अगले|अगली|\badutha|அடுத்த)\s*$/iu.test(pre)) ref = { ...ref, next: true };
    days.push({ at: hit.index, end: hit.index + 1, ref, money: aboutMoney(part) });
  }
  if (days.some((d) => !d.money)) days = days.filter((d) => !d.money);
  if (!days.length) {
    // "Tomorrow and the day after I am out, any time after that": the first day they leave open. "Meeting tomorrow, come after that" is an hour.
    const out = AFTER_THAT.test(text) && !hoursNamed(text) ? ruledOutDays(text, now).sort() : [];
    if (out.length > 1 || (out.length && !new RegExp(word(EVENT), 'iu').test(m.text))) return { kind: 'date', iso: addDays(out.at(-1)!, 1) };
    const slot = extractSlot(left);
    const part = partly(),
      busy = slot && slot !== 'morning' ? AWAY_THEN.exec(all) : null;
    return part ? refOf(m, part) : busy ? refOf(m, busy[1] ?? busy[2]) : undefined;
  }
  let first = days.length - 1;
  while (first > 0 && EITHER.test(left.slice(days[first - 1].end, days[first].at))) first--;
  // "Saturday or Monday", said on a Monday: the second is the Monday after.
  const choice = days
    .slice(first)
    .map(({ ref }, i) => (i && ref.kind === 'weekday' && resolveDay(ref, now) === istToday(now) ? { ...ref, next: true as const } : ref));
  return choice.find((ref) => !checkDate(resolveDay(ref, now), undefined, now)) ?? choice[0];
}

/** "Thursday I leave at 1. Then tomorrow": that hour belongs to the day they gave up, not to the one they want. */
export function onTheDay(text: string, now: Date): string {
  const day = extractDay(text, now);
  if (!day) return text;
  const other = (part: string) => {
    const d = extractDay(part, now);
    return d !== undefined && resolveDay(d, now) !== resolveDay(day, now);
  };
  return text
    .split(/(?<=[.!?।])\s+/)
    .filter((part) => !((GOES_OUT.test(part) || IS_BACK.test(part)) && other(part)))
    .join(' ');
}

/**
 * The hours a customer names inside a slot ("after 6", "7 to 8", "11 baje se pehle", "mujhe 11 baje nikalna hai"), or
 * undefined. See `hoursNamed` in hours.ts for what "around 5" gives and how minutes are rounded.
 */
export function hourWish(text: string, now = new Date()): HourWish | undefined {
  return hoursNamed(onTheDay(plainTime(tidy(text).replace(OR_I_LEAVE, ' ')), now));
}

/** "7 pm sharp or else I leave": they want 7, and it is no "before 7". */
const OR_I_LEAVE = /\bor (?:else )?(?:i|we)(?:'ll| will| am|'m)? (?:leav\w*|go\w*|cancel\w*)\b[^.!?]*/giu;

export const sameHours = (a?: HourWish, b?: HourWish): boolean => a?.from === b?.from && a?.to === b?.to;
/** The hours they named, if they belong to this slot. "After 10" says nothing about an evening, and "4 to 8" is the evening itself. */
export function hoursInside(text: string, slot: Slot, now = new Date()): HourWish | undefined {
  const [, start, end] = HOURS.find(([s]) => s === slot)!;
  const h = hourWish(text, now) ?? {};
  if ((h.from ?? start) >= end || (h.to ?? end) <= start || (h.from === start && h.to === end)) return undefined;
  const near = h.from !== undefined && h.to !== undefined ? true : h.from !== undefined ? h.from > start - 2 : h.to !== undefined && h.to <= end + 2;
  return near ? h : undefined;
}

/** "ASAP", "abhi bhej do", "जितनी जल्दी हो सके": the first slot that is still open. */
export function saysEarliest(text: string): boolean {
  if (/^[\s.,!]*(?:(?:right )?now|ab(?:hi)?(?: hi)?|अभी(?: ही)?|ippo(?:ve)?|ippa(?:ve)?|இப்போ(?:வே|தே)?|இப்பவே)[\s.,!]*$/iu.test(text)) return true;
  if (
    /^\W*(?:(?:i|we)(?:'?m|'?re| am| are) (?:at )?home (?:right )?now|(?:main |mai )?(?:abhi )?ghar (?:pe|par) (?:hi )?(?:hu|hoon|hun)(?: abhi)?|(?:मैं )?(?:अभी )?घर (?:पर|पे) (?:ही )?(?:हूँ|हूं|हु))\W*$/iu.test(
      text,
    )
  )
    return true;
  return /\ba\.?s\.?a\.?p\b|\bas (?:soon|early|quick(?:ly)?) as\b(?! (?:i|we|the|my|it|he|they)\b)|\bearliest\b|\b(?:send|come|bring|deliver|want|need)\b[^.,?!]{0,20}\b(?:now|right away|immediately|urgent(?:ly)?)\b|^\W*(?:immediately|right (?:now|away)|urgent(?:ly)?)\b|\bjitn[ai] jaldi\b|\babhi(?: ke)?(?: abhi)? (?:bhej|bhijwa|le ?aa?o|le aa|aa jao|de jao|deliver)\w*|\bjald(?:i)? se jald(?:i)?\b|\bjaldi (?:se )?(?:bhej|bhijwa|le aa|aa jao|aao|la do|de do|deliver)\w*|जल्दी (?:से )?(?:भेज|ले आ|आ जा|आओ|ला दो)|சீக்கிரம் (?:கொண்டு )?(?:வாங்க|அனுப்பு|கொடு|குடு)\S*|\bs[ei]+kk?iram (?:kondu )?(?:vaa?nga|anuppu\w*)|\b(?:turant|fauran)\b|जितनी जल्दी|जल्दी से जल्दी|अभी (?:भेज|ले आ|आ जा|दे जा)|तुरंत|फ़?ौरन|(?:இப்பவே|இப்போதே|உடனே|உடனடியா)|\b(?:ip+o+(?:ve|va)|ip+ave|udane)\b|எவ்வளவு சீக்கிரம்/iu.test(
    text,
  );
}

/** The message without its day and slot words, to see what else it says. */
export function withoutDayAndSlot(text: string): string {
  let s = plainTime(text);
  for (const p of [...DAY_PATTERNS, ...SLOT_PATTERNS]) s = s.replace(p.re, ' ');
  return s
    .replace(DAY_MONTH, ' ')
    .replace(SLASHED, ' ')
    .replace(DAY_ONLY, ' ')
    .replace(MONTH_END, ' ')
    .replace(FEASTS[0][0], ' ')
    .replace(FEASTS[1][0], ' ')
    .replace(/^\s*(?:ke ba+d|के बाद|k*u ap+[ru]*am|(?:\p{M}*க்கு )?அப்புறம்)\s*$/iu, ' ')
    .replace(new RegExp(`\\b(after|before|around|by|at)?\\s*\\d{1,2}([:.]\\d{2})?\\s*(${TIME_UNIT})`, 'giu'), ' ')
    .replace(/\b(in the|on|the|by|at|ko|mein|tak)\b|(?<![\u0900-\u097F])(को|में|तक)(?![\u0900-\u097F])/gi, ' ');
}

/** The first slot on that day that a courier can still make: one that began over an hour ago only when none is left behind it. */
export function firstOpenSlot(iso: string, now: Date): Slot {
  const open = HOURS.filter(([s]) => !checkDate(iso, s, now));
  return (open.find(([, start]) => iso !== istToday(now) || istHour(now) <= start) ?? open.at(-1))?.[0] ?? 'morning';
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

/** The TMS takes a morning until 11:59. No courier can still make that run, so we stop an hour before a slot ends. */
export const LEAD_MIN = 60;

/** Is this date and slot bookable right now? The rules of the TMS, and our hour of lead. */
export function checkDate(iso: string, slot: Slot | undefined, now: Date, leadMin = LEAD_MIN): DateProblem | null {
  const today = istToday(now);
  if (iso < today) return 'past';
  if (iso > addDays(today, MAX_DAYS_AHEAD)) return 'too_far';
  if (weekdayOf(iso) === 0) return 'sunday';
  if (
    iso === today &&
    slot &&
    (istToday(new Date(now.getTime() + leadMin * 60_000)) !== today || istHour(new Date(now.getTime() + leadMin * 60_000)) >= SLOT_ENDS_AT_HOUR[slot])
  )
    return 'slot_passed';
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
export function nearestValidDate(iso: string, slot: Slot | undefined, now: Date, not: string[] = []): string | null {
  const today = istToday(now);
  const last = addDays(today, MAX_DAYS_AHEAD);
  const start = iso < today ? today : iso;
  for (let d = start; d <= last; d = addDays(d, 1)) if (!not.includes(d) && !checkDate(d, slot, now)) return d;
  for (let d = start > last ? last : addDays(start, -1); d >= today; d = addDays(d, -1)) if (!not.includes(d) && !checkDate(d, slot, now)) return d;
  return null;
}
