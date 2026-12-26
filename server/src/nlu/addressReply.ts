// Messages about the address: a part we asked for, a correction, a whole new one. Address text never goes to the model,
// so every result here says `noLlm`.
import { type ParsedAddress } from '../types.ts';
import { withoutDayAndSlot } from './dates.ts';
import { besideUs, cuedLandmark, landmarkFromReply } from './landmark.ts';
import { hasName, hasTalk } from './addressPieces.ts';
import { extractPincodeCandidate } from './addressPieces.ts';
import { parseAddress } from './address.ts';
import { NEAR_IN_TAMIL } from './secondThoughts.ts';
import {
  dropsAddress,
  fixAddress,
  houseOf,
  isTheSame,
  namedWrong,
  HOUSE_WORD,
  NO_HOUSE_NUMBER,
  NO_PINCODE,
  SWAPS_NUMBER,
  ONLY_THE_PIN,
  ONLY_THE_PIN_CHANGED,
  THE_PIN_IS_RIGHT,
} from './addressFix.ts';
import {
  canBeFound,
  continuesLine,
  fixOneNumber,
  hasDoor,
  isBare,
  isHousePart,
  hasPlaceWord,
  joinLines,
  namesABuilding,
  namesALandmark,
} from './addressLine.ts';
import { cityNamed, ELSEWHERE, MEETING_POINT, NO_LANDMARK, OLD_ADDRESS, REST_SAME, saysNothing } from './addressWords.ts';
import { hasNo, isNo, isYes, startsWithYes } from './confirm.ts';
import { withoutVisit } from './wishes.ts';
import { hasAddressWord, looksLikeAddress, namesAPlace, saysAddress } from './mask.ts';
import { notesIn } from './notes.ts';
import { topicOf, WAS_AWAY } from './talk.ts';
import {
  ADDRESS_IS_FINE,
  A_PINCODE,
  CHANGE,
  CLAUSE,
  CORRECTS_LINE1,
  DELIVERY,
  DONT_KNOW,
  FIX_ADDRESS,
  GOES_ON,
  INSTEAD,
  LANDMARK_CUE,
  LEADS_TO_IT,
  LET_IT_BE,
  MOVED,
  NEGATIVE,
  OPENS_WITH_YES,
  PARTS,
  PAYS,
  PERSON,
  REFUSAL,
  SAYS_WRONG,
  STARTS_LIKE_LINE1,
  WHOLE_ADDRESS,
  WRITE_THIS,
} from './ruleWords.ts';
import { type Reading, type RuleResult } from './reading.ts';

/** "Send it to my office", but not "do not send it to my office". A no in another clause ("nobody is at home") does not count. */
export function goesElsewhere(text: string): boolean {
  const said = text.replace(NOBODY_THERE, ' ');
  const m = ELSEWHERE.exec(said);
  return (
    Boolean(m) && !NOT_THERE.test((said.slice(0, m!.index).split(CLAUSE).pop() ?? '') + m![0] + said.slice(m!.index + m![0].length).split(CLAUSE)[0])
  );
}
const NOBODY_THERE =
  /\b(?:ghar|home) (?:pe|par|me|mein) koi (?:bhi )?(?:nahi+n?|nhi)\b|\bghar (?:pe|par) (?:mat|nahi+n?|nhi) (?:bhej|la)\w*|घर (?:पर|पे|में) कोई (?:भी )?(?:नहीं|नही)/giu;
/** "C/o Ramesh Stores, Station Road": with no number in it, a courier can still ask for them. */
const CARE_OF = /^\W*(?:c\/o|care of)\s+\p{L}/iu;
export const NOT_THERE =
  /அதுக்கப்[பு]\S*|அதுக்கு (?:அப்புறம்|அப்பறம்|பிறகு|மேல)|\b(?:not|don'?t|dont|never|mat|na|nahi+n?|nhi|vendam|venam)\b|मत|नहीं|வேண்டாம்|வேணாம்|ாதீ/i;

/** "Tell the boy", "लड़के को बता देना": for the courier, and no place. */
const TELLS_HIM =
  /\b(?:tell|ask|inform) (?:the |your |ur |that )?(?:delivery )?(?:boy|guy|man|rider|driver|courier|him|person)\b|\b(?:ladk[ae]|boy|rider|driver|courier|delivery wal[ae]|usko|unko) ?(?:ko |se )?(?:bh?i |zaroor |jarur )?(?:bol|bata|keh)\w*(?: (?:do|dena|dijiye\w*))?|(?:लड़क|लड़क|राइडर|बॉय|ड्राइवर|कूरियर|उस|उन)\S* ?(?:को |से )?(?:भी |ज़रूर |जरूर )?(?:बता|बोल|कह)\S*(?: (?:दो|देना|दीजि\S*))?|(?:பையன்|பாய்|ரைடர்|டிரைவர்|ஆள்|அவர்)\S*(?: ?கிட்ட)? சொல்\S*|\b(?:paiyan|boy|rider)\w*(?: ?kitt?a)? sol\w*/iu;
/** The message without what is said beside the place: a word for the courier, a question about him. "226010 या 226016" is one pincode. */
function onlyPlaces(text: string): string {
  const parts = text.replace(/(?<!\d)(\d{6})\s+(?:या|ya|or|illa\w*|அல்லது|இல்ல\S*)\s+\d{6}(?!\d)/giu, '$1').split(/(?<=[.!?？।\n])\s+|(?<=,)\s+/);
  const aside = (p: string) =>
    !/\d/.test(p) &&
    (TELLS_HIM.test(p)
      ? !LANDMARK_CUE.test(p.replace(TELLS_HIM, ' ')) && !namesAPlace(p.replace(TELLS_HIM, ' '))
      : (/[?？]\s*$/.test(p) || notesIn(p).some((n) => n !== 'receiver' && n !== 'new_number')) &&
        ['rider', 'status', 'note'].includes(topicOf(p.toLowerCase()) ?? ''));
  return parts.filter((p) => !aside(p)).join(' ');
}

/** The address parts in a message. A stray "my" or "no" next to a pincode is not a house. */
function addressIn(text: string): ParsedAddress {
  const a = parseAddress(onlyPlaces(OLD_ADDRESS.test(text) ? text.replace(NEW_ONE, '') : text));
  if (a.landmark && ONLY_A_PART.test(a.landmark)) delete a.landmark;
  if (a.line1 && !namesAPlace(a.line1) && !isHousePart(a.line1) && !(a.landmark && (a.pincode || a.pincodeCandidate))) delete a.line1;
  // A landmark this long, with a number in it, has the house in it. Ask for the house: never fall back to the one on the order.
  if (!a.line1 && a.landmark && /\d/.test(a.landmark) && a.landmark.split(/\s+/).length > 5) a.wrong = 'line1';
  if (!a.line1 && !a.landmark && !a.pincode && !a.pincodeCandidate && CORRECTS_LINE1.test(text) && namesAPlace(text)) a.wrong = 'line1';
  // "7 nahi 17 hai. H.No 45, gali no 17": the 17 of the correction stands in the line already.
  if (a.line1) a.line1 = a.line1.replace(/^(\d{1,4}),\s*(?=.*\b\1\b)/u, '');
  if (MOVED.test(text) || goesElsewhere(text) || OLD_ADDRESS.test(text)) a.moved = true;
  if (a.pincode && !a.line1 && !a.landmark && !a.moved && (REST_SAME.test(text) || ONLY_THE_PIN.test(text) || isTheSame(text))) a.rest = true;
  return a;
}

/** "Cancel that, the old address is fine": the change, and not the order. */
const FORGET_THAT = /\b(?:cancel|forget|leave|drop|scrap|ignore) (?:that|it|this)\b|\bnever ?mind\b/giu;
/** "That's my old address. New one is 8 Karve Road": the address begins behind this. */
const NEW_ONE =
  /^.*\b(?:the |my )?(?:new|current|correct|right|actual|naya|nay[ai]|sahi) (?:wal[aei] )?(?:one|address|addr|pata|ghar)(?: (?:is|hai|ye hai|to|=))?\s*[:\-]?\s*|^.*(?:नया|नये|नए|सही) (?:वाला )?(?:पता|एड्रेस|घर)(?: (?:है|ये है|यह है))?\s*[:\-]?\s*|^.*புது\S* (?:முகவரி|அட்ரஸ்|வீடு)\s*[:\-]?\s*/isu;
/** "The pincode", said of the pincode, is no landmark. */
const ONLY_A_PART = /^(?:(?:the|my|your|and|both|all)\s+)*(?:pin ?code|address|house(?: number| no)?|details?|पिनकोड|पता|பின்கோடு|முகவரி|அட்ரஸ்)$/iu;

/** What the chat holds of the address so far, and what this message does to it. */
export function placeOf(m: Reading) {
  const { text, s, echoed, make, promise, abuse, day, slot, refuse, news, c } = m;
  // 3. We asked for one address part and this is the answer to that question.
  const known = c.pending?.action === 'address' ? c.pending : undefined;
  const awaiting = known?.awaiting;
  const line = known?.line1;
  // "Makan no 27", then "gali no 4 subhash colony": pieces of one house line. After "we moved" a new line begins.
  // So does "full address: Plot 9, Lane 4, ...", and a line with a door, a landmark and a pincode in one message.
  const give = (a: ParsedAddress): RuleResult => {
    const several = a.line1 && (a.line1.includes(',') || a.line1.split(' ').length > 4);
    const all = a.line1 && a.landmark && (a.pincode || a.pincodeCandidate);
    const whole = a.moved || (WHOLE_ADDRESS.test(s) && (several || all)) || (several && all && (known?.landmark || hasDoor(a.line1!)));
    // "Kothrud" for "which landmark?", and then "near Vanaz metro": the first was the area.
    if (line && known?.lone && a.landmark && !a.line1 && !whole && !INSTEAD.test(s) && !hasNo(text))
      return make('address', true, { address: { ...a, line1: joinLines(line, known.landmark!) } }, true);
    return make('address', true, { address: line && a.line1 && !whole ? { ...a, line1: joinLines(line, a.line1) } : a }, true);
  };
  const aboutAddress = c.reason === 'ADDRESS_ISSUE' || Boolean(known) || news;
  // "Don't change the address", "address wahi hai": what we had collected goes, the day they named stays, and only the day is open.
  // "முகவரி மாத்த வேண்டாம்" has the word of a refusal in it, so that is looked for in what else they say.
  const given = Boolean(line || known?.landmark || known?.pincode);
  // After a read-back "the address is the same" may mean the one we read. Where the address was never the problem it means the order's.
  const readBack = echoed?.action === 'address' && (c.reason === 'ADDRESS_ISSUE' || startsWithYes(text));
  // "Baki address same hai", once a new pincode is known: the rest of the order's address stands, and the pincode is still the new one.
  const restStands = Boolean(known?.pincode && !line) && (REST_SAME.test(text) || isTheSame(text));
  const leave = promise || abuse || restStands ? undefined : dropsAddress(text, readBack ? 'read back' : given ? 'a part' : 'nothing');
  // While we ask for an address, "रहने दो, पता वही ठीक है" lets go of the change and not of the parcel.
  const besides = (known ? leave?.rest.replace(LET_IT_BE, ' ').replace(FORGET_THAT, ' ') : leave?.rest) ?? '';
  const drops = leave && !(refuse && REFUSAL.test(besides.toLowerCase())) ? leave.what : undefined;
  /** Back to what was open: the time they named now or before, or the question for it. */
  const orderStands = (): RuleResult => {
    const also = known?.also;
    return make(
      'reschedule',
      true,
      {
        day: day ?? (also?.date ? { kind: 'date', iso: also.date } : undefined),
        slot: slot ?? also?.slot,
        ...(known ? { instead: true as const } : {}),
      },
      true,
    );
  };
  return { known, awaiting, line, give, aboutAddress, given, drops, orderStands };
}
export type Place = ReturnType<typeof placeOf>;

/** "Looks good except the landmark". */
const EXCEPT = /\b(?:except|apart from|other than|all but|everything but|ke alawa|(?:ko )?chh?od ?(?:ke|kar))\b|को छोड़ ?कर|के अलावा|தவிர/iu;
/** Step 3a: the change is called off, or one piece of it is wrong, missing or not there at all. */
export function changesAPiece(m: Reading, a: Place): RuleResult | undefined {
  const { text, s, words, isQuestion, echoed, make, promise, abuse, prepaid, day, slot, refuse, reschedule, c } = m;
  const { known, awaiting, give, aboutAddress, drops, orderStands } = a;
  if (drops === 'none' && c.reason === 'ADDRESS_ISSUE') return make('address', true, { address: {}, instead: true }, true);
  if (drops && prepaid) return make('prepaid', true, { day, slot }, true);
  if (drops) return orderStands();
  // "Its 203 not 302. near nift college", "4th floor missing": one piece changes, and the rest of the address stands.
  const another = OLD_ADDRESS.test(text) && addressIn(text).line1; // "that's my old address, new one is 8 Karve Road"
  // "There is no house number", also as the first thing they say.
  const held = known ?? (aboutAddress && NO_HOUSE_NUMBER.test(text) ? {} : undefined);
  // "Correct, only the pincode was wrong": the rest of the order's address stands, and the new pincode is known.
  if (known?.pincode && !refuse && !/\d/.test(s) && (ONLY_THE_PIN_CHANGED.test(text) || THE_PIN_IS_RIGHT.test(text)))
    return make('address', true, { address: { rest: true } }, true);
  const fixed = held && !another && !promise && !abuse && !refuse && !prepaid ? fixAddress(held, text) : undefined;
  if (fixed) return make('address', true, { address: fixed }, true);
  // "There is no landmark here", "kuch nahi hai paas me", and "rest all same" when asked for one: the address goes without.
  if (
    aboutAddress &&
    !promise &&
    !abuse &&
    !refuse &&
    !isQuestion &&
    (NO_LANDMARK.test(text) ||
      (awaiting === 'landmark' && !/\d/.test(s) && (saysNothing(words) || (REST_SAME.test(text) && !parseAddress(text).line1))))
  ) {
    const { line1, landmark, pincode, pincodeCandidate, moved } = addressIn(text);
    return give({
      line1: line1 && (/\d/.test(line1) || isHousePart(line1)) ? line1 : undefined,
      pincode,
      pincodeCandidate,
      moved,
      ...(landmark ? { landmark } : { noLandmark: true }),
    });
  }
  // "Pincode theriyala", "I don't know the pincode": the address step says where it is written, and the second time a person helps.
  if (aboutAddress && NO_PINCODE.test(text) && !/\d{6}/.test(s) && !promise && !abuse && !refuse)
    return make('address', true, { address: { wrong: 'pincode' } }, true);
  // "Mera flat number 502 hai, 205 nahi", where nobody asked about the address
  if (!known && !abuse && !refuse && !promise && SWAPS_NUMBER.test(text)) {
    const { line1 } = addressIn(text);
    if (line1 && isHousePart(line1) && (aboutAddress || HOUSE_WORD.test(text))) return make('address', true, { address: { line1 } }, true);
  }
  // "House number is wrong": ask for that part, and stop trusting the one on the order.
  const named = /\d/.test(s) ? undefined : PARTS.find(([, re]) => re.test(s))?.[0];
  const wrong = SAYS_WRONG.test(s) || EXCEPT.test(s) || (named !== 'line1' && CHANGE.test(s)) ? named : namedWrong(text);
  if (aboutAddress && wrong && !promise && !abuse && !refuse) {
    const right = text
      .split(CLAUSE)
      .filter((x) => x.trim() && !SAYS_WRONG.test(x) && !EXCEPT.test(x) && !CHANGE.test(x) && !hasNo(x))
      .join(', ')
      .trim();
    const value = right.replace(WRITE_THIS, '').trim();
    // "Wrong in the pincode only, rest is ok"
    const onlyThePin = wrong === 'pincode' && (ONLY_THE_PIN.test(text) || REST_SAME.test(text));
    const given =
      wrong !== 'pincode' &&
      value &&
      !isQuestion &&
      !isNo(value) &&
      !OPENS_WITH_YES.test(value) &&
      (value !== right || namesAPlace(value) || (wrong === 'landmark' && !hasTalk(withoutDayAndSlot(value)) && withoutDayAndSlot(value) === value));
    return make(
      'address',
      true,
      {
        address: given
          ? { wrong, [wrong]: wrong === 'landmark' ? landmarkFromReply(value) : value }
          : { wrong, ...(onlyThePin ? { rest: true as const } : {}) },
      },
      true,
    );
  }
  // "Flat 204 hai, 402 nahi", after we read the address back: one number to swap, the rest stands.
  if (echoed?.action === 'address' && !reschedule && !refuse) {
    // "Nahi b 23", for "b 22 Laxmi Nagar"
    const block = /^\W*(?:no+|nahi+n?|nhi|नहीं|இல்ல)\W+([a-z]) ?(\d{1,4})\W*$/iu.exec(text);
    const same = block && new RegExp(`(?<![\\p{L}\\p{N}])${block[1]}([ -]?)\\d{1,4}(?!\\d)`, 'iu').exec(echoed.line1 ?? '');
    const fixed = same ? echoed.line1!.replace(same[0], block[1] + same[1] + block[2]) : fixOneNumber(echoed.line1 ?? '', text);
    if (fixed) return make('address', true, { address: { line1: fixed } }, true);
  }

  return undefined;
}

const NUMBERED_STREET = /^\W*\d{1,3}(?:st|nd|rd|th) (?:main|cross|street|avenue|block|stage|phase)\b/i;

/** Step 3b: we asked for one part, and this is the answer to that question. */
export function answersOurQuestion(m: Reading, a: Place): RuleResult | undefined {
  const { text, s, words, isQuestion, make, promise, topic, abuse, prepaid, day, slot, refuse, reschedule, c } = m;
  const { known, awaiting, line, give } = a;
  if (!awaiting || abuse) return undefined;
  /** "Nr Hiranandani hospital. Can he call me at the gate?": the answer, whatever else they ask beside it. */
  const near = awaiting === 'landmark' && !refuse && !promise ? cuedLandmark(text) : '';
  // "411048." "Which house?" "The rest is the same": the house and the landmark of the order stand.
  if (awaiting !== 'pincode' && !line && known?.pincode && (REST_SAME.test(text) || isTheSame(text)) && !/\d/.test(s))
    return make('address', true, { address: { rest: true } }, true);
  // "Yes, that is right", said while we still wait for a part: ask for it again, do not store the sentence.
  if (isYes(text, c.pending)) return make('yes', true, {}, true);
  // "Don't know.. maybe say Phoenix Mall" is an answer.
  const guess = awaiting === 'landmark' && !refuse ? landmarkFromReply(onlyPlaces(text)) : '';
  if (
    DONT_KNOW.test(s) &&
    !(namesALandmark(guess) && hasName(guess)) &&
    !A_PINCODE.test(s) &&
    !(awaiting === 'pincode' && parseAddress(text).pincode) &&
    !/\d/.test(parseAddress(text).line1 ?? '')
  ) {
    if (awaiting !== 'landmark' || words.length > 6) return make('unclear', true, {}, true);
    // "I do not know" a landmark: ask once more, then go on without one.
    return make('address', true, { address: known?.wrong?.includes('landmark') ? { noLandmark: true } : { wrong: 'landmark' } }, true);
  }
  // "Ek minute", "who is this?": answered, never stored as the missing part. An apology may open a real answer ("sorry, SBI ATM").
  // A wish for a discount or for a person is no small talk: step 4 has the answer.
  if (
    topic &&
    !near &&
    !['missed', 'upset', 'product'].includes(topic) &&
    !promise &&
    !PERSON.test(s) &&
    !/\d/.test(s) &&
    !LANDMARK_CUE.test(s) &&
    !hasAddressWord(text)
  )
    return make('talk', true, { topic }, true);
  const parts = addressIn(text);
  const pin = parts.pincode ?? parts.pincodeCandidate;
  if (parts.moved && !pin && !parts.line1 && !parts.landmark && !refuse && !prepaid) return make('address', true, { address: { moved: true } }, true);
  // "Oops, one 8 extra. 411048": the house line is there already, and this is talk about the pincode.
  if (pin && awaiting === 'pincode' && c.pending?.action === 'address' && c.pending.line1 && !hasAddressWord(text))
    return make('address', true, { address: { ...parts, line1: undefined, landmark: undefined } }, true);
  if (awaiting === 'pincode' && !pin && parts.line1 && !parts.landmark && namesALandmark(parts.line1))
    return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
  // "8th main Koramangala", when we ask for the landmark: a numbered street belongs to the house line.
  if (line && awaiting === 'landmark' && !pin && NUMBERED_STREET.test(s) && !near && !namesALandmark(text) && !isQuestion && !refuse)
    return give({ line1: text.trim().replace(/[.।\s]+$/, '') });
  // "Flat 302" first, and "Sai Residency, MG Road" while we ask for the landmark or the pincode: the rest of the house line.
  if (
    !pin &&
    line &&
    parts.line1 &&
    !parts.landmark &&
    !isQuestion &&
    !refuse &&
    (GOES_ON.test(s) || (awaiting === 'pincode' ? hasAddressWord(text) && !hasTalk(text) : !PARTS[1][1].test(s) && continuesLine(line, parts.line1)))
  )
    return give(parts);
  // A pincode is a pincode whatever we asked for: "sorry, 201301 hai" corrects it, it is not a landmark.
  if (pin && (awaiting !== 'pincode' || parts.line1 || parts.landmark)) {
    if (awaiting === 'landmark' && !parts.landmark && parts.line1 && !(line && continuesLine(line, parts.line1)))
      return give({ ...parts, line1: undefined, landmark: parts.line1 });
    return give(parts);
  }
  // "The house number is wrong", and then "18": the new number goes into the line they had given.
  if (awaiting === 'line1' && known?.oldLine && /\d/.test(s) && isBare(text))
    return make('address', true, { address: { line1: joinLines(known.oldLine, text) } }, true);
  // "Landmark is Hotel Radiant" is a landmark, also when we asked for the house number.
  if (awaiting === 'line1' && parts.landmark && !isQuestion && !refuse && !reschedule)
    return make('address', true, { address: { ...parts, line1: parts.line1 ?? parseAddress(text).line1 } }, true);
  if (!(awaiting === 'landmark' && MEETING_POINT.test(s)) && hasAddressWord(text) && /\d/.test(text) && (parts.line1 || parts.landmark))
    return give(parts);
  if (awaiting === 'pincode') {
    const cand = extractPincodeCandidate(text);
    if (cand) return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
  } else {
    // Place names contain day, slot and payment words: "Shaniwar Wada", "Sharma Online Cafe".
    const cued = Boolean(near) || (awaiting === 'landmark' && LANDMARK_CUE.test(s) && !/[?？]\s*$/.test(s));
    // The "who" (யார்) in the name of a Pillaiyar temple asks nothing.
    const asks =
      promise ||
      refuse ||
      (isQuestion && !/பிள்ளையார்[^?？]*$/.test(s)) ||
      (prepaid && PAYS.test(s)) ||
      (reschedule && (DELIVERY.test(s) || Boolean(day && slot)));
    const part =
      near || awaiting === 'landmark'
        ? near || landmarkFromReply(onlyPlaces(text))
        : (parts.line1 ?? (hasTalk(text) && !/\d/.test(s) ? '' : text.trim().replace(/[.।\s]+$/, '')));
    if (
      part &&
      (cued || (!asks && words.length > 0 && !isNo(text) && !(OPENS_WITH_YES.test(text) && !namesAPlace(text) && hasTalk(text.split(CLAUSE).pop()!))))
    ) {
      const lone = awaiting === 'landmark' && !cued && !namesALandmark(part) && !hasTalk(text);
      return make('address', true, { address: { [awaiting]: part, ...(lone ? { lone } : {}) } }, true);
    }
  }

  return undefined;
}

/** Step 5: an address, or a part of one, whatever we asked. */
export function givesAnAddress(m: Reading, a: Place): RuleResult | undefined {
  const { text, s, isQuestion, echoed, make, abuse, prepaid, day, slot, refuse, anySlot, reschedule, c } = m;
  const { give, aboutAddress, given, orderStands } = a;
  // 5. An address, or a part of one. A house line with a landmark or a pincode is one whatever the words in it.
  const parts = addressIn(text);
  const complete = Boolean(
    parts.line1 && /\d/.test(parts.line1) && (parts.landmark || parts.pincode || parts.pincodeCandidate || hasAddressWord(parts.line1)),
  );
  const onlyPin = c.pending?.action === 'address' && /^\d{6}$/.test(text.replace(/[\s.-]/g, '')); // "302 001", in the middle of an address
  // Where the address was never the problem, "the bell of flat 12 is broken" and "29, 200 people in the hall" are talk. There they
  // have to speak about the address, or send one that a courier could find.
  const findable =
    parts.line1 && (parts.pincode || parts.pincodeCandidate || (parts.landmark && hasPlaceWord(parts.line1)) || canBeFound(parts.line1));
  if (CARE_OF.test(text) && c.reason === 'ADDRESS_ISSUE' && !refuse && !abuse)
    return make('address', true, { address: { ...parts, line1: parts.line1 ?? text.trim() } }, true);
  // "Sharma ji ka makan, Boring Road, Patna": no number in it, and still what a courier asks for.
  if (c.reason === 'ADDRESS_ISSUE' && !refuse && !abuse && !isQuestion && !day && !slot && parts.line1 && hasPlaceWord(parts.line1) && houseOf(text))
    return give(parts);
  const meansAddress = aboutAddress || parts.moved || findable || saysAddress(text);
  if (meansAddress && (complete || onlyPin || (looksLikeAddress(text) && !DONT_KNOW.test(s) && !(WAS_AWAY.test(s) && !/\d/.test(s))))) {
    // "I will be at the house after 5 tomorrow" is about the time, not about the house.
    const onlyLine1 = !parts.landmark && !parts.pincode && !parts.pincodeCandidate;
    // "Flat 203, Sai Krupa Apartment, 17th cross. And come tomorrow afternoon" is both: the time goes along.
    const wholeLine = parts.moved || Boolean(parts.line1?.includes(',') && hasDoor(parts.line1) && hasAddressWord(parts.line1));
    if (onlyLine1 && !wholeLine && day && slot) return make('reschedule', true, { day, slot }, true);
    // "60 Feet Road chauraha", after we read the address back: another landmark, not another house.
    if (echoed?.action === 'address' && onlyLine1 && parts.line1 && namesALandmark(parts.line1))
      return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
    if (!onlyLine1 || parts.line1 || (parts.wrong && c.pending?.action === 'address')) return give(parts);
    // Only the word "address". Either it is fine, and what is left to settle is the day, or it is the thing to fix.
    if (!refuse && !prepaid && !abuse && !parts.moved) {
      // "My address is wrong": then the old line is not to be trusted, and the next message is the new one.
      if (SAYS_WRONG.test(s) && !hasNo(s) && !PARTS.some(([, re]) => re.test(s))) return make('address', true, { address: { moved: true } }, true);
      if (FIX_ADDRESS.test(s)) return make('address', true, { address: {} }, true);
      if (ADDRESS_IS_FINE.test(s) && !NEGATIVE.test(s) && !given) return orderStands();
      if (reschedule) return make('reschedule', true, { day, slot, anySlot }, true);
      if (!isQuestion) return make('address', true, { address: {} }, true);
    }
  }

  return undefined;
}

/**
 * "Opposite the water tank, tomorrow evening", "shiv mandir kal subah": the courier did not find the house, and here is what it stands
 * near. The day goes along (reading.ts), so both are read back. Without this only the day would be booked, for the same address.
 */
export function landmarkAndVisit(m: Reading, a: Place): RuleResult | undefined {
  const { text, isQuestion, abuse, prepaid, day, slot, refuse, echoed, c } = m;
  if (c.reason !== 'ADDRESS_ISSUE' || echoed || !(day || slot) || isQuestion || abuse || prepaid || refuse) return undefined;
  const rest = withoutVisit(onlyPlaces(text));
  if (
    !rest ||
    /\d/.test(rest) ||
    hasNo(rest) ||
    WILL_BE.test(rest) ||
    !(LANDMARK_CUE.test(rest) || cuedLandmark(rest) || (namesALandmark(rest) && !hasTalk(rest)))
  )
    return undefined;
  const landmark = landmarkFromReply(rest);
  return namesALandmark(landmark) || ((LANDMARK_CUE.test(rest) || cuedLandmark(rest)) && hasName(landmark)) ? a.give({ landmark }) : undefined;
}
/** Where they will be at some time is not where they live. */
const WILL_BE = /\b(?:will be|i'?ll be|rahung[ai]|hou?ng[ai]|irup+en)\b|(?:रहूँगा|रहूंगा|रहूँगी|रहूंगी|होऊँगा|होऊंगा)|இருப்பேன்/iu;

/** Step 5b: on a failed address, a bare pincode, landmark or house line answers our first question. */
const AREA_NAME =
  /(?:nagar|puram|pura|colony|vihar|ganj|enclave|layout|pet|pettai|palya|pally|halli|palli|kkam|bagh|wadi|gaon|kunj|garden|bazar|bazaar|mohalla|yur|vur|cheri|para|sarai|chowki)[\s.,!]*(?:$|\s)|(?:नगर|पुरम|पुर|कॉलोनी|विहार|गंज|एन्क्लेव|लेआउट|बाग|वाड़ी|गांव|गाँव|कुंज|बाज़?ार|मोहल्ला|सराय)(?![\p{L}\p{M}])|(?:நகர்|புரம்|காலனி|பேட்டை|பாக்கம்|மியூர்|ையூர்|வூர்|ஊர்|சேரி|குளம்|பாளையம்)(?![\p{L}\p{M}])/iu;
export function givesABarePart(m: Reading, a: Place): RuleResult | undefined {
  const { text, s, words, isQuestion, make, prepaid, day, slot, refuse, reschedule, c } = m;
  const { line, awaiting, give, aboutAddress } = a;
  const parts = addressIn(text);
  // "Lakshmi Nagar", "gandhipuram coimbatore": the area comes first, and the house number after it.
  if (
    c.reason === 'ADDRESS_ISSUE' &&
    !line &&
    !awaiting &&
    !isQuestion &&
    !refuse &&
    !prepaid &&
    !reschedule &&
    words.length <= 4 &&
    !/\d/.test(s) &&
    !hasNo(s) &&
    !hasTalk(text) &&
    !parts.landmark &&
    (AREA_NAME.test(s) || (cityNamed(text) && words.length > 1))
  )
    return make('address', true, { address: { area: text.replace(/[\s.,!]+$/u, '').trim() } }, true);
  // "D 54", after a "no" to "D 45 Malviya Nagar": the number that was wrong.
  if (c.pending?.action === 'address' && c.pending.dropped?.line1 && /\d/.test(s) && !parts.pincode && !isQuestion && !hasNo(s) && isBare(text))
    return make('address', true, { address: { line1: text.replace(/[\s.,!]+$/u, '').trim() } }, true);
  // 5b. On an address NDR, a bare pincode, landmark or house line is an answer to our opening question.
  if (aboutAddress && !refuse && !(prepaid && PAYS.test(s)) && !(reschedule && (DELIVERY.test(s) || Boolean(day && slot)))) {
    // "A-504" alone is a flat, "Tower D not C" a correction to the line, and "Lakshmi Nagar" after the read-back the rest of it.
    if (
      parts.line1 &&
      !isQuestion &&
      !hasNo(parts.line1.replace(/\bno\b\.?\s*(?=\d)/gi, '')) &&
      (isHousePart(parts.line1) || (line && !hasTalk(text) && continuesLine(line, parts.line1)))
    )
      return give(parts);
    // "It's 12 Palm Avenue, Bandra West", "नंबर 5, लाल बाजार": a number and a name, and nothing else is said.
    if (
      parts.line1 &&
      /\d/.test(parts.line1) &&
      !isQuestion &&
      !hasTalk(text.replace(LEADS_TO_IT, '')) &&
      !hasNo(s.replace(/\bno\b\.?\s*(?=\d)/gi, '')) &&
      !day &&
      !slot &&
      hasName(parts.line1)
    )
      return give(parts);
    if (parts.line1 && (day || slot) && namesABuilding(text)) return give(parts);
    const after = s.split(/\d{6}/)[1] ?? '';
    if (A_PINCODE.test(s) && hasNo(after) && !DONT_KNOW.test(after)) return make('address', true, { address: { wrong: 'pincode' } }, true); // "600042 nahi hai"
    // "600042, I think" is a pincode too: the read-back asks whether it is right.
    if (parts.pincode && parts.landmark && A_PINCODE.test(s)) return give({ landmark: parts.landmark, pincode: parts.pincode });
    if ((/^\D{0,20}\d{3,8}\D{0,10}$/.test(s) && !reschedule) || A_PINCODE.test(s)) {
      const cand = extractPincodeCandidate(text)!;
      return make('address', true, { address: /^[1-9]\d{5}$/.test(cand) ? { pincode: cand } : { pincodeCandidate: cand } }, true);
    }
    if (STARTS_LIKE_LINE1.test(s) && !slot && !isQuestion) return give(parseAddress(text));
    // "No, near HDFC bank", "sorry, near SBI ATM": the word in front does not make it less of a landmark.
    const beside = isQuestion || hasNo(s) || day || slot ? '' : besideUs(text);
    if (beside) return give({ landmark: beside });
    if (NEAR_IN_TAMIL.test(s) && parts.landmark && !parts.line1 && !isQuestion && !hasNo(s) && !hasTalk(parts.landmark))
      return give({ landmark: parts.landmark });
    if (LANDMARK_CUE.test(s.replace(/^\W*(?:no|sorry|oops)\s*[,.]+/, ''))) return give({ landmark: landmarkFromReply(onlyPlaces(text)) });
  }

  return undefined;
}

/** Step 5a: they moved. Whatever went wrong before, the new address is what we need. */
export function hasMoved(m: Reading): RuleResult | undefined {
  const { text, make, abuse, prepaid, day, slot, refuse } = m;
  const parts = addressIn(text);
  if (parts.moved && !refuse && !prepaid && !abuse && (!(day && slot) || goesElsewhere(text)))
    return make('address', true, { address: { moved: true }, ...(goesElsewhere(text) ? { day, slot } : {}) }, true);

  return undefined;
}
