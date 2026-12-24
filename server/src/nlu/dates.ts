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
const DAY_PATTERNS: Pattern[] = [
  { re: /day after tomorrow|day after|overmorrow|\bparso[n]?\b|परसों|நாளை மறுநாள்|நாளைக்கு மறுநாள்|நாளன்னைக்கு|\bnaala?i\s*(ku)?\s*marunaal\b|\bnaalannaiku\b/gi, ref: { kind: 'offset', days: 2 } },
  { re: /in (3|three) days|after (3|three) days|(3|teen|तीन) din (baad|bad)|\bnarso\b|\btarso\b|नरसों|तरसों|மூன்று நாள்/gi, ref: { kind: 'offset', days: 3 } },
  { re: /tomorrow|\btmrw\b|\btmr\b|tomm?orow|\bk[ae]?l\b|\bnaala?i(ku)?\b|(?<![\u0900-\u097F])कल(?![\u0900-\u097F])|நாளைக்கு|நாளை/gi, ref: { kind: 'offset', days: 1 } },
  { re: /\btoday\b|\btonight\b|\baaj\b|\binn?aikk?u\b|\bindru\b|(?<![\u0900-\u097F])आज(?![\u0900-\u097F])|இன்று|இன்னைக்கு|இன்னிக்கு/gi, ref: { kind: 'offset', days: 0 } },
  { re: /\bsunday\b|\bravivar\b|\braviwar\b|\bitwar\b|रविवार|इतवार|ஞாயிறு/gi, ref: { kind: 'weekday', weekday: 0 } },
  { re: /\bmonday\b|\bsomvar\b|\bsomwar\b|सोमवार|திங்கள்/gi, ref: { kind: 'weekday', weekday: 1 } },
  { re: /\btuesday\b|\bmangalvar\b|\bmangalwar\b|मंगलवार|செவ்வாய்/gi, ref: { kind: 'weekday', weekday: 2 } },
  { re: /\bwednesday\b|\bbudhvar\b|\bbudhwar\b|बुधवार|புதன்/gi, ref: { kind: 'weekday', weekday: 3 } },
  { re: /\bthursday\b|\bguruvar\b|\bguruwar\b|गुरुवार|வியாழன்/gi, ref: { kind: 'weekday', weekday: 4 } },
  { re: /\bfriday\b|\bshukravar\b|\bshukrawar\b|शुक्रवार|வெள்ளி/gi, ref: { kind: 'weekday', weekday: 5 } },
  { re: /\bsaturday\b|\bshanivar\b|\bshaniwar\b|शनिवार|சனிக்கிழமை|சனி/gi, ref: { kind: 'weekday', weekday: 6 } },
];

// "Not tomorrow", "kal nahi", "kal main ghar pe nahi hoon": the day named is the day to avoid.
const DAY_WORD = DAY_PATTERNS.map((p) => p.re.source).join('|');
const NEGATED_DAY = new RegExp(
  `(?:can'?t|cannot|won'?t|will not|not|don'?t|do not)\\s+(?:(?:come|send|deliver|want|need|able|take|receive|accept|to|available|free|possible|at|home|in|town|it|be|do|on)\\s+){0,4}(?:${DAY_WORD})` +
    `|(?:${DAY_WORD})\\s+(?:(?:main|mein|mai|ko|toh|to|ghar|pe|par|available|free|possible|hum|मैं|को|घर|पर|तो|நான்|வீட்டில்)\\s+){0,4}(?:nahi+n?|nhi|mat|नहीं|मत|வேண்டாம்|முடியாது|இல்லை|இல்ல)(?![\\p{L}\\p{M}])`,
  'giu',
);

/** Removes the days the customer rules out, so that only a day they do want is left. */
export function dropNegatedDays(text: string): string {
  return text.replace(NEGATED_DAY, ' ');
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Finds the day the customer means. When several days are named ("kal nahi, parso"),
 * the last one wins, which is how people correct themselves.
 */
export function extractDay(text: string, now: Date): DayRef | undefined {
  let work = dropNegatedDays(text);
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
  // An explicit date such as "26 Dec" or "26/12".
  const named = /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i.exec(work);
  const slashed = /(?<![\d/-])(\d{1,2})[/-](\d{1,2})(?![\d/-])/.exec(work);
  const year = Number(istToday(now).slice(0, 4));
  const explicit = named
    ? { index: named.index, day: Number(named[1]), month: MONTHS.indexOf(named[2].toLowerCase()) + 1 }
    : slashed
      ? { index: slashed.index, day: Number(slashed[1]), month: Number(slashed[2]) }
      : undefined;
  if (explicit && explicit.day >= 1 && explicit.day <= 31 && explicit.month >= 1 && explicit.month <= 12) {
    let iso = `${year}-${String(explicit.month).padStart(2, '0')}-${String(explicit.day).padStart(2, '0')}`;
    if (iso < istToday(now)) iso = `${year + 1}${iso.slice(4)}`; // "2 Jan" said in late December
    if (!best || explicit.index > best.index) best = { index: explicit.index, ref: { kind: 'date', iso } };
  }
  return best?.ref;
}

const SLOT_PATTERNS: { re: RegExp; slot: Slot }[] = [
  { re: /morning|\bsub[ae]?h?[ae]?\b|\bsa[vw]ere\b|first half|before (noon|lunch)|\bkaalai\b|सुबह|सवेरे|காலை|காலைல/gi, slot: 'morning' },
  { re: /afternoon|(?<!before )\bnoon\b|\bdop[ae]?h[ae]?r\b|second half|(after|around|at) lunch|lunch ?time|\bmad(h)?iyam\b|दोपहर|மதியம்|மத்தியானம்|பிற்பகல்/gi, slot: 'afternoon' },
  { re: /evening|\bsha+m\b|\bnight\b|\btonight\b|\braat\b|after (office|work)|\bmaalai\b|\bsaa?yang?aa?lam\b|शाम|सायं|रात|மாலை|சாயங்காலம்|சாயந்திரம்|இரவு/gi, slot: 'evening' },
];

/** Finds the delivery slot. A clock time ("6 pm", "10 baje") is mapped to its slot. */
export function extractSlot(rawText: string): Slot | undefined {
  // "Good morning" is a greeting, not a delivery slot.
  const text = rawText.replace(/good\s+(morning|afternoon|evening|night)/gi, ' ');
  let best: { index: number; slot: Slot } | undefined;
  for (const p of SLOT_PATTERNS) {
    p.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(text)) !== null) {
      if (!best || m.index > best.index) best = { index: m.index, slot: p.slot };
    }
  }
  if (best) return best.slot;
  const clock = /(?<!\d)(\d{1,2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.|baje|बजे|மணி)/i.exec(text);
  if (clock) {
    let hour = Number(clock[1]);
    const unit = clock[2].toLowerCase();
    if (unit.startsWith('p') && hour < 12) hour += 12;
    else if (unit.startsWith('a') && hour === 12) hour = 0;
    else if (!/^[ap]/.test(unit) && hour >= 1 && hour <= 7) hour += 12; // "5 baje" means evening
    if (hour >= 6 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 16) return 'afternoon';
    if (hour >= 16 && hour <= 22) return 'evening';
  }
  return undefined;
}

/** "Any time is fine": the customer leaves the slot to us. */
export function saysAnyTime(text: string): boolean {
  return /any ?time|whenever|all day|any slot|kabhi bhi|(kisi|koi) bhi (time|samay|waqt)|(din|poora din) bhar|कभी भी|किसी भी समय|எப்போ(து)? வேண்டுமானாலும்|எந்த நேரமும்|எப்பவும்/i.test(text);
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
  return addDays(today, diff);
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
