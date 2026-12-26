// "Don't ring the bell", "call karke aana", "வரும்போது கூப்பிடுங்க": what the courier should do with the phone and the bell.
// People say this in a hundred ways, but with the same few words. So we look for a run of such words, and what it means follows
// from what is in it: a phone or a bell, a "not", and something that shows that the courier is meant and not us.
// A word that is not on the lists ends the run: "nobody called me", "bell kharab hai" and "call me when the money comes" hold no wish.

const word = (w: string) => new RegExp(`^(?:${w.trim().replace(/\s+/g, '|')})$`, 'iu');

const PHONE = word('calls? phones? fone कॉल काल फ़?ोन கால் கால போன் ஃபோன் கூப்பிட\\S* கூப்பிடு\\S* k[ou]+pp?id\\S*');
const BELL = word('bell doorbell ghanti घंटी घण्टी बेल डोरबेल डोरबैल பெல்(?:லை)? பெல்ல');
/** Not "bajayi" and "बजाई": that is how it was last time. */
const RING = word(
  'ring press knock hit baja(?!(?:yi|yee|i|ya)$)\\w* bja\\w* maar\\w* daba\\w* adi(?:nga|kk?a\\w*|chu|chi)? loud\\w* zor ज़ोर जोर बजा(?!(?:ई|या|यी)$)\\S* दबा\\S* मार(?!ी)\\S* खटखटा\\S* khatkhata\\w* அடி\\S* அழுத்து\\S* தட்ட\\S* தட்டு\\S* tha?tt[ua]\\w*',
);
/** At the door itself, and not on the bell. */
const KNOCK = /^(?:knock|khatkhata\w*|खटखटा\S*|தட்ட\S*|தட்டு\S*|tha?tt[ua]\w*)$/iu;
const NOT = word(
  "solladh\\w* சொல்லாதீ\\S* dont don't mat mt nahi+n? nhi nai without avoid vendam venam venaam मत नहीं नही வேண்டாம் வேணாம் பண்ணாதீ\\S* அடிக்காதீ\\S* கூப்பிடாதீ\\S* செய்யாதீ\\S* pann?a[dt]h?(?:ee|[ie])\\w* adi(?:kk?|c|ch)a[dt]d?h?(?:ee|[ie])\\w*",
);
/** In Tamil the "don't" stands at the end of its own wish: with no phone or bell in front of it, it is about something else. */
const NOT_DO = /^(?:பண்ண|செய்ய)ாதீ|^pann?a[dt]h?(?:ee|[ie])/iu;
const DOES = word('kar\\w* kr\\w* करना करो करें करिए कीजिए करिएगा करने कर pann\\w* பண்ண\\S* செய்ய\\S*');
/** For later: "phone kar lena", "call before you come". "Call karo" alone asks us to phone now, which we cannot. */
const LATER = word(
  'before b4 bfore first when while near nearby reach\\w* arriv\\w* comes? coming gate door downstairs pe?hle pahele phle zaroor zarur jarur jaroor aane aate aake aakar aana pahu[nc]\\w* nikal\\w* ' +
    'karna krna lena dena lijiyega dijiyega kariyega karke krke पहले आने आते आके आकर आना पहु[ँं]च\\S* निकल\\S* गेट ज़रूर जरूर करना लेना देना लीजिएगा दीजिएगा करिएगा करके வர(?!ல|வே|வில்ல)\\S* வந்த\\S* முன்\\S* var[aru]\\w* vandh?u\\w* munna\\w*',
);
/** Somebody else is to phone: "tell him to call". */
const COURIER = word(
  'tell ask inform him he she they rider courier driver bolo bolna boliye bol boldo boldena kehna kehdo keh usko unko unhe usse unse wal[ae] बोलो बोलना बोलिए बोल कहना कहो उसको उनको उन्हें वाले लड़के sollu\\w* solla சொல்ல\\S* சொல்லு\\S*',
);
const GLUE = word(
  'please pls plz kindly to the a me us my mera mere is hes at on in of you u ur your can could should must will would shall has have needs? want also only again once twice times? minutes? mins? little bit wait properly after ' +
    'delivery person partner man guy boy fellow bhaiya bhai ek do teen baa?r ke k se par pe ko ka ki hi na to toh bhi mujhe mujhko mereko ghar aaye aaiye aaiyega aa jaana le de lo lein dein sirf bas ' +
    'एक दो तीन बार के से पर पे को का की ही ना न तो भी मुझे मेरे डिलीवरी बॉय भैया भाई दे दें ले लें दीजिए लीजिए प्लीज़? सिर्फ ஒரு என் எனக்கு என்ன கொஞ்சம் டெலிவரி பாய் அவர்\\S* அவங்க\\S* oru en enna konjam',
);
const IN_A_RUN = [PHONE, BELL, RING, NOT, DOES, LATER, COURIER, GLUE];

/** In front of a run: what they tell of the last time. "Why didn't he ring the bell?" */
const TOLD = word(
  "didnt didn't did never nobody noone one doesnt doesn't wont won't why who kisi kisine ne kyu kyun kyo kyon kabhi koi किसी ने क्यों क्यूं कभी कोई யாரும் ஏன்",
);
/** Behind "call karna": "call karna hai", they want to phone themselves. */
const IT_IS = word('hai h tha thi pada padega है था थी पड़ा पड़ेगा');
/** Goes with the wish: "don't ring, baby is sleeping". It stands where a "don't" was cut out. */
const WHY_NOT =
  /\u0001[, ]*(?:(?:the|my|mera|मेरा|because|kyunki|coz) )?(?:baby|babies|kid|child|bachch?[aei]|bacha|बच्च[ाेी]|बेबी|குழந்தை|பாப்பா)(?![\p{L}\p{M}])[^.?!,।\u0001]{0,24}|\u0001/giu;
const DONT_FORGET =
  /\b(?:do ?n[o']?t|dont|do not|never) forget\b|\b(?:bhu?ool?na|bhulna) (?:mat|nahi+n?)\b|\bmat bhoolna\b|भूलना मत|मत भूलना|மறக்காம(?:ல்)?|மறக்காதீங்க/giu;

/** "Bas 5 minute pehle bata dena", "inform me 10 mins before" */
const TELL_BEFORE =
  /\b(?:inform|tell|update)(?: me| us)? \d{1,2} ?(?:min(?:ute)?s?)(?: before| prior)(?: coming)?\b|\b(?:bas )?\d{1,2} ?min(?:ute|ut|at)?s? pe?hle (?:mujhe )?(?:bata|bta) ?(?:na|do|dena|dijiye\w*)\b|(?:बस )?\d{1,2} मिन(?:ट|िट) पहले (?:मुझे )?बता ?(?:ना|दो|देना|दीजिए\S*)|\d{1,2} நிமிஷ\S* (?:முன்னாடி|முன்னால) (?:சொல்லு|சொல்லி)\S*/giu;
/** "Stop calling me", "call karna band karo". Whether that also ends our messages is for optout.ts. */
const NO_MORE_CALLS =
  /\b(?:stop|quit) (?:calling|phoning|ringing)(?: me| us)?\b|\b(?:call|phone|fone)(?: karna| krna| aana)? ba?nd+h? (?:kar\w*|kr\w*)(?: ?(?:do|dijiye))?|(?:कॉल|फ़?ोन)(?: करना| आना)? बंद (?:कर\S*|कीजिए)(?: (?:दो|दीजिए))?/giu;
export type PhoneBell = 'no_call' | 'call_first' | 'no_bell' | 'bell' | 'knock';

function meaning(run: string[], before: string, after: string, instead: boolean): PhoneBell | undefined {
  const at = (re: RegExp) => run.findIndex((w) => re.test(w));
  const has = (re: RegExp) => at(re) >= 0;
  if (TOLD.test(before)) return undefined;
  if (/^(?:numbers?|no|num|nambar|नंबर|நம்பர்)$/iu.test(after)) return undefined; // "tell me the phone number"
  // "Na" forbids only in front of its verb: "bell na bajana". Behind it, it asks nicely: "call karna na".
  const no = run.findIndex((w, i) => NOT.test(w) || (/^(?:na|ना|न)$/i.test(w) && (DOES.test(run[i + 1] ?? '') || RING.test(run[i + 1] ?? ''))));
  if (has(KNOCK) && (no < 0 || no < at(BELL))) return no >= 0 && !has(BELL) ? 'no_bell' : 'knock'; // "don't ring, knock"
  if (has(BELL) || has(KNOCK)) return has(RING) ? (no >= 0 ? 'no_bell' : 'bell') : undefined;
  if (!has(PHONE) && !(has(/^ring$/i) && has(/^me$/i))) return undefined;
  // "Call nahi kiya" is a complaint: there the verb is missing in the run, because "kiya" is on no list.
  if (no >= 0)
    return no < at(PHONE) || run.some((w) => DOES.test(w) && !/^ka?rke$/i.test(w)) || /ாதீ|a+[dt]h?(?:ee|[ie])/i.test(run[no]) ? 'no_call' : undefined;
  if (/^(?:i|main|mai|मैं|நான்|naan)$/i.test(before) && !has(/^(?:me|mujhe|mujhko|मुझे)$/i)) return undefined; // "I will call him"
  // "Call me when the money comes", "call me before 5": when we should phone, not when the courier should.
  if (/^(?:when|while|before|b4)$/i.test(run.filter((w) => !GLUE.test(w)).at(-1)!) && after) return undefined;
  // "Don't ring the bell, phone me", "மெசேஜ் பண்ணாதீங்க கால் பண்ணுங்க": the phone in place of the bell or the message.
  if (instead && run.some((w) => DOES.test(w))) return 'call_first';
  const later = run.some((w, i) => LATER.test(w) && !(i === run.length - 1 && /^(?:ka?rna|करना)$/i.test(w) && IT_IS.test(after)));
  // "Will he call me or not?" asks us. "Will he call me before coming?" wants it.
  const asks = /^(?:will|would)$/i.test(run[0]) && !/^(?:you|u)$/i.test(run[1] ?? '');
  return later || (has(COURIER) && !asks) ? 'call_first' : undefined;
}

/** "Don't call my office number", "don't call me in the morning", "stop ringing the bell at night": that phone or that hour is wrong, and
 *  no word against a call when we come. A note "no phone call" would say the opposite. */
const NOT_THAT_ONE = new RegExp(
  [
    "\\b(?:do ?n[o']?t|dont|never|stop|no) (?:call(?:ing)?|phon(?:e|ing)|ring(?:ing)?)(?: me| us)?(?: (?:on|at|to))? (?:(?:my|this|that|the|our) )+(?:\\w+ ){0,2}?(?:numbers?|no|phone|landline|mobile)\\b(?: again)?",
    "\\b(?:do ?n[o']?t|dont|never|stop) (?:call(?:ing)?|phon(?:e|ing)|ring(?:ing)?|knock(?:ing)?)(?: me| us| the (?:door ?)?bell)? (?:in the (?:morning|afternoon|evening)|at (?:night|noon|work|this (?:hour|time)|lunch)|before \\d+|during \\w+(?: hours)?|while i\\S* \\w+)(?: ?[ap]m)?\\b",
    '\\b(?:office|is|iss|purane?|old|ghar|wife|papa|dusre) (?:wale |ke )?(?:number|phone|no) (?:pe|par|la) (?:call|phone|fone) (?:mat|na) \\w+(?: (?:karo|karna|kijiye))?',
    '\\b(?:subah|raat|dopahar|shaa?m|night) (?:ko |me |mein )?(?:call|phone|fone|bell|ghanti) (?:mat|na) \\w+(?: (?:karo|karna|kijiye))?',
    '(?:ऑफिस|ऑफ़िस|इस|पुराने|घर) (?:वाले |के )?(?:नंबर|नम्बर|फ़ोन|फोन) (?:पर|पे) (?:कॉल|फ़ोन|फोन) (?:मत|न|ना) \\S+|(?:सुबह|रात|दोपहर|शाम) (?:को |में )?(?:कॉल|फ़ोन|फोन|घंटी) (?:मत|न|ना) \\S+',
    '(?:ஆபீஸ்|ஆஃபீஸ்|இந்த|பழைய) (?:நம்பர்|போன்)\\S* (?:கால்|போன்|கூப்பி)\\S*(?: ?பண்ண)?\\S*ாதீ\\S*',
  ].join('|'),
  'giu',
);

/** The wishes about phone and bell in a message, and the message without them. */
export function phoneAndBell(said: string): { wishes: PhoneBell[]; left: string } {
  const text = said.replace(NOT_THAT_ONE, ' ');
  const wishes: PhoneBell[] = [];
  let left = '',
    run: string[] = [],
    raw = '',
    before = '';
  const close = (next: string) => {
    const wish = run.length ? meaning(run, before, next, wishes.includes('no_bell') || NOT_DO.test(before)) : undefined;
    if (wish) wishes.push(wish);
    left += !wish ? raw : wish.startsWith('no_') ? '\u0001' : ' ';
    if (run.length) before = run.at(-1)!;
    run = [];
    raw = '';
  };
  const tokens =
    text
      .replace(DONT_FORGET, 'please')
      .replace(NO_MORE_CALLS, ' dont call ')
      .replace(TELL_BEFORE, ' call before ')
      .replace(/\bcalling bell\b|(?:காலிங்|கால்லிங்) பெல்/giu, 'bell')
      .replace(/\bdo not\b|\bnot to\b|\bto not\b|\bno need to\b|\bno(?= calls\b| phone calls?\b| bell\b| call (?!me))/gi, 'dont')
      .match(/[\p{L}\p{M}\p{N}'’]+(?:-\d+)?|[^\p{L}\p{M}\p{N}'’]+/gu) ?? [];
  tokens.forEach((w, i) => {
    if (/^\s+$/.test(w)) return void (raw += w);
    if (!/[\p{L}\p{N}]/u.test(w)) {
      close('');
      left += w;
      before = '';
      return;
    }
    const next = tokens[i + 2] ?? '';
    // "10 min before" belongs to the wish, and "phone pe" is a way to pay.
    const fits = /^\d/.test(w)
      ? /^\d{1,2}(?:-\d{1,2})?$/.test(w) && /^(?:min|time|baa?r|मिनट|बार|நிமி)/i.test(next)
      : IN_A_RUN.some((re) => re.test(w)) &&
        !(NOT_DO.test(w) && !run.some((x) => PHONE.test(x) || BELL.test(x))) &&
        !(PHONE.test(w) && /^(?:pe|पे)$/i.test(next));
    const other = PHONE.test(w) ? BELL : BELL.test(w) ? PHONE : undefined;
    // "Ring the bell dont call": the "don't" opens the second wish. In Hindi and Tamil it ends the first.
    const opens =
      /^(?:don'?t|never|no)$/i.test(w) &&
      ((PHONE.test(next) && run.some((x) => BELL.test(x)) && run.some((x) => RING.test(x))) || (RING.test(next) && run.some((x) => PHONE.test(x))));
    if (!fits || opens || (other && run.some((x) => other.test(x)) && run.some((x) => RING.test(x) || DOES.test(x)))) close(w); // "bell mat bajana call kar lena": two wishes
    if (fits) run.push(w);
    else before = w;
    if (fits) raw += w;
    else left += w;
  });
  close('');
  return { wishes: [...new Set(wishes)], left: wishes.length ? left.replace(WHY_NOT, ' ') : text };
}

/** "Please call me before you come" is for the courier. "Can you call me?" is for us. */
export const asksForACall = (text: string): boolean => phoneAndBell(text).wishes.includes('call_first');
