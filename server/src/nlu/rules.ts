// Deterministic understanding: word lists for four languages, no model involved.
// The rules answer first. They are exact on the things that must never be guessed
// (opt-out, yes/no, dates, pincodes) and they keep the system working when the LLM is down.
// When they are not sure, they say so, and understand.ts may ask the LLM.
// This file holds the order of the steps. What a message holds is worked out in reading.ts.
import { dropNegatedDays, ruledOutDays } from './dates.ts';
import { hasNo, isNo, isYes, startsWithNo, startsWithYes } from './confirm.ts';
import { isOptOut } from './optout.ts';
import { MAP_LINK, OUR_ADDRESS, THE_ORDERS_ADDRESS, THREATENS, WHICH_ADDRESS } from './secondThoughts.ts';
import { notesIn } from './notes.ts';
import { STOLEN } from './plainly.ts';
import { asksForACall } from './phoneBell.ts';
import { lastWish } from './wishes.ts';
import { topicOf } from './talk.ts';
import {
  BARGAINS,
  BRING,
  BRING_IT,
  BY_CASH,
  CALL_ME,
  FOR_A_PERSON,
  MISTAKE,
  ORDERED,
  PERSON,
  REFUND,
  REFUSED_THEN,
  SEND_BACK,
  STOP_WORD,
  WANTS_IT,
} from './ruleWords.ts';
import { type Reading, type RuleResult, type RuleContext, read } from './reading.ts';
import { ONE_OF_TWO } from './secondThoughts.ts';
import { toReadBack } from './readBackReply.ts';
import { withoutEmoji } from './tidy.ts';
import {
  placeOf,
  type Place,
  changesAPiece,
  answersOurQuestion,
  landmarkAndVisit,
  givesAnAddress,
  givesABarePart,
  hasMoved,
} from './addressReply.ts';

/** "Any way to get it before Thursday?": a wish for a day, and we ask which. */
const BEFORE_A_DAY = new RegExp(
  '\\b(?:before|by) (?:the )?(?:mon|tues|wednes|thurs|fri|satur|sun)day\\b|\\b(?:mon|tues|wednes|thurs|fri|satur|sun)day (?:se|ke) pe?hle\\b|(?:सोम|मंगल|बुध|गुरु|शुक्र|शनि|रवि)वार (?:से|के) पहले|(?:திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி|ஞாயிறு)\\S* முன்',
  'iu',
);

const A_NAME = /\b(?:(?:mera|meri|uska|unka|my|his|her) )?(?:naam|name)\b|(?<![\u0900-\u097F])नाम(?![\u0900-\u097F])|பெயர்|பேரு?(?![\u0B80-\u0BFF])/iu;
/** A link is no part of an address and says nothing we could read. Only that it is a pin on a map does. */
const A_LINK = /\b(?:https?:\/\/|www\.|(?:maps\.app\.)?goo\.gl\/)\S+/gi;
const A_PIN = /goo\.gl|maps\.|google\.\w+\/maps/i;
const PIN_WORDS = /\b(?:(?:my|mera|meri|ye|yeh|this is|here is|here'?s|current|live) )*(?:location|map|pin)(?: (?:hai|he|link|pe|par|here))*\b/gi;

export function ruleUnderstand(raw: string, c: RuleContext): RuleResult {
  const links = raw.match(A_LINK);
  if (links) {
    const pin = A_PIN.test(links.join(' '));
    const beside = readMessage(raw.replace(A_LINK, ' ').replace(pin ? PIN_WORDS : A_LINK, ' '), c);
    const pinOnly = pin && ['talk', 'unclear', 'off_topic'].includes(beside.u.intent);
    return pinOnly
      ? { ...beside, u: { intent: 'talk', topic: 'location', lang: beside.u.lang, source: 'rules' }, confident: true, noLlm: true }
      : beside;
  }
  const r = readMessage(raw, c);
  const place = r.u.address;
  // The courier reads these two lines on a label: "MG Road, 🙏" is no road.
  for (const part of ['line1', 'landmark'] as const) if (place?.[part]) place[part] = withoutEmoji(place[part]) || undefined;
  return r;
}

/** The steps, in the order they are tried. The first one that has an answer wins, so the order is the policy: STOP first, then the
 *  answer to our own question, then an address, then a wish, and everyday talk only when no wish is there. */
function readMessage(raw: string, c: RuleContext): RuleResult {
  const m = read(raw, c);
  if (isOptOut(m.whole)) return m.make('opt_out', true); // 1. STOP beats everything, in every state
  const a = placeOf(m);
  return (
    noWish(m) ??
    toReadBack(m) ??
    changesAPiece(m, a) ??
    answersOurQuestion(m, a) ??
    forUs(m) ??
    landmarkAndVisit(m, a) ??
    givesAnAddress(m, a) ??
    givesABarePart(m, a) ??
    hasMoved(m) ??
    severalWishes(m) ??
    everydayTalk(m) ??
    withoutAnOutcome(m, a) ??
    theOutcome(m)
  );
}

/** How many of the three outcomes the message asks for. */
const outcomesIn = (m: Reading): number => [m.refuse, m.prepaid, m.reschedule].filter(Boolean).length;

/** What is settled before any wish is looked for: the parcel has come, a secret, one half of a time taken back, our own address. */
function noWish(m: Reading): RuleResult | undefined {
  const { text, s, make, promise, topic, abuse, prepaid, day, slot, refuse, anySlot, slotsOut, c } = m;
  // "Mil gaya parcel, kal", "it came yesterday. Will I get one more for free?": a parcel that has come is not brought, sent back or
  // paid for again, whatever else the message says. A person looks.
  if (topic === 'received' && !abuse) return make('talk', true, { topic }, true);
  // "There were two orders, I want one of them": is it this one? Only they can say.
  if (ONE_OF_TWO.test(s) && !abuse && !day && !slot && !prepaid) return make('unclear', true, { either: true });
  // "My UPI PIN is 1234": no pincode and no wish to pay now. Nothing in it is read, and no model sees it.
  if (topic === 'secret' && !abuse) return make('talk', true, { topic }, true);

  // "Ok Thursday, but not in the morning", "theek hai, par kal nahi": one half of the time goes, the other half stays.
  const open = c.pending?.action === 'reattempt' ? c.pending : undefined;
  if (open && !refuse && !prepaid && !promise && !abuse && !anySlot && !['not_attempted', 'missed', 'complaint'].includes(topic!)) {
    const not = {
      day: !day && topic !== 'doubt' && startsWithYes(text) && Boolean(open.date) && ruledOutDays(text, c.now, open.date).includes(open.date!),
      slots: slot ? [] : slotsOut,
    };
    if (not.day || (not.slots.length && (!open.slot || not.slots.includes(open.slot)))) return make('reschedule', true, { day, slot, not });
  }

  // "What is the address of your warehouse?" asks for our place.
  if (OUR_ADDRESS.test(s) && !abuse && !day && !slot && !/\d/.test(s)) return make('talk', true, { topic: 'pickup' }, true);
  // The courier did not find that address, so we say which one it is and ask for the full one.
  const theOrders =
    THE_ORDERS_ADDRESS.test(s) && c.reason === 'ADDRESS_ISSUE' && !c.pending && !/சரி|\b(?:sahi|theek|thik|correct|right|fine)\b|सही|ठीक/iu.test(s);
  if ((WHICH_ADDRESS.test(s) || theOrders) && !abuse && !refuse && !/\d/.test(s) && (c.reason === 'ADDRESS_ISSUE' || c.pending?.action === 'address'))
    return make('address', true, { address: {} }, true);
  if (MAP_LINK.test(s) && topic !== 'rider' && topic !== 'status' && !day && !slot && !/\d/.test(s) && !abuse)
    return make('talk', true, { topic: 'location' }, true);

  return undefined;
}

/** Step 4: a request for a discount or a refund, or for a person, is answered before any outcome is considered. */
function forUs(m: Reading): RuleResult | undefined {
  const { s, isQuestion, make, promise, abuse, day, slot, refuse } = m;
  if (THREATENS.test(s) || (STOLEN.test(s) && !isQuestion)) return make('person', true);
  // "Is delivery free tomorrow evening?": we decline, and the time still stands. "50 less or I send it back" sets a condition: no time in that.
  if (promise) return make('promise', true, !refuse && !REFUND.test(s) && !BARGAINS.test(s) ? { day, slot } : {});
  if (FOR_A_PERSON.test(s) && !abuse && !day && !slot) return make('person', true);
  if (PERSON.test(s) && !abuse) return make('person', true, topicOf(s) === 'who' ? { topic: 'who' } : {});

  return undefined;
}

/** Step 5c: a refusal beside something else. The last clear wish decides. Without one it stays unclear, and we ask. */
function severalWishes(m: Reading): RuleResult | undefined {
  const { text, s, isQuestion, echoed, make, topic, rest, abuse, wishes, day, slot, keeps, refuse, c } = m;
  const outcomes = outcomesIn(m);
  // "Not now, later" and "my wife refused it, I want it" leave one question open: which day.
  // "I never refused, he did not even come": what happened at the door needs an answer first.
  if (keeps && outcomes === 0 && !abuse) return make('yes', true, !echoed && topicOf(rest) === 'not_attempted' ? { topic: 'not_attempted' } : {});
  // "He asked for 850, my order is 799. I want the order": the complaint is noted, and we need not ask whether they want it.
  if (topic === 'complaint' && outcomes === 0 && !echoed && !refuse && !abuse && !isQuestion && WANTS_IT.test(s)) return make('yes', true, { topic });
  // "Not my order, you have the wrong number", "I have paid, cancel it": a person looks. Nobody cancels somebody else's order.
  if (refuse && outcomes === 1 && !abuse && (topic === 'paid' || topic === 'wrong_person')) return make('talk', true, { topic }, true);

  // 5c. A refusal together with something else: the last clear wish decides. Without one it stays unclear, and we ask.
  if (refuse && !abuse && (outcomes > 1 || WANTS_IT.test(s) || MISTAKE.test(s))) {
    const wish = lastWish(wishes, c.now);
    // "Not at home, I want it at the office" is no yes to what we read back. Only isYes decides that.
    if (echoed && (!wish || wish.intent === 'yes')) return make('unclear', true);
    if (wish) return make(wish.intent, wish.intent === 'rto', wish.intent === 'reschedule' ? { day: wish.day ?? day, slot: wish.slot ?? slot } : {});
    if (outcomes === 1 && MISTAKE.test(s) && !ORDERED.test(s)) return make('yes', false);
  }

  // "Can you call me instead?" The agent cannot call, so a person takes over. Beside an address or a time it is a note for the courier.
  // "Why did nobody ring me?" asks for no call: there the words belong to the complaint.
  if (
    CALL_ME.test(topic === 'not_attempted' || topic === 'rider' ? rest : s) &&
    outcomes === 0 &&
    !abuse &&
    !echoed &&
    !asksForACall(text) &&
    !notesIn(text).includes('no_call')
  )
    return make('person', true, topicOf(s) === 'who' ? { topic: 'who' } : {});

  return undefined;
}

/** Step 5d: everyday talk, looked for last. */
function everydayTalk(m: Reading): RuleResult | undefined {
  const { text, s, words, isQuestion, echoed, make, topic, rest, more, abuse, c, heard } = m;
  const outcomes = outcomesIn(m);
  // 5d. Everyday talk, looked for last. A request wins: "kitna dena hai? kal shaam ko aa jao" books the evening.
  // A message with "stop" in it is never small talk: optout.ts decides, or it stays unclear.
  if (more && outcomes === 0 && !abuse) return make('unclear', true, {}, true);
  if (topic && outcomes === 0 && !abuse && (topic === 'how_to_stop' || !STOP_WORD.test(s))) {
    // After a read-back any no-word besides the phrase itself speaks against it: "no, I am busy tomorrow". Answering the
    // phrase would leave the read-back standing for the next "ok". On a refused order "no, who is this?" answers our question.
    const no =
      topic === 'relative' && !echoed
        ? false
        : echoed
          ? hasNo(rest) || dropNegatedDays(text) !== text
          : isNo(rest) || (c.reason === 'CUSTOMER_REFUSED' && startsWithNo(rest));
    // "Haan chahiye, sorry ghar pe nahi tha": the yes in front is the answer, the rest explains. On an order marked
    // refused, "jhooth hai, mujhe chahiye" answers our question too. Step 7 reads both as a yes.
    const yes = !echoed && WANTS_IT.test(rest) && words.length <= 8 && (startsWithYes(text) || (c.reason === 'CUSTOMER_REFUSED' && !isQuestion));
    // "Sorry was out, come tmw": a request the rules cannot read stands beside the phrase, so the model may look.
    // So may it after a read-back, when a yes stands in front: "yes correct, sorry for the trouble". The rules alone ask again.
    // A doubt beside a yes is plain enough, and the model could only take it for a yes.
    const sure = (echoed && topic === 'doubt') || (!BRING.test(rest) && !hasNo(rest) && !heard.yes && !(echoed && startsWithYes(text)));
    // "Who said I refused?", "do not cancel it": they want the parcel. What is left to settle is the day.
    // "When did I refuse? Your boy never came": the second sentence is the one that needs an answer.
    if (topic === 'keep' && !echoed)
      return make('yes', true, { topic: topicOf(rest) === 'not_attempted' || c.reason === 'FUTURE_DELIVERY_REQUESTED' ? 'not_attempted' : topic });
    if (!no && !yes) return make('talk', sure, { topic }, sure);
  }

  return undefined;
}

const ORDERS_IT_BROUGHT =
  /\b(?:just |now )?(?:bring|deliver|send) (?:it|(?:me )?my (?:order|parcel|package|stuff))\b(?! back)|\b(?:mera )?(?:parcel|order|sa+ma+n) (?:jaldi |abhi |to |toh )*(?:bhejo|bhej do|lao|le aao|leke aao)\b|(?:मेरा )?(?:पार्सल|ऑर्डर|सामान) (?:जल्दी |अभी )*(?:भेजो|भेज दो|लाओ|ले आओ)|(?:பார்சல|ஆர்டர)\S* (?:கொண்டு வா|அனுப்பு)/iu;

/** Steps 6 and 7: no outcome is named. Anger, a day ruled out, a plain yes or no, the short answers to our questions. */
function withoutAnOutcome(m: Reading, a: Place): RuleResult | undefined {
  const { text, s, words, isQuestion, echoed, make, abuse, notOnline, day, slot, slotsOut, bare, c, heard } = m;
  const { aboutAddress } = a;
  const outcomes = outcomesIn(m);
  // 6. Anger with no request in it: close politely. Anger with a request: serve the request.
  // "Useless idiots. Bring it already": rude, and still a customer who waits for a parcel.
  if (abuse && outcomes === 0) return !echoed && ORDERS_IT_BROUGHT.test(s) ? make('yes', true, { topic: 'upset' }) : make('abuse', true);

  // A yes with more than we could read is neither a no nor a request: we say so and ask once more.
  if (heard.yes && !outcomes) return make('unclear', false, { day });

  // 6b. They ruled a day out and named no other: take it as a no to our echo, or ask which day suits.
  // After the booking, "not tomorrow" takes it back: the desk must hear of it.
  if (outcomes === 0 && !day && dropNegatedDays(text) !== text)
    return c.pending || c.state === 'RESOLVED' ? make('no', true) : make('reschedule', true);

  // "Subah to bilkul nahi", "subah office rehta hu": which other time?
  if (outcomes === 0 && !echoed && !abuse && slotsOut.length) return make('reschedule', true);

  // "Online nahi aata, cash dunga": not the way we offered. What is left to settle is the day.
  if (notOnline && outcomes === 0 && !echoed && !aboutAddress && !isQuestion) return make('reschedule', true);

  if (outcomes === 0 && !echoed && !hasNo(s) && !abuse && BEFORE_A_DAY.test(s)) return make('reschedule', true);

  // "Galti se mana kiya tha mere bete ne": so they do want it.
  if (outcomes === 0 && !echoed && !abuse && MISTAKE.test(s) && REFUSED_THEN.test(s)) return make('yes', true);

  // 7. A plain yes or no.
  if (outcomes === 0 && !echoed && isYes(text)) return make('yes', true);
  if (outcomes === 0 && isNo(text)) return make('no', true);
  // "I want it" with no day: a yes to "would you still like it?". It leads to the question, never to a write.
  // "I want it Thursday instead": with a day or a time it is a plan. After a booking a mere yes would pass unheard.
  if (outcomes === 0 && !echoed && !isQuestion && !abuse && WANTS_IT.test(s) && words.length <= 8)
    return day || slot ? make('reschedule', true, { day, slot }) : make('yes', true);

  // "Le aao", "cash", "wapas": the short answers to the short form of our question. Each still leads to a question or a read-back.
  if (outcomes === 0 && !echoed && !aboutAddress) {
    if (BRING_IT.test(bare) || (c.reason === 'COD_NOT_READY' && BY_CASH.test(bare))) return make('reschedule', true);
  }
  if (outcomes === 0 && !c.pending && c.state !== 'RESOLVED' && SEND_BACK.test(bare)) return make('rto', true);

  return undefined;
}

/** Steps 8 to 10: one outcome is taken, several make a question, and nothing at all is said to be so. */
function theOutcome(m: Reading): RuleResult {
  const { text, s, words, isQuestion, echoed, make, prepaid, day, slot, refuse, anySlot, reschedule } = m;
  const outcomes = outcomesIn(m);
  // 8. Exactly one outcome signal: take it.
  if (outcomes === 1) {
    if (reschedule) return make('reschedule', true, { day, slot, anySlot });
    if (prepaid) return make('prepaid', true);
    return make('rto', true);
  }

  // 9. Mixed signals. "I don't want it today, come tomorrow" needs a model or a question.
  if (outcomes > 1) {
    if (prepaid && reschedule && !refuse) return make('prepaid', false, { day, slot });
    return make(echoed && hasNo(s) ? 'no' : 'unclear', false, { day, slot });
  }

  // 10. Nothing matched. A leading yes or no is still a weak signal, but after an echo it is no yes: we ask again.
  if (startsWithNo(text)) return make('no', words.length <= 4, { day });
  // Something in the reply spoke against the read-back. Reading the same thing back again would invite a yes to it.
  // "Correct. Please do not make me type this again" is no "no" either: read it back once more.
  // "Mera naam Rahul nahi Rohit hai", "give it to my wife, not my mother": that is about a person, and the address stands.
  const person = echoed?.action === 'address' && (notesIn(s).includes('receiver') || A_NAME.test(s));
  if (echoed && hasNo(s) && !isQuestion && !person && !isYes(text.split(/[.!।]\s/)[0], echoed)) return make('no', false, { day });
  if (startsWithYes(text)) return echoed ? make('unclear', false, { day }) : make('yes', words.length <= 4, { day });
  // A question with no delivery content is off-topic: steer back instead of saying "I did not understand".
  return make(isQuestion ? 'off_topic' : 'unclear', false, { day });
}
