// The pieces that go into a sentence: days, dates, times of day and amounts, in four languages.
import type { Lang, Slot } from '../types.ts';
import { bookable, checkDate, daysBetween, istToday, weekdayOf } from '../nlu/dates.ts';

export type P = Record<string, string | number | undefined>;
export type Tpl = Record<Lang, (p: P) => string>;

const SLOT_WORD: Record<Lang, Record<Slot, string>> = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};
const WEEKDAY: Record<Lang, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hinglish: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
  ta: ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'],
};
const MONTH: Record<Lang, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hinglish: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  ta: ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'],
};
const RELATIVE: Record<Lang, string[]> = {
  en: ['today', 'tomorrow', 'day after tomorrow'],
  hinglish: ['aaj', 'kal', 'parso'],
  hi: ['आज', 'कल', 'परसों'],
  ta: ['இன்று', 'நாளை', 'நாளை மறுநாள்'],
};

export function slotLabel(lang: Lang, slot: Slot): string {
  return SLOT_WORD[lang][slot];
}

/** "tomorrow (Tuesday, 29 Dec)" in the customer's language. The explicit date removes any doubt. */
export function dateLabel(lang: Lang, iso: string, now: Date): string {
  const [, m, d] = iso.split('-').map(Number);
  const abs = `${WEEKDAY[lang][weekdayOf(iso)]}, ${d} ${MONTH[lang][m - 1]}`;
  const rel = RELATIVE[lang][daysBetween(istToday(now), iso)];
  return rel ? `${rel} (${abs})` : abs;
}

const OR: Record<Lang, string> = { en: ' or ', hinglish: ' ya ', hi: ' या ', ta: ' அல்லது ' };
/** "today, tomorrow or Wednesday": the days that can still be booked for this time of day. On a Saturday it skips to Monday. */
export function openDays(lang: Lang, slot: Slot, now: Date, not: string[] = []): string {
  const names = bookable(now)
    .filter((d) => d.slots.includes(slot) && !not.includes(d.date))
    .slice(0, 3)
    .map(({ date }) => RELATIVE[lang][daysBetween(istToday(now), date)] ?? WEEKDAY[lang][weekdayOf(date)]);
  return names.length > 1 ? names.slice(0, -1).join(', ') + OR[lang] + names.at(-1) : (names[0] ?? '');
}
const SLOTS: Slot[] = ['morning', 'afternoon', 'evening'];
/** The times still open on that day, without those they have spoken against. */
export function slotsLeft(date: string, now: Date, not: Slot[] = []): Slot[] {
  const open = SLOTS.filter((s) => !not.includes(s) && !checkDate(date, s, now));
  return open.length ? open : SLOTS;
}
/** "afternoon or evening", for the question. */
export function openSlots(lang: Lang, date: string, now: Date, not?: Slot[]): string {
  const words = slotsLeft(date, now, not).map((s) => SLOT_WORD[lang][s]);
  return words.length > 1 ? words.slice(0, -1).join(', ') + OR[lang] + words.at(-1) : words[0];
}
/** The last day the TMS will take. */
export const lastDay = (lang: Lang, now: Date): string => dateLabel(lang, bookable(now).at(-1)?.date ?? istToday(now), now);

/** Indian digit grouping: 1,299 and 1,25,000. */
export const rupees = (n: number): string => n.toLocaleString('en-IN');

const AGO: Record<Lang, (daysAgo: number, date: string) => string> = {
  en: (n, d) => ['today', 'yesterday'][n] ?? `on ${d}`,
  hinglish: (n, d) => ['aaj', 'kal'][n] ?? `${d} ko`,
  hi: (n, d) => ['आज', 'कल'][n] ?? `${d} को`,
  ta: (n, d) => ['இன்று', 'நேற்று'][n] ?? `${d} அன்று`,
};
/** When our courier was there: "today", "yesterday" or "on 13 Dec". Empty when the TMS gave no usable time. */
export function attemptLabel(lang: Lang, attemptedAt: string, now: Date): string {
  const at = new Date(attemptedAt);
  if (Number.isNaN(at.getTime())) return '';
  const iso = istToday(at);
  const ago = daysBetween(iso, istToday(now));
  if (ago < 0) return '';
  const [, m, d] = iso.split('-').map(Number);
  return AGO[lang](ago, `${d} ${MONTH[lang][m - 1]}`);
}
