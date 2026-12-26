// The house line in parts: what each number in it counts, and how a piece that comes later joins it or corrects it.
// address.ts reads a message. This file knows what to do with it when we already hold a part of the address.
import {
  FINDABLE,
  HOUSE_NUMBER,
  isDoorWord,
  isGeneric,
  isNoteWord,
  isParticle,
  isPlaceWord,
  isTalkWord,
  isWhereWord,
  MEETING_POINT,
  ORDINALS,
  unitOf,
} from './addressWords.ts';

export const words = (s: string) => s.split(/\s+/).filter(Boolean);
export const clean = (s: string) => s.replace(/^[\s,.:;\-–—]+|[\s,.:;।\-–—]+$/g, '').trim();
export const hasPlaceWord = (s: string) => words(s).some(isPlaceWord);
export const hasNumber = (s: string) => /\d/.test(s);

/** "Metro station Uttam Nagar West", but not "Temple Road". */
const HAS_FINDABLE = new RegExp(
  `(?<![\\p{L}\\p{M}])${FINDABLE}(?![\\p{L}\\p{M}]|\\s+(?:road|rd|street|st|lane|marg|gali|theru|रोड|मार्ग|गली|தெரு|வீதி|சாலை|ரோடு)(?![\\p{L}\\p{M}]))`,
  'iu',
);

/** "Tower C", "ब्लॉक सी". */
export const LETTER = /^(?:\p{L}|बी|सी|डी|एफ|जी|एच|आई|जे|एल|एम|एन|पी|பி|சி|டி|எஃப்)$/u;

type Part = { unit: number; id: string; said: string; at: number };

/** "32ங்க" is a polite 32. */
export const plainNumbers = (s: string): string => s.replace(/(?<=\d)(?:லங்க|தாங்க|ங்க)(?![\p{L}\p{M}])/gu, '');

/** Door words and units stand apart from their number: "H.No.45" -> "H.No. 45". */
const spaced = (line: string) =>
  line.replace(/(?<![\p{L}\p{M}\d])([\p{L}\p{M}.]{2,})[-.]?(?=\d)/gu, (all, w: string) => (unitOf(w) >= 0 || isDoorWord(w) ? `${w} ` : all));

/** The numbered parts of a house line, each with what it counts: "Flat 302, 2nd floor, Tower C" -> house 302, floor 2, tower C. */
function partsIn(line: string): Part[] {
  const w = words(spaced(line));
  return w.flatMap((x, at): Part[] => {
    const said = clean(x);
    const id = said.toLowerCase();
    const next = /,$/.test(x) ? -1 : unitOf(w[at + 1] ?? '');
    const nth = ORDINALS[id] ?? /^(\d+)(?:st|nd|rd|th|वीं|वां|वा|வது|ஆவது)$/iu.exec(id)?.[1];
    let i = at - 1;
    while (i > 0 && /^(?:no|number|is|hai|नंबर|नं|எண்|நம்பர்)\.?$/iu.test(w[i])) i--;
    const taken = /^\p{L}\p{M}*$/u.test(w[i - 1] ?? ''); // "E block 1290", "A wing 1103": the letter is the block, the number is the house
    const before = i >= 0 && !/,$/.test(w[i]) && !taken ? unitOf(w[i]) : HOUSE_NUMBER;
    if (nth) return Math.max(next, before) >= 0 ? [{ unit: next >= 0 ? next : before, id: nth, said, at }] : []; // "2nd floor", "floor is 2nd"
    if (hasNumber(id)) return [{ unit: /^\d+$/.test(id) && /^(?:feet|ft|फीट|फुट)/i.test(w[at + 1] ?? '') ? next : before, id, said, at }];
    return LETTER.test(id) && Math.max(before, next) >= 0 ? [{ unit: Math.max(before, next), id, said, at }] : []; // "Tower C", "B wing"
  });
}
const hasHouse = (s: string) => partsIn(s).some((p) => p.unit === HOUSE_NUMBER);
export const isFiller = (w: string) =>
  hasNumber(w) || /^\p{L}\p{M}*[,.]?$/u.test(w) || unitOf(w) >= 0 || isDoorWord(w) || isParticle(w) || clean(w).toLowerCase() in ORDINALS;
/** "Flat 302", "gali no 5", "2nd floor": numbers and units, and no name. */
export const isBare = (s: string) => words(s).every(isFiller);
/** A bare part that can only be a piece of a house line. A lone "44" may be anything. */
export const isHousePart = (s: string): boolean =>
  isBare(s) &&
  (/^\d+\s(?:[a-g]|ए|बी|सी|डी|ई|एफ|ஏ|பி|சி|டி)$/iu.test(s) ||
    partsIn(s).some((p) => p.unit !== HOUSE_NUMBER || /\D/.test(p.id) || /^\d{3,4}$/.test(p.id) || words(spaced(s)).some(isDoorWord)));

/**
 * "Shop 77, Big Bazaar Street", "Flat 202, Ganga Apartment, Aliganj": a door, and with it or behind it the street, or two names.
 * A courier could find it. "29, 200 people in the hall" has neither.
 */
export function canBeFound(line: string): boolean {
  const segs = line.split(/,\s*/);
  const door = segs.findIndex(hasDoor);
  const names = segs.slice(door + 1).filter((seg) => !hasNumber(seg));
  return door >= 0 && (segs.slice(door).some((seg) => words(seg).some(isWhereWord)) || (names.length > 1 && names.some(hasPlaceWord)));
}

/** "Evening Star Apartments", "Shaniwar Peth": a building or an area with the word for a time in its name. */
export function namesABuilding(s: string): boolean {
  const w = words(clean(s));
  const last = w[w.length - 1] ?? '';
  return (
    w.length > 1 &&
    w.length < 6 &&
    isPlaceWord(last) &&
    !isDoorWord(last) &&
    !isGeneric(last) &&
    !w.some((x) => isTalkWord(x) || isNoteWord(x) || isDoorWord(x) || isParticle(x))
  );
}

/** "Plot 9, Lane 4, Shivaji Colony": the door of a house of its own, so with a landmark and a pincode it is a whole address. */
export const hasDoor = (s: string): boolean => partsIn(s).some((p) => p.unit === HOUSE_NUMBER || p.unit === PLOT);
const PLOT = unitOf('plot');

/**
 * The house line so far and the piece that came now. A new part is added, the house number in front. The same part
 * again ("flat 304" after "flat 302, Shanti Apartment") takes the place of the first, and the rest of the line stays.
 */
export function joinLines(before: string, piece: string): string {
  const isNew = (s: string, line: string) => words(s).some((x) => !isFiller(x) && !line.toLowerCase().includes(clean(x).toLowerCase()));
  // A house number with a new name behind it is another address: "12, Park Street" after "Flat 302, Rose Villa".
  if (hasHouse(before) && hasHouse(piece) && isNew(piece, before)) return piece;
  const segs = piece.split(/,\s*/);
  const holds = (long: string, s: string) => !isBare(s) && long.toLowerCase().includes(s.toLowerCase());
  // "Rose Villa", and then "flat 12B Rose Villa": named once.
  const olds = before.split(/,\s*/).filter((old) => !segs.some((seg) => seg.length > old.length && holds(seg, old)));
  const line = [...olds];
  const front: string[] = [];
  for (const seg of segs) {
    if (olds.some((old) => old.toLowerCase() === seg.toLowerCase() || holds(old, seg)) || (isBare(seg) && !partsIn(seg).length)) continue;
    const now = partsIn(seg);
    const at = line.findIndex((old) => partsIn(old).some((o) => now.some((n) => n.unit === o.unit)));
    if (at < 0) {
      (hasHouse(seg) && !hasHouse(before) ? front : line).push(seg);
      continue;
    }
    // "12 MG Road", and then "flat 101": the 12 is the building in that street, the flat is in it.
    if (isBare(seg) && FLAT.test(seg) && /^\d/.test(line[at]) && !words(line[at]).some(isDoorWord) && words(line[at]).some(isWhereWord)) {
      front.push(seg);
      continue;
    }
    const old = partsIn(line[at]);
    const known = now.every((n) => old.some((o) => o.unit === n.unit));
    const covers = old.every((o) => now.some((n) => n.unit === o.unit));
    const names = isNew(seg, line[at]);
    if (covers && (names || (isBare(line[at]) && words(seg).some(isDoorWord)))) line[at] = seg;
    else if (known && !names) line[at] = withNumbers(line[at], old, now);
    else line.push(seg);
  }
  return [...front, ...line].join(', ');
}
const FLAT = /\b(?:flat|apt|apartment)\b|फ़?्?लैट|फ्लैट|பிளாட்|ஃப்ளாட்/iu;
function withNumbers(seg: string, old: Part[], now: Part[]): string {
  const w = words(spaced(seg));
  for (const o of old) {
    const n = now.find((x) => x.unit === o.unit);
    if (n && n.id !== o.id) w[o.at] = w[o.at].replace(o.said, n.said);
  }
  return w.join(' ');
}

/** "60 Feet Road chauraha", "metro station Uttam Nagar West": found without the word "near". */
export const namesALandmark = (s: string): boolean => (MEETING_POINT.test(s) || HAS_FINDABLE.test(s)) && !hasDoor(s);

/**
 * While we wait for a landmark: is this the rest of the house line? "Sai Residency, MG Road" after a bare "flat 302" is.
 * "Gaurav Tower" after "7/142 Malviya Nagar" is a landmark.
 */
export function continuesLine(line1: string, piece: string): boolean {
  if (isHousePart(piece)) return true;
  if (namesALandmark(piece) || !hasPlaceWord(piece)) return false;
  return isBare(line1) || (!words(line1).some(isWhereWord) && words(piece).some(isWhereWord));
}

/** "The street is wrong, it is Bharathidasan Nagar": the street changes, and the door in front of it stays. */
export function otherStreet(line: string, street: string): string {
  const segs = line.split(/,\s*/);
  const old = segs.findIndex((x) => words(x).some(isWhereWord) && !hasDoor(x));
  if (old >= 0) return segs.map((x, i) => (i === old ? street : x)).join(', ');
  const w = words(segs[0]);
  return `${w.slice(0, w.findIndex(hasNumber) + 1).join(' ')}, ${street}`;
}

const UNIT =
  '(?:flat|house|makan|makaan|plot|door|h\\.?\\s?no|floor|gali|lane|street|road|sector|block|tower|wing|फ्लैट|फ़्लैट|मकान|गली|सेक्टर|பிளாட்|வீட்டு|தெரு)';
const NUMBER = '[\\p{L}]?-?\\d[\\p{L}\\d/-]*';

/**
 * "Flat 204 hai, 402 nahi": swap one number inside the line we just read back. Returns nothing unless it is plain
 * which number is wrong: one number of the message is in the line and one is not, or both name the same unit.
 */
export function fixOneNumber(line1: string, said1: string): string | undefined {
  const text = plainNumbers(said1);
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
