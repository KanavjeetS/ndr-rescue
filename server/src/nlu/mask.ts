// PII masking for LLM prompts and for the ops console.
// Legal constraint from the client: no customer phone numbers or addresses in third-party AI logs.
//
// Two layers for the LLM:
//   1. maskForLlm() lets through the everyday words of vocabulary.ts and nothing else: no digits, names, handles or places.
//   2. mayLocateSomeone() marks messages that could say where a person is. Those are never sent
//      to the LLM at all; the address is parsed locally by address.ts.
// maskChat() is for the console: the customer's name, addresses, numbers, e-mail and UPI ids stay hidden until somebody asks
// for them. A name in the middle of a message ("my brother Suresh") is shown: no word list can tell it from other words.

import { withoutNeighbour } from './addressWords.ts';
import { tidy, wordsOf } from './tidy.ts';
import { VOCABULARY } from './vocabulary.ts';
import { isNo, isYes } from './confirm.ts';
import { withoutDayAndSlot } from './dates.ts';

const PLACE_WORDS =
  /\b(flat|house|plot|h\.?\s?no|door\s?no|street|road|nagar|colony|apartments?|apts?|society|sector|lane|cross|floor|block|towers?|building|bldg|villas?|heights|residency|enclave|layout|chowk|marg|vihar|puram|bhavan|niwas|gali|mohalla|makaan|makan|rooms?|hostel|chawl|kholi|theru|salai)\b|मकान|गली|मोहल्ला|फ्लैट|फ़्लैट|प्लॉट|नगर|कॉलोनी|विहार|सोसाइटी|सेक्टर|अपार्टमेंट|मंज़िल|मंजिल|बिल्डिंग|टावर|रोड|मार्ग|चौक|रूम|हॉस्टल|क्वार्टर|कंपाउंड|ग्राम|வீடு|தெரு|வீதி|நகர்|சாலை|அடுக்குமாடி|பிளாட்|மாடி|ரூம்|ரோடு|காலனி|கிராமம்|ஹாஸ்டல்|அபார்ட்மெண்ட்|கதவு ?எண்/i;
const EXPLICIT_ADDRESS = /\b(address|pin\s?code|pin|landmark)\b|पता(?! नहीं)|[एऐअ]ड्रेस|पिनकोड|पिन कोड|लैंड ?मार्क|லேண்ட் ?மார்க்|முகவரி|விலாசம்|அட்ரஸ்|பின் ?கோடு/i;
/** Ways to say where a place is, or where one lives. */
const LOCATION_WORDS =
  /\b(near|nearby|opposite|opp|behind|beside|next to|in front of|stay(ing)?|liv(e|ing) (at|in|near)|(shifted|moved) to|rehta|rehti|rehte)\b|\bke (paas|pass|saamne|samne|peeche|piche|bagal)\b|के (पास|सामने|पीछे|बगल|नज़दीक|नजदीक)|रहता|रहती|रहते|शिफ्ट|அருகில்|அருகே|எதிரே|எதிரில்|பின்னால்|பக்கத்தில்|வசிக்|\b(give|hand|leave)( it)? (to|with)\b|\b(stores?|shop|kirana|dukaa?n)\b|दुकान|கடை/i;
/** "b-204 shanti kunj": a number and then two words that are no day or time. House lines need no capital letters. */
const HOUSE_THEN_NAME = /(?<![\p{L}\d])\p{L}?[-/ ]?\d+\p{L}?(?:[/-]\w+)*[,\s]+(?!(?:baar|times?|days?|din|calls?|missed|rs|rupees?|orders?|attempts?|hours?|ghant[ae]|min\w*|baje|parcels?)\b)[\p{L}\p{M}]{3,}\s+[\p{L}\p{M}]{3,}/iu;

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

/**
 * The only form of customer text the LLM is ever shown. It has to pick an intent, and for that it needs everyday words only:
 * so a word passes when it is in vocabulary.ts and is not the customer's own name. Digits become #, all the rest [word].
 */
export function maskForLlm(text: string, customerName = ''): string {
  const ownName = new Set(wordsOf(customerName));
  const shown = (word: string) => VOCABULARY.has(word) && !ownName.has(word);
  return tidy(text)
    .replace(TOKEN, (t) => {
      if (/^\p{N}$/u.test(t)) return '#';
      return shown(t.toLowerCase().replaceAll("'", '').replace(/(\p{L})\1{2,}/gu, '$1')) ? t : HIDDEN; // "pleaseee" is "please"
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

/** Four or more digits, also when typed in groups: "98 76 54 32 10". */
const maskNumbers = (text: string) => text.replace(/\d(?:[\s-]?\d){3,}/g, (d) => d.replace(/\d/g, '#'));

/** The chat as the console shows it before "Show full details": no name, address, pincode or phone. */
export function maskChat<T extends ChatLine>(messages: T[], customerName: string, reason = ''): T[] {
  const first = customerName.trim().split(/\s+/)[0] ?? '';
  let asked = ''; // the agent's last question
  return messages.map((m) => {
    let text = m.text;
    if (m.sender === 'agent') {
      asked = m.template_key ?? '';
      // Our own sentence: "To confirm, your address is: <address>. Is that correct?" Only the address is hidden.
      // It is the only thing we say with a colon and a pincode, and it comes back inside "I did not understand" and the reminder.
      if (/:.*\d{6}/su.test(text)) text = text.replace(/:\s*(.*)([.।][^.।]*)$/su, (_all, address: string, rest: string) => ': ' + maskAddress(address) + rest);
      text = text.replace(/\d{6,}/g, (d) => '#'.repeat(d.length)); // a pincode, but not an amount or a date
    } else {
      // A reply to "which landmark?" is a place even when it does not look like one ("SBI ATM").
      const place = m.sender === 'customer' && ['ask_line1', 'ask_landmark'].includes(asked);
      const plain = tidy(text);
      // When the address is the problem, assume that every answer is a piece of it.
      const piece = reason === 'ADDRESS_ISSUE' && m.sender === 'customer' && !isYes(plain) && !isNo(plain);
      if (place || piece || mayLocateSomeone(plain)) text = maskAddress(text);
      else if (/\d(?:[\s-]?\d){3,}/.test(plain)) text = maskNumbers(plain);
    }
    text = text.replace(/[^\s@,;:()]+ ?@ ?[^\s@,;:()]+/g, (id) => '#'.repeat(id.length)); // "suresh@okaxis"
    if (first.length > 1) text = text.replaceAll(first, maskName(first));
    return { ...m, text };
  });
}
