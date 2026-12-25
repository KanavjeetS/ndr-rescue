// The landmark in a message: what stands beside "near", "ke paas" or "பக்கத்துல", without the talk around it.
import { clean, hasPlaceWord, words } from './addressLine.ts';
import {
  AFTER_NAME,
  BEFORE_NAME,
  FINDABLE,
  IS_CLOSE,
  isPeople,
  isTalkOrName,
  isTalkWord,
  LANDMARK_WORD,
  LOOKED_FOR,
  MEETING_POINT,
  NEXT_TO,
  NO_LANDMARK,
  POINT_WORD,
  POINTS_AT,
} from './addressWords.ts';
import {
  SENTENCE_END,
  ON_THE_WAY,
  OUR_OWN,
  UPSTAIRS,
  DIRECTION,
  piecesOf,
  hasTalk,
  match,
  joinSplitPin,
  takePincode,
  withoutTalk,
  type Found,
  bareName,
  withoutCallingYou,
  behindIt,
  PLACE_THEN_AREA,
  isArea,
  splitHouse,
  namesSomething,
} from './addressPieces.ts';

/** Whole sentences about a landmark: "the bakery is just opposite", "City Mall is 2 mins walk from here", "you'll see a big temple on your left". */
const IS_NEARBY =
  /^(.+?)\s+(?:(?:just|right)\s+)?(?:opposite|nearby|next\s+door|close\s+by|in\s+front)$|^(.+?)\s+(?:is|are)\s+(?:the\s+)?(?:nearest|closest)(?:\s.*)?$|^(.+?)\s+(?:is|are)\s+(?:(?:just|right|very|really|also)\s+)*(?:(?:\S+\s+){1,2}away\s+from|opposite|behind|nearby|near|close|next\s+door|beside|across|adjacent|in\s+front|on\s+(?:the|your|my)\s+(?:left|right)|(?:a|\d+|two|five)\s+(?:mins?|minutes?|short|steps?|m|metres?|meters?)\b).*$/i;
const YOU_SEE =
  /^(?:(.*?)\s+)?(?:you\s+(?:will\s+|can\s+)?|u\s+|(?:you|u)'ll\s+)?\b(?:see|find|cross|passing|pass)\s+(?:(?:an?\s+(?:big\s+)?|the\s+))?(.+?)\s+(?:on\s+(?:your|the)\s+(?:left|right)|(?:just\s+|right\s+)?(?:next\s+to|opposite(?:\s+to)?|beside|near)\s+(?:it|us)|next\s+door|nearby)\b/i;
/** "पीपल वाला चौक बोल दीजिएगा, सब जानते हैं": the name to tell the courier. Here "वाला" belongs to it. */
const TELL_HIM = new RegExp(`(?:^|\\s)((?:\\S+\\s+){1,3}?\\S+)\\s+(?:bol|bata|keh|बोल|बता|कह)\\s?(?:do|dena|dijiye\\S*|दो|देना|दीजि\\S*)`, 'iu');
/** "Ask anyone for Ajmeri Gate", "the one everybody knows is Cyber Towers", "सबसे आसान है शिव मंदिर", "metro station hai paas me". */
const KNOWN_BY =
  /\bask\s+(?:anyone|anybody|around)\s+for\s+(.+)$|\b(?:nearest|closest)\s+(?:(?:thing|place|landmark|one)\s+)?(?:is|would\s+be)\s+(.+)$|\b(?:everyone|everybody)\s+knows\s+is\s+(.+)$|(?:sabse|सबसे)\s+\S+\s+(?:hai\s+|है\s+)?(.+)$|^(.+?)\s+(?:hai|है)\s+(?:pa+s+|sa+mne|ba+gal|पास|सामने|बगल|नज़दीक|नजदीक)(?:\s+(?:me|mein|hi|में|ही))*$/iu;

export const EASY_TO_FIND = new RegExp(`\\S\\s+${FINDABLE}$`, 'i');

export const BUT_THIS = /;\s*(?:except(?:\s+for)?|but(?:\s+for)?|other\s+than|apart\s+from|besides|only|just|bas|sirf|बस|सिर्फ)\s+([^,.;!?।]+)/iu;
export const KIND_ONLY = new RegExp(`^${FINDABLE}$`, 'iu');
/** "A Murugan temple at the corner. The temple is closer, use that": its name was said the first time. */
export function fullerName(kind: string, text: string): string {
  const all = [...text.matchAll(new RegExp(`(?:([\\p{L}\\p{M}.]+)\\s+)?(?<![\\p{L}\\p{M}])${kind}(?![\\p{L}\\p{M}])`, 'giu'))];
  const name = all.length > 1 && all.map((m) => m[1] ?? '').find((w) => /^\p{Lu}/u.test(w) && namesSomething(w));
  return name ? `${name} ${kind}` : kind;
}

/**
 * "Gate ke bagal me medical store hai", "there's an ATM right next to the gate", "सामने सरकारी स्कूल है": the gate is where they
 * stand, and the other place is the landmark. Only a kind of place that people look out for counts.
 */
export function besideUs(text: string): string {
  const own = `(?:(?:my|our|the|mere|meri|hamare|hamari|apne|मेरे|मेरी|हमारे|हमारी|अपने|எங்க|என்)\\s+)?(?:main\\s+)?(?:gate|building|bldg|society|apartments?|house|home|flat|ghar|makaa?n|गेट|बिल्डिंग|सोसाइटी|सोसायटी|अपार्टमेंट|घर|मकान|கேட்|கேட்டுக்கு|வீட்டு|வீடு|பில்டிங்|அபார்ட்மெண்ட்)`;
  const side = '(?:right\\s+|just\\s+|exactly\\s+)?(?:near|next\\s+to|beside|opposite(?:\\s+to)?|behind|in\\s+front\\s+of|outside|across\\s+from)';
  const there = "there(?:'?s|\\s+is)",
    a = '(?:(?:an?|the|one|ek|एक|ஒரு)\\s+)?',
    is = '(?:(?:padta|padti|pad[dh]?ta|पड़ता|पड़ती|पड़ता|पड़ती)\\s+)?(?:hai|h|है|हैं|இருக்கு|இருக்குது|உள்ளது)';
  const point = `(?:(?:theek|bilkul|ekdam|just|ठीक|बिल्कुल|एकदम)\\s+)?${POINT_WORD}(?:\\s+(?:me|mein|mai|hi|pe|par|में|ही|पर))*`;
  const ways = [
    `^${own}(?:க்கு\\S*)?\\s+(?:(?:ke|k|के)\\s+)?${point}\\s+${a}(.+?)\\s+${is}$`,
    `^${side}\\s+${own},?\\s+(?:${there}|you(?:'ll|\\s+will|\\s+can)?\\s+(?:see|find))\\s+${a}(.+)$`,
    `^${there}\\s+${a}(.+?)\\s+(?:${side}\\s+${own}|(?:right\\s+|just\\s+)?(?:in\\s+front|opposite|nearby|outside|next\\s+door|beside|behind))$`,
    `^${a}(.+?)\\s+is\\s+${side}\\s+${own}$`,
    `^${a}(.+?)\\s+${is}\\s+(?:(?:ghar|gate|building|घर|गेट|बिल्डिंग)\\s+(?:ke|k|के)\\s+)?${point}$`,
    `^${point}\\s+${a}(.+?)\\s+${is}$`,
    `^${own}\\s+is\\s+${side}\\s+${a}(.+)$`,
  ];
  for (const piece of text
    .split(SENTENCE_END)
    .flatMap(piecesOf)
    .map((x) => clean(withoutCallingYou(x)))) {
    if (UPSTAIRS.test(piece) && /\s(?:ghar|makaa?n|flat|घर|मकान|फ्लैट)$/iu.test(piece)) return withoutTalk(piece)[0] ?? ''; // "किराने की दुकान के ऊपर वाला घर"
    const name = ways
      .map((way) => match(way, piece)?.[1])
      .find(Boolean)
      ?.split(/\s+(?:near|next to|beside|behind|opposite|(?:right )?in front|and|aur|और)\b/iu)[0];
    if (
      name &&
      !/^(?:no|any|koi|कोई|wal[aei]|waal[aei]|वाल[ाेी]|se|से)(?:\s|$)/iu.test(name) &&
      !OUR_OWN.test(name) &&
      !match(`^${own}()$`, name) &&
      LOOKED_FOR.test(name)
    )
      return name.replace(
        /^(?:(?:just|only|(?:bas|बस)(?!\s+(?:stand|stop|adda|depot|स्टैंड|स्टैण्ड|स्टॉप|अड्ड|डिपो))|big|bada|badi|बड़ा|बड़ी|பெரிய)\s+(?:(?:an?|ek|एक|ஒரு)\s+)?)+/iu,
        '',
      );
  }
  return '';
}

export function findLandmark(whole: string): Found | undefined {
  const piece = withoutCallingYou(whole);
  const beside = besideUs(piece);
  if (beside) return { name: beside };
  const tell = TELL_HIM.exec(piece)?.[1];
  if (tell && MEETING_POINT.test(tell))
    return {
      name: words(tell)
        .slice(words(tell).findIndex((x) => !isTalkWord(x)))
        .join(' '),
    };
  const way = ON_THE_WAY.exec(piece);
  if (way && bareName(way[1])) return { name: bareName(way[1]) };
  // "... aur wahan pe Dreams Mall hai, uske piche": the place, then how to go from it.
  const from = match(
    `^(?:(.*?)\\s+)?(?:wahan|waha|yahan|udhar|वहाँ|वहां|यहाँ|यहां)\\s+(?:(?:pe|par|पर|पे)\\s+)?(.+?)\\s+(?:hai|है)\\s+(?:uske|उसके)\\s+${NEXT_TO}(?!\\p{L})`,
    piece,
  );
  if (from && bareName(from[2])) return { name: bareName(from[2]), before: from[1] };
  const word = match(`^(.*?)(?:^|\\s)${LANDMARK_WORD}(?:\\s+(?:ke\\s+liye|के\\s+लिए))?(?:[\\s:.–-]+(.*))?$`, piece);
  if (word) {
    const name = word[2] ? (findLandmark(word[2])?.name ?? bareName(word[2])) : '';
    return name ? { name, before: word[1], strong: true } : { name: bareName(word[1]), strong: true };
  }
  if (UPSTAIRS.test(piece)) return { name: withoutTalk(piece)[0] ?? '' };
  const known = KNOWN_BY.exec(piece)?.slice(1).find(Boolean);
  if (known && bareName(known)) return { name: bareName(known) };
  const see = YOU_SEE.exec(piece);
  if (see && bareName(see[2])) return { name: bareName(see[2]), before: see[1] };
  const sentence = IS_NEARBY.exec(piece);
  const near = sentence?.slice(1).find(Boolean) ?? '';
  const seen = OUR_OWN.test(near) ? '' : bareName(near); // empty for "It is close to City Mall", "the house is near City Mall"

  // "Uske paas SBI hai": the talk in front hides that the sentence starts with "paas".
  const w = words(piece);
  const said = w
    .slice(
      Math.max(
        0,
        w.findIndex((x) => !isTalkWord(x)),
      ),
    )
    .join(' ');
  const pointed = match(`^${POINTS_AT}\\s+(.+)$`, said);
  if (pointed && !DIRECTION.test(words(pointed[1])[0])) return { name: bareName(pointed[1]) };

  // "... flat number 302 neeche HDFC bank ka ATM hai", said in one breath.
  const inside = match(`^(.+?)\\s+${NEXT_TO}\\s+(.+?)\\s+(?:hai|है|இருக்கு|iruku|irukku)$`, piece);
  if (inside && hasPlaceWord(inside[1]) && !/(?:^|\s)(?:ke|k|के|se|से)$/i.test(inside[1])) return { name: bareName(inside[2]), before: inside[1] };
  const after = match(`^(.+?)\\s+${AFTER_NAME}(?:\\s+(.+))?$`, piece) ?? match(`^(.+?)\\s+${IS_CLOSE}(?:\\s.*)?$`, piece);
  const lane = after
    ? null
    : match('^((\\D+?)\\s+(?:wal[iea]|waal[iea]|वाली|वाले)\\s+(?:gali|lane|building|गली|लाइन))(?:\\s+(?:me|mein|pe|par|hai|में|पर|है))*$', piece);
  if (lane) return { name: bareName(lane[2]), before: lane[1], lane: true };
  if (after) {
    const { name, before } = splitHouse(after[1]);
    return { name, before: [before, behindIt(after[2], Boolean(before))].filter(Boolean).join(', ') || undefined };
  }
  const front = match(`^(.*?)(?:^|[\\s,])${BEFORE_NAME}\\s+(.+)$`, piece) ?? match('^(.*\\d.*?)\\s+(?:above|below)\\s+(.+)$', piece);
  // "There is a hospital behind our building."
  if (front && OUR_OWN.test(front[2]) && bareName(front[1])) return { name: bareName(front[1]) };
  if (front && !seen && bareName(front[2])) {
    const [, name = front[2], rest] = PLACE_THEN_AREA.exec(front[2]) ?? [];
    const area = rest && isArea(rest) ? rest : '';
    return { name: bareName(area ? name : front[2]), before: [front[1], area].filter(Boolean).join(', ') };
  }
  return seen ? { name: seen } : undefined;
}

/** A reply to "what is the nearest landmark?" is the landmark, with the words around it removed. Empty when there is nothing but talk. */
export function landmarkFromReply(text: string): string {
  // "There's a Decathlon, no that's further off. Say City Mall": what comes after the "no" counts, if anything does.
  const all = text.split(SENTENCE_END).flatMap(piecesOf);
  const no = all.map((x) => NO_SUCH_THING.test(x)).lastIndexOf(true);
  const pieces = no < all.length - 1 ? all.slice(no + 1) : all.filter((x) => !NO_SUCH_THING.test(x));
  const found = pieces.map(findLandmark).filter((x) => x?.name);
  if (found.length) return found[found.length - 1]!.name;
  const rest = pieces.map((x) => x.replace(new RegExp(LANDMARK_WORD, 'giu'), ' ').trim()).filter(Boolean);
  return (
    rest.filter((x) => !hasTalk(x) && !words(x).every((w) => isTalkOrName(w) || isPeople(w))).join(', ') ||
    rest.map(bareName).find(namesSomething) ||
    ''
  );
}

/** "Nr Hiranandani hospital. Can he call me?": the place in a sentence that says "near" and asks nothing. */
export function cuedLandmark(text: string): string {
  const told = takePincode(joinSplitPin(text))
    .rest.replace(NO_LANDMARK, ' ; ')
    .replace(/[^.!?।]*[?？]/g, '. ');
  return (
    told
      .split(SENTENCE_END)
      .flatMap(piecesOf)
      .map(findLandmark)
      .filter((x) => x?.name && namesSomething(x.name))
      .pop()?.name ?? ''
  );
}
/** "Koi khaas nahi, bas water tank hai": the first half names nothing. Nor does "what do you mean by landmark". */
export const NO_SUCH_THING = /\b(?:nahi+n?|nhi|not|no|mean|matlab)\b|मतलब|नहीं|இல்ல/i;
