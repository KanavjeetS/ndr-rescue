// PII masking for LLM prompts and for the ops console.
// Legal constraint from the client: no customer phone numbers or addresses in third-party AI logs.
//
// Two layers for the LLM:
//   1. maskForLlm() lets through the everyday words of vocabulary.ts and nothing else: no digits, names, handles or places.
//   2. mayLocateSomeone() marks messages that could say where a person is. Those are never sent
//      to the LLM at all; the address is parsed locally by address.ts.
// maskChat() is for the console: the customer's name, addresses, numbers, e-mail and UPI ids stay hidden until somebody asks
// for them. Where a message may hold a place, only the everyday words stay readable. Elsewhere all words do, so a name in
// the middle of such a message ("my brother Suresh") is shown.

import { landmarkFromReply } from './landmark.ts';
import { parseAddress } from './address.ts';
import { TIMES } from './addressPieces.ts';
import { hasPlaceWord } from './addressLine.ts';
import { withoutNeighbour } from './addressWords.ts';
import type { ParsedAddress } from '../types.ts';
import { tidy, wordsOf } from './tidy.ts';
import { DESK_WORDS, VOCABULARY } from './vocabulary.ts';
import { withoutDayAndSlot } from './dates.ts';

const PLACE_WORDS =
  /\b(flat|house|plot|h\.?\s?no|door\s?no|street|road|nagar|colony|apartments?|apts?|society|sector|lane|cross|floor|block|towers?|building|bldg|villas?|heights|residency|enclave|layout|chowk|marg|vihar|puram|bhavan|niwas|gali|mohalla|makaan|makan|rooms?|hostel|chawl|kholi|theru|salai|gramam|kiramam)\b|मकान|गली|मोहल्ला|फ्लैट|फ़्लैट|प्लॉट|नगर|कॉलोनी|विहार|सोसाइटी|सेक्टर|अपार्टमेंट|मंज़िल|मंजिल|बिल्डिंग|टावर|रोड|मार्ग|चौक|रूम|हॉस्टल|क्वार्टर|कंपाउंड|ग्राम|வீடு|தெரு|வீதி|நகர்|சாலை|அடுக்குமாடி|பிளாட்|மாடி|ரூம்|ரோடு|காலனி|கிராமம்|ஹாஸ்டல்|அபார்ட்மெண்ட்|கதவு ?எண்/i;
const EXPLICIT_ADDRESS =
  /\b(address|pin\s?code|pin|landmark)\b|(?<![\u0900-\u097F])(?<!मुझे )(?<!नहीं |नही )पता(?! (?:नहीं|नही|चल|होता|लग|कर))|[एऐअ]ड्रेस|पिनकोड|पिन कोड|लैंड ?मार्क|லேண்ட் ?மார்க்|முகவரி|விலாசம்|அட்ரஸ்|பின் ?கோடு/i;
/** Ways to say where a place is, or where one lives. */
const LOCATION_WORDS =
  /\b(near|nearby|opposite|opp|behind|beside|next to|in front of|stay(ing)?|liv(e|ing) (at|in|near)|(shifted|moved) to|rehta|rehti|rehte)\b|\bke (paas|pass|saamne|samne|peeche|piche|bagal)\b|के (पास|सामने|पीछे|बगल|नज़दीक|नजदीक)|रहता|रहती|रहते|शिफ्ट|அருகில்|அருகே|எதிரே|எதிரில்|பின்னால்|பக்கத்தில்|வசிக்|\b(give|hand|leave)( it)? (to|with)\b|\b(stores?|shop|kirana|dukaa?n)\b|दुकान|கடை/i;
/** "b-204 shanti kunj": a number and then two words that are no day or time. House lines need no capital letters. */
const HOUSE_THEN_NAME =
  /(?<![\p{L}\d])\p{L}?[-/ ]?\d+\p{L}?(?:[/-]\w+)*[,\s]+(?!(?:baar|times?|days?|din|calls?|missed|rs|rupees?|orders?|attempts?|hours?|ghant[ae]|min\w*|baje|parcels?)\b)[\p{L}\p{M}]{3,}\s+[\p{L}\p{M}]{3,}/iu;

/** True when the text contains a word that only shows up in addresses (flat, sector, pincode, ...). */
export function hasAddressWord(text: string): boolean {
  return PLACE_WORDS.test(text) || EXPLICIT_ADDRESS.test(text);
}

/** "Address", "pincode" or "landmark" itself: they speak about the address, and do not just name a flat. */
export const saysAddress = (text: string): boolean => EXPLICIT_ADDRESS.test(text);

/** "Flat 4", "Rose Villa": a part of an address that a courier could use, unlike "my" or "no". */
export function namesAPlace(text: string): boolean {
  return /\d/.test(text) || PLACE_WORDS.test(text);
}

/** Anything that might say where a person lives stays with us: such a message is never sent to the LLM. */
export function mayLocateSomeone(text: string): boolean {
  return hasAddressWord(text) || LOCATION_WORDS.test(text) || HOUSE_THEN_NAME.test(withoutDayAndSlot(text));
}

/** True when the text carries address content: an address word plus a number, or an explicit address word. */
export function looksLikeAddress(said: string): boolean {
  const text = withoutNeighbour(said);
  if (!hasAddressWord(text)) return /(?<!\d)\d{6}(?!\d)/.test(text) && text.includes(',');
  return /\d/.test(text) || EXPLICIT_ADDRESS.test(text);
}

/** Stands for every word the model may not see. */
export const HIDDEN = '[word]';
/** One token of a message: a handle such as "asha.rao@okaxis", a word ("don't" is one), a digit of any script, or a sign we do not know. */
const TOKEN = /[^\s,;]*@[^\s,;]*|[\p{L}\p{M}]+(?:'\p{L}+)*|\p{N}|[^\s\p{L}\p{M}\p{N}.,;:!?।'"()₹%+/\p{Extended_Pictographic}-]/gu;

/** "R a m e s h": single letters are everyday words ("a", "u"), and in a row they spell a name. */
const SPELLED = /(?<![\p{L}\p{M}\p{N}'])\p{L}\p{M}*(?:[\s._-]+\p{L}\p{M}*(?![\p{L}\p{M}'])){2,}/gu;

/**
 * The only form of customer text the LLM is ever shown. It has to pick an intent, and for that it needs everyday words only:
 * so a word passes when it is in vocabulary.ts and is not the customer's own name. Digits become #, all the rest [word].
 */
export function maskForLlm(text: string, customerName = ''): string {
  const ownName = new Set(wordsOf(customerName));
  const shown = (word: string) => VOCABULARY.has(word) && !ownName.has(word);
  return tidy(text)
    .replace(SPELLED, 'zzz') // a word no list knows
    .replace(TOKEN, (t) => {
      if (/^\p{N}$/u.test(t)) return '#';
      return shown(
        t
          .toLowerCase()
          .replaceAll("'", '')
          .replace(/(\p{L})\1{2,}/gu, '$1'),
      )
        ? t
        : HIDDEN; // "pleaseee" is "please"
    })
    .replace(/\[word\](?:[^\p{L}\p{N}#]*\[word\])+/gu, HIDDEN) // a run of hidden words becomes one
    .slice(0, 500);
}

/** For the ops console: show the shape of a value without the value. */
export function maskPhone(phone: string): string {
  return phone.length >= 4 ? '•'.repeat(phone.length - 2) + phone.slice(-2) : '••••';
}

export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => (p ? p[0] + '•'.repeat(Math.max(1, p.length - 1)) : ''))
    .join(' ');
}

export function maskAddress(line: string): string {
  return line ? line.replace(/[^\s,]/g, '•') : '';
}

type ChatLine = { sender: string; text: string; template_key: string | null };

/** Up to four of them stay readable: a date ("29/12", "29.12.2026") or hours ("10-12", "6:30", "16.00-20.00"). So does one amount: "1,499". */
const DATE = String.raw`(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])(?:[./-](?:20)?2\d)?`;
const HOUR = String.raw`(?:[01]?\d|2[0-4])`;
const WHEN = String.raw`(?:${DATE}|${HOUR}(?:[:.][0-5]\d)?\s*[-–—]\s*${HOUR}(?:[:.][0-5]\d)?|${HOUR}[:.][0-5]\d)`;
const DATES_OR_AMOUNT = new RegExp(String.raw`^(?:${WHEN}(?:(?:[\s,;/&]|\.\s)+${WHEN}){0,3}|(?:(?:\d,)?\d{1,2}|\d{3}),\d{3}(?:\.\d\d)?)$`);
const staysReadable = (digits: string): boolean => DATES_OR_AMOUNT.test(tidy(digits));
const hideDigits = (text: string) => text.replace(/\p{N}/gu, '#');
/** Seven digits or more are a phone, whatever stands between them: "987.654.3210", "(987) 654*3210". Fewer can be anything, so there
 *  only four in a row count, or in groups with a space or a dash: "98 76". */
const maskNumbers = (text: string) =>
  text.replace(/\p{N}(?:[^\p{L}\p{M}\p{N}\p{Sc}]{0,4}\p{N})+/gu, (run) =>
    staysReadable(run) ? run : run.match(/\p{N}/gu)!.length >= 7 ? hideDigits(run) : run.replace(/\p{N}(?:[\s-]?\p{N}){3,}/gu, hideDigits),
  );

/** The digits as people say and spell them. Four in a row are a part of a phone or a pincode; "ek do din" is not. */
const DIGIT = `(?:\\d+|double|triple|${[
  'zero oh one two three four five six seven eight nine ten twenty thirty forty fifty sixty seventy eighty ninety',
  'shunya sunya jiro ek do teen tin char chaar paanch panch che chhe chhah cheh saat sat aath aat ath nau no das',
  'शून्य ज़ीरो जीरो एक दो तीन चार पांच पाँच छह छः छे छ सात आठ नौ दस वन टू थ्री फोर फ़ोर फाइव फ़ाइव सिक्स सेवन एट नाइन डबल ट्रिपल',
  'poojyam pujyam onnu ondru onu rendu irandu moonu moondru munu naalu nalu naangu anju ainthu aindhu aaru ezhu elu yezhu ettu onbadhu onbathu ombadhu ombodhu',
  'பூஜ்யம் பூஜ்ஜியம் சைபர் ஜீரோ சீரோ ஒன்று ஒண்ணு ஒன்னு இரண்டு ரெண்டு மூன்று மூணு நான்கு நாலு ஐந்து அஞ்சு ஆறு ஏழு எட்டு ஒன்பது ஒம்பது ஒன் டூ த்ரீ போர் ஃபோர் ஃபைவ் சிக்ஸ் செவன் எய்ட் நைன் டபுள்',
]
  .join(' ')
  .normalize('NFC')
  .split(' ')
  .join('|')})`;
const SPOKEN_NUMBER = new RegExp(`(?<![\\p{L}\\p{M}\\d])${DIGIT}(?:[\\s,.-]+${DIGIT}){3,}(?![\\p{L}\\p{M}\\d])`, 'giu');
/** "ramesh dot k at gmail dot com", "asha at the rate okaxis". */
const SPOKEN_ID =
  /(?<![\p{L}\p{M}\p{N}])[\p{L}\p{M}\p{N}_.]+(?:\s+(?:dot|underscore|dash|डॉट|டாட்)\s+[\p{L}\p{M}\p{N}_]+){0,4}\s+(?:at\s+the\s+rate(?:\s+of)?\s+[\p{L}\p{M}\p{N}_]+(?:\s*(?:\.|dot|डॉट|டாட்)\s*[\p{L}\p{M}]+)?|(?:at|एट|ऐट|अट|அட்|ஏட்)\s+(?:[\p{L}\p{M}\p{N}_]+(?:\s+(?:dot|डॉट|டாட்)\s+[\p{L}\p{M}]+|\.(?:com|in|net|org)\b)|(?:gmail|yahoo|hotmail|outlook|rediffmail)\b))/giu;
/** A UPI id or an e-mail typed without its @: "asha.r-okicici", "asha [at] gmail.com". The names of the UPI banks are no words, so a space
 *  before them is enough. "Gmail" and "paytm" are, so there it takes a sign, and for "paytm" an id that looks like one.
 *  Each begins where a word begins. Tried from every letter, one long word of a customer held up the whole server when the desk looked at it. */
const TYPED_ID =
  /(?<![\p{L}\p{M}\p{N}_.-])[\p{L}\p{M}\p{N}_.-]+[^\p{L}\p{M}\p{N}]{0,3}(?:at[^\p{L}\p{N}]{1,3})?(?:ok(?:icici|axis|sbi|hdfcbank)|ybl|ibl|axl|pty(?:es|axis|sbi|hdfc))(?![\p{L}\p{N}])|(?<![\p{L}\p{M}\p{N}_.-])[\p{L}\p{M}\p{N}_.-]+\s?[^\p{L}\p{M}\p{N}\s.,;:!?'"]\s?(?:at[^\p{L}\p{N}]{1,3})?(?:gmail|yahoo|hotmail|outlook|rediffmail)(?!\p{L})[^\s,]*|(?<![^\s])(?=[^\s-]*[.\d_])[\p{L}\p{M}\p{N}_.]+-(?:paytm|upi)(?!\p{L})/giu;
/** Where somebody is or lives, in a sentence that is no address: "he lives in Koramangala", "main Whitefield me hu". */
const SAYS_WHERE =
  /\b(?:lives?|living|stay(?:s|ing)?|based|works?|working)\s+(?:in|at|near)\b|\b(?:am|i'?m|is|are|we'?re|was|were)\s+(?:now\s+|currently\s+|still\s+)?(?:in|at|from)\b|\b(?:me|mein|mai|main|se)\s+(?:hu|hun|hoon|hain?|reh\w*|rah\w*)\b|(?:में|मे|से)\s+(?:हूँ|हूं|हु|है|हैं|रह)|(?<!\p{L})(?:irukk?\w+|kudiyiruk\w+)|இருக்க|குடியிரு/iu;
/** A time ("6 baje", "3 times"), a word or a digit. */
// "Before 29/12" is a day. "12/4 MG Road" is a house.
const PIECE = new RegExp(
  `(?<time>\\b(?:before|after|till|until) (?:[12]?\\d|3[01])/(?:1[0-2]|0?[1-9])(?![\\d/])|${TIMES.source})|[\\p{L}\\p{M}]+(?:['\u2019]\\p{L}+)*|\\p{N}`,
  'giu',
);
const readable = (word: string): boolean =>
  DESK_WORDS.has(
    word
      .toLowerCase()
      .replace(/['\u2019]/g, '')
      .replace(/(\p{L})\1{2,}/gu, '$1'),
  );

/** Dots over whatever may be a piece of an address: each word we do not know, each digit, and all that the parser reads as a place. */
function maskPlaces(text: string, askedLandmark: boolean): string {
  const plain = tidy(text);
  const { line1 = '', landmark = '' }: ParsedAddress = askedLandmark ? { landmark: landmarkFromReply(plain) } : parseAddress(plain);
  // The parser is made for addresses and takes a lone "STOP" for one too. "Gold Market" is a place, everyday words or not.
  const isPlace = (s: string) => hasPlaceWord(s) || /\d/.test(s) || !wordsOf(s).every(readable);
  const place = new Set([line1, landmark].filter(isPlace).flatMap(wordsOf));
  return text.replace(PIECE, (t, ...rest) => (rest.at(-1).time || (readable(t) && !place.has(t.toLowerCase())) ? t : maskAddress(t)));
}

const COURIER_WORDS = new Set(
  'attempted cod consignee contactable damaged dispatch entry gate guard incomplete incorrect locate locked mismatch missing pincode premises reachable refused rescheduled restricted security shut switched unavailable unreachable'.split(
    ' ',
  ),
);
/** What the courier typed at the door is free text: "Called Ramesh on 98765..., deliver at 14 Lake Road". Words we do not know, digits and the name go. */
export const maskRemark = (text: string, name: string): string =>
  hideName(
    text.replace(PIECE, (t, ...rest) => (rest.at(-1).time || readable(t) || COURIER_WORDS.has(t.toLowerCase()) ? t : maskAddress(t))),
    name,
    true,
  );

/** Each part of the customer's name, also with a Hindi or Tamil ending. In their own message also in small letters, unless it is an everyday word: "Will", "May". */
function hideName(text: string, name: string, theirs: boolean): string {
  for (const part of name
    .normalize('NFC')
    .split(/\s+/)
    // The sandbox calls everybody "Test Customer": that hides nobody, and "C•••• did not have cash" looks broken.
    .filter((p) => [...p].length > 1 && !/^(?:test|customer)$/i.test(p))) {
    const exact = !theirs || VOCABULARY.has(part.toLowerCase());
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{M}])${part.replace(/[^\p{L}\p{M}]/gu, '.')}(?![A-Za-z])`, exact ? 'gu' : 'giu'), maskName);
  }
  return text;
}

/** The chat as the console shows it before "Show full details": no name, address, pincode or phone. */
export function maskChat<T extends ChatLine>(messages: T[], customerName: string, reason = ''): T[] {
  let asked = ''; // the agent's last question
  return messages.map((m) => {
    let text = m.text.normalize('NFC');
    if (m.sender === 'agent') {
      asked = m.template_key ?? '';
      // Our own sentence: "To confirm, your address is: <address>. Is that correct?" Only the address is hidden.
      // It is the only thing we say with a colon and a pincode, and it comes back inside "I did not understand" and the reminder.
      if (/:.*\d{6}/su.test(text))
        text = text.replace(/:\s*(.*)([.।][^.।]*)$/su, (_all, address: string, rest: string) => ': ' + maskAddress(address) + rest);
      text = text.replace(/\d{6,}/g, (d) => '#'.repeat(d.length)); // a pincode, but not an amount or a date
    } else if (m.sender === 'ops') {
      text = maskNumbers(text).replace(/\d(?:[\s-]?\d){2,}/g, hideDigits);
    } else {
      text = maskNumbers(text)
        .replace(SPOKEN_NUMBER, (d) => (staysReadable(d) ? d : maskAddress(d)))
        .replace(SPOKEN_ID, maskAddress)
        .replace(TYPED_ID, maskAddress);
      // When the address is the problem, any answer may be a piece of it. So may the reply to "which landmark?" ("SBI ATM").
      const plain = tidy(m.text);
      // Of a very long one `plain` is only the beginning and the end, so nobody has looked at the middle.
      if (
        m.text.length > 600 ||
        reason === 'ADDRESS_ISSUE' ||
        /^ask_(line1|landmark)$/.test(asked) ||
        mayLocateSomeone(plain) ||
        SAYS_WHERE.test(plain)
      )
        text = maskPlaces(text, asked === 'ask_landmark');
    }
    // The support address of the brand is ours to show. In a read-back it could be the customer's.
    if (m.sender !== 'agent' || /:.*\d{6}/su.test(m.text))
      text = text.replace(/(?<![^\s@,;:()])[^\s@,;:()]+ ?@ ?[^\s@,;:()]+/g, (id) => '#'.repeat(id.length)); // "suresh@okaxis"
    return { ...m, text: hideName(text, customerName, m.sender === 'customer') };
  });
}
