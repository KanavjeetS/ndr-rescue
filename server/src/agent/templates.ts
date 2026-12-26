// Every sentence the agent can say to a customer, in four languages.
// The agent never sends model-written text. That is how "never promise a refund or a discount"
// is guaranteed: no template contains such a promise, and tests/flows.test.ts checks it.
//
// Hindi and Tamil are written in their own scripts. Hinglish is Hindi in Latin letters.
// The openers are in openers.ts, the answers to everyday talk in answers.ts, the lines of the call in callLines.ts.
import type { Lang } from '../types.ts';
import { ANSWERS } from './answers.ts';
import { CALL_LINES } from './callLines.ts';
import type { P, Tpl } from './labels.ts';
import { ADDRESS, NUDGE, QUESTION, renderOpener, STOP_HINT, WHY, type OpenerKind, type QuestionKind } from './openers.ts';

// ---- everything after the opener -------------------------------------------------------

/** The address comes in pieces: say that this one has arrived, or the next question sounds deaf. */
const got: Tpl = {
  en: (p) => (p.got ? 'Thanks, noted. ' : ''),
  hinglish: (p) => (p.got ? 'Thank you, note kar liya. ' : ''),
  hi: (p) => (p.got ? 'धन्यवाद, नोट कर लिया। ' : ''),
  ta: (p) => (p.got ? 'நன்றி, குறித்துக்கொண்டேன். ' : ''),
};

/** What they should have ready when the courier comes. `leave`: somebody else takes the parcel. `paid`: they say that it is paid already, so
 *  asking for the cash would be wrong until our team has looked. `other`: they sent another phone number, and the TMS has no field for it. */
const AT_THE_DOOR: Record<Lang, (p: Record<string, string | number | undefined>) => string> = {
  en: (p) => {
    const cash = p.amount && !p.paid ? (p.leave ? `leave ₹${p.amount} in cash with them` : `keep ₹${p.amount} ready in cash`) : '';
    const phone = p.noCall ? '' : cash && !p.leave ? 'your phone on' : 'keep your phone on';
    return `${cash || phone ? ` Please ${[cash, phone].filter(Boolean).join(', and ')}.` : ''}${p.paid ? ' Our team is checking the payment you told us about.' : ''}${p.other ? " The courier will call the number on your order, as I can't pass on another one here." : ''}`;
  },
  hinglish: (p) => {
    const cash = p.amount && !p.paid ? `₹${p.amount} cash ${p.leave ? 'unke paas chhod dijiyega' : 'ready rakhiyega'}` : '';
    const phone = p.noCall ? '' : `${cash ? 'phone' : 'Phone'} on rakhiyega`;
    return `${cash || phone ? ` ${[cash, phone].filter(Boolean).join(', aur ')}.` : ''}${p.paid ? ' Aapne jo payment bataya, use hamari team check kar rahi hai.' : ''}${p.other ? ' Courier order wale number par hi call karega, yahan se doosra number nahi de sakte.' : ''}`;
  },
  hi: (p) => {
    const cash = p.amount && !p.paid ? `₹${p.amount} कैश ${p.leave ? 'उनके पास छोड़ दीजिएगा' : 'तैयार रखिएगा'}` : '';
    return `${cash || !p.noCall ? ` ${[cash, p.noCall ? '' : 'फ़ोन चालू रखिएगा'].filter(Boolean).join(', और ')}।` : ''}${p.paid ? ' आपने जो पेमेंट बताया, उसे हमारी टीम देख रही है।' : ''}${p.other ? ' कूरियर ऑर्डर वाले नंबर पर ही कॉल करेगा, यहाँ से दूसरा नंबर नहीं दे सकते।' : ''}`;
  },
  ta: (p) => {
    const cash = p.amount && !p.paid ? (p.leave ? `₹${p.amount} கேஷை அவர்களிடம் கொடுத்து வையுங்கள்` : `₹${p.amount} கேஷ் தயாராக வைத்திருங்கள்`) : '';
    const phone = p.noCall ? '' : `${cash ? 'போனையும்' : 'போனை'} ஆன் செய்து வைத்திருங்கள்`;
    return `${cash || phone ? ` ${[cash, phone].filter(Boolean).join(', ')}.` : ''}${p.paid ? ' நீங்கள் சொன்ன பேமெண்ட்டை எங்கள் குழு சரிபார்க்கிறது.' : ''}${p.other ? ' கூரியர் ஆர்டரில் உள்ள நம்பருக்கே போன் செய்வார், இங்கிருந்து வேறு நம்பரைத் தர முடியாது.' : ''}`;
  },
};

export const TEMPLATES = {
  ask_day_slot: {
    en: () => QUESTION.when.en,
    hinglish: () => QUESTION.when.hinglish,
    hi: () => QUESTION.when.hi,
    ta: () => QUESTION.when.ta,
  },
  ask_slot: {
    en: (p) => `Sure, ${p.date}. Would ${p.slots} suit you?`,
    hinglish: (p) => `Ji, ${p.date}. Kaun sa time theek rahega: ${p.slots}?`,
    hi: (p) => `जी, ${p.date}। कौन सा समय ठीक रहेगा: ${p.slots}?`,
    ta: (p) => `சரி, ${p.date}. எந்த நேரம் வசதி: ${p.slots}?`,
  },
  // They named days that do not suit them: only the others are worth asking for.
  ask_open_days: {
    en: (p) => `Understood. Which day then: ${p.days}? And would morning, afternoon or evening suit you?`,
    hinglish: (p) => `Theek hai. Toh kis din aayein: ${p.days}? Aur kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `ठीक है। तो किस दिन आएँ: ${p.days}? और कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `சரி. அப்படியென்றால் எந்த நாள் வரலாம்: ${p.days}? எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  // The same two questions behind another sentence, where a "sure" would sound odd: "Sorry, I didn't get that. ..."
  ask_slot_again: {
    en: (p) => `For ${p.date}, would ${p.slots} suit you?`,
    hinglish: (p) => `${p.date}: ${p.slots}, kab aayein?`,
    hi: (p) => `${p.date}: ${p.slots}, कब आएँ?`,
    ta: (p) => `${p.date}: ${p.slots}, எப்போது வரலாம்?`,
  },
  ask_day_again: {
    en: (p) => `Which day suits you for the ${p.slot}: ${p.days}?`,
    hinglish: (p) => `${p.slot} ke liye kaun sa din theek rahega: ${p.days}?`,
    hi: (p) => `${p.slot} के लिए कौन सा दिन ठीक रहेगा: ${p.days}?`,
    ta: (p) => `${String(p.slot).replace('மதியம்', 'மதிய')} நேரத்திற்கு எந்த நாள் வசதி: ${p.days}?`,
  },
  // The day they asked for cannot be booked, and here is why.
  ask_slot_sunday: {
    en: (p) => `We don't deliver on Sundays. The next day is ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) => `Sunday ko delivery nahi hoti. Uske baad ka din ${p.date} hai. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `रविवार को डिलीवरी नहीं होती। उसके बाद का दिन ${p.date} है। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. அடுத்த நாள் ${p.date}. எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_slot_too_far: {
    en: (p) => `We can only book up to 3 days ahead, so the latest I can offer is ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) =>
      `Booking sirf agle 3 din ki hoti hai, isliye zyada se zyada ${p.date} tak aa sakte hain. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `बुकिंग सिर्फ़ अगले 3 दिन की होती है, इसलिए ज़्यादा से ज़्यादा ${p.date} तक आ सकते हैं। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `அடுத்த 3 நாட்களுக்குள் மட்டுமே புக் செய்ய முடியும், கடைசியாக ${p.date} வரலாம். எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  // They ask for a later day again. The rule once more, in other words, and the way to a person.
  ask_slot_latest: {
    en: (p) =>
      `I understand, but ${p.date} is the last day I can book from here. Could somebody else take it by then? If not, reply AGENT and our team will help you.`,
    hinglish: (p) =>
      `Samajh gaye, par yahan se ${p.date} ke baad ki booking nahi ho sakti. Kya tab tak koi aur le sakta hai? Nahi toh AGENT likhiye, hamari team madad karegi.`,
    hi: (p) => `समझ गए, पर यहाँ से ${p.date} के बाद की बुकिंग नहीं हो सकती। क्या तब तक कोई और ले सकता है? नहीं तो AGENT लिखिए, हमारी टीम मदद करेगी।`,
    ta: (p) =>
      `புரிகிறது, ஆனால் ${p.date} வரை மட்டுமே இங்கிருந்து புக் செய்ய முடியும். அதற்குள் வேறு யாராவது வாங்கிக்கொள்ள முடியுமா? இல்லையென்றால் AGENT என்று அனுப்புங்கள், எங்கள் குழு உதவும்.`,
  },
  ask_slot_instead: {
    en: (p) => `${p.asked} has already passed. The next day I can offer is ${p.date}. Would morning, afternoon or evening suit you?`,
    hinglish: (p) => `${p.asked} nikal chuka hai. Ab sabse pehle ${p.date} ko aa sakte hain. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `${p.asked} निकल चुका है। अब सबसे पहले ${p.date} को आ सकते हैं। कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `${p.asked} முடிந்துவிட்டது. அடுத்து ${p.date} வரலாம். எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_day: {
    en: (p) => `Sure, ${p.slot}. Which day: ${p.days}?`,
    hinglish: (p) => `Ji, ${p.slot}. Kis din aayein: ${p.days}?`,
    hi: (p) => `जी, ${p.slot}। किस दिन आएँ: ${p.days}?`,
    ta: (p) => `சரி, ${p.slot}. எந்த நாள் வரலாம்: ${p.days}?`,
  },
  // "No" to "which day?": before anything else we need to know whether they want it at all.
  ask_still_wanted: {
    en: (p) => `${p.question}`,
    hinglish: (p) => `${p.question}`,
    hi: (p) => `${p.question}`,
    ta: (p) => `${p.question}`,
  },
  // Every read-back names what a yes will do, in full, and ends in a question that a plain yes answers.
  confirm_reattempt: {
    en: (p) => `So that's ${p.date}, in the ${p.slot}${p.same ? ', at the address on your order' : ''}. Shall I book it?`,
    hinglish: (p) => `Toh ${p.date}, ${p.slot} ki delivery${p.same ? ' order wale address par hi' : ''} pakki kar dein?`,
    hi: (p) => `तो ${p.date}, ${p.slot} की डिलीवरी${p.same ? ' ऑर्डर वाले पते पर ही' : ''} पक्की कर दें?`,
    ta: (p) => `${p.date} ${p.slot} ${p.same ? 'ஆர்டரில் உள்ள அதே முகவரிக்கு ' : ''}டெலிவரிக்கு வரலாமா?`,
  },
  // The read-back once more after a question in between, in other words. The address is long and stands right above.
  recap_reattempt: {
    en: (p) => `Shall I go ahead and book ${p.date}, in the ${p.slot}?`,
    hinglish: (p) => `Toh ${p.date}, ${p.slot} ke liye book kar dein?`,
    hi: (p) => `तो ${p.date}, ${p.slot} के लिए बुक कर दें?`,
    ta: (p) => `சரி, ${p.date} ${p.slot} என்று புக் செய்யட்டுமா?`,
  },
  recap_address: {
    en: (p) =>
      p.date ? `So, shall I save the address above and book the delivery for ${p.date}, in the ${p.slot}?` : 'So, is the address above right?',
    hinglish: (p) =>
      p.date ? `Toh upar wala address save karke delivery ${p.date}, ${p.slot} ke liye book kar dein?` : 'Toh upar wala address sahi hai na?',
    hi: (p) => (p.date ? `तो ऊपर वाला पता सेव करके डिलीवरी ${p.date}, ${p.slot} के लिए बुक कर दें?` : 'तो ऊपर वाला पता सही है ना?'),
    ta: (p) => (p.date ? `சரி, மேலே உள்ள முகவரியைச் சேமித்து, டெலிவரியை ${p.date} ${p.slot} என்று புக் செய்யட்டுமா?` : 'மேலே உள்ள முகவரி சரிதானே?'),
  },
  recap_prepaid: {
    en: (p) => `So, shall I switch the ₹${p.amount} to online payment${p.date ? ` and book the delivery for ${p.date}, in the ${p.slot}` : ''}?`,
    hinglish: (p) => `Toh ₹${p.amount} ka payment online kar dein${p.date ? ` aur delivery ${p.date}, ${p.slot} ke liye book kar dein` : ''}?`,
    hi: (p) => `तो ₹${p.amount} का पेमेंट ऑनलाइन कर दें${p.date ? ` और डिलीवरी ${p.date}, ${p.slot} के लिए बुक कर दें` : ''}?`,
    ta: (p) => `சரி, ₹${p.amount} தொகையை ஆன்லைன் பேமெண்ட்டுக்கு ${p.date ? `மாற்றி, டெலிவரியை ${p.date} ${p.slot} என்று புக் செய்யட்டுமா` : 'மாற்றட்டுமா'}?`,
  },
  recap_rto: {
    en: (p) => `So, shall I cancel it and send the order back to ${p.brand}?`,
    hinglish: (p) => `Toh order cancel karke ${p.brand} ko wapas bhej dein?`,
    hi: (p) => `तो ऑर्डर कैंसिल करके ${p.brand} को वापस भेज दें?`,
    ta: (p) => `சரி, ஆர்டரை கேன்சல் செய்து ${p.brand}-க்குத் திருப்பி அனுப்பட்டுமா?`,
  },
  propose_sunday: {
    en: (p) => `We don't deliver on Sundays. Shall I book ${p.date}, in the ${p.slot} instead?`,
    hinglish: (p) => `Sunday ko delivery nahi hoti. Uski jagah ${p.date}, ${p.slot} book kar dein?`,
    hi: (p) => `रविवार को डिलीवरी नहीं होती। उसकी जगह ${p.date}, ${p.slot} बुक कर दें?`,
    ta: (p) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. அதற்குப் பதிலாக ${p.date} ${p.slot} வரலாமா?`,
  },
  propose_too_far: {
    en: (p) => `We can only book up to 3 days ahead. The latest I can offer is ${p.date}, in the ${p.slot}. Shall I book that?`,
    hinglish: (p) => `Booking sirf agle 3 din ki hoti hai. Zyada se zyada ${p.date}, ${p.slot} ho sakta hai. Yeh book kar dein?`,
    hi: (p) => `बुकिंग सिर्फ़ अगले 3 दिन की होती है। ज़्यादा से ज़्यादा ${p.date}, ${p.slot} हो सकता है। यह बुक कर दें?`,
    ta: (p) => `அடுத்த 3 நாட்களுக்குள் மட்டுமே புக் செய்ய முடியும். கடைசியாக ${p.date} ${p.slot} வரலாம். அதை புக் செய்யட்டுமா?`,
  },
  propose_slot_passed: {
    en: (p) => `It's too late for that time today. Shall I book ${p.date}, in the ${p.slot} instead?`,
    hinglish: (p) => `Aaj us time ke liye ab der ho chuki hai. Uski jagah ${p.date}, ${p.slot} book kar dein?`,
    hi: (p) => `आज उस समय के लिए अब देर हो चुकी है। उसकी जगह ${p.date}, ${p.slot} बुक कर दें?`,
    ta: (p) => `இன்றைக்கு அந்த நேரத்துக்கு இனி வர முடியாது. அதற்குப் பதிலாக ${p.date} ${p.slot} வரலாமா?`,
  },
  // `notes`: what they asked of the courier, and the booking carries it. `more`: an answer follows, and that ends the message.
  done_reattempt: {
    en: (p) =>
      `${p.also ? 'And your' : 'Done, your'} delivery is booked for ${p.date}, in the ${p.slot}.${AT_THE_DOOR.en(p)}${p.notes ? ` I've added a note for the courier: ${p.notes}.` : ''} ${p.more || 'Thank you!'}`,
    hinglish: (p) =>
      `${p.also ? 'Aur delivery' : 'Ho gaya! Delivery'} ${p.date}, ${p.slot} ke liye book ho gayi hai.${AT_THE_DOOR.hinglish(p)}${p.notes ? ` Courier ke liye note bhi laga diya hai: ${p.notes}.` : ''} ${p.more || 'Thank you!'}`,
    hi: (p) =>
      `${p.also ? 'और डिलीवरी' : 'हो गया! डिलीवरी'} ${p.date}, ${p.slot} के लिए बुक हो गई है।${AT_THE_DOOR.hi(p)}${p.notes ? ` कूरियर के लिए नोट भी लगा दिया है: ${p.notes}।` : ''} ${p.more || 'धन्यवाद!'}`,
    ta: (p) =>
      `${p.also ? 'டெலிவரியும் புக் ஆகிவிட்டது.' : 'சரி, புக் செய்துவிட்டோம்.'} ${p.date} ${p.slot} உங்கள் ஆர்டர் டெலிவரிக்கு வரும்.${AT_THE_DOOR.ta(p)}${p.notes ? ` கூரியருக்குக் குறிப்பும் சேர்த்துள்ளோம்: ${p.notes}.` : ''} ${p.more || 'நன்றி!'}`,
  },
  // "Which address do you have?" Whoever holds this phone may ask that, so the street stays out of it.
  lead_order_address: {
    en: (p) => `Your order has an address in ${p.city}, pincode ${p.pin}.`,
    hinglish: (p) => `Aapke order par ${p.city} ka address hai, pincode ${p.pin}.`,
    hi: (p) => `आपके ऑर्डर पर ${p.city} का पता है, पिनकोड ${p.pin}।`,
    ta: (p) => `உங்கள் ஆர்டரில் ${p.city} முகவரி உள்ளது, பின்கோடு ${p.pin}.`,
  },
  ask_address: {
    en: (p) =>
      p.there
        ? 'We can change the address. Please send the full address of that place: house or flat number, street, a landmark nearby and the 6-digit pincode.'
        : ADDRESS.en,
    hinglish: (p) =>
      p.there
        ? 'Address badal sakte hain. Wahan ka poora address bhej dijiye: ghar ya flat number, gali, paas ka koi landmark aur 6 digit ka pincode.'
        : ADDRESS.hinglish,
    hi: (p) => (p.there ? 'पता बदल सकते हैं। वहाँ का पूरा पता भेज दीजिए: मकान या फ़्लैट नंबर, गली, पास का कोई लैंडमार्क और 6 अंकों का पिनकोड।' : ADDRESS.hi),
    ta: (p) => (p.there ? 'முகவரியை மாற்றலாம். அந்த இடத்தின் முழு முகவரியை அனுப்புங்கள்: வீட்டு எண், தெரு, அருகிலுள்ள லேண்ட்மார்க், 6 இலக்கப் பின்கோடு.' : ADDRESS.ta),
  },
  // `whose`: a village without house numbers. `city`: the new pincode is of another city, so the house on the order is of no use.
  ask_line1: {
    en: (p) =>
      p.whose
        ? "That's fine, we can do without a house number. Whose house is it, and in which village or street?"
        : p.city
          ? `Thanks, noted. ${p.pin} is in ${p.city}. What's the house or flat number there, and the street?`
          : got.en(p) + "What's your house or flat number, and the street?",
    hinglish: (p) =>
      p.whose
        ? 'Koi baat nahi, house number ke bina bhi chalega. Ghar kiske naam se jaana jaata hai, aur kaun sa gaon ya gali hai?'
        : p.city
          ? `Thank you, note kar liya. ${p.pin} ${p.city} ka pincode hai. Wahan ka house ya flat number aur street kya hai?`
          : got.hinglish(p) + 'Aapka house ya flat number aur street kya hai?',
    hi: (p) =>
      p.whose
        ? 'कोई बात नहीं, मकान नंबर के बिना भी चलेगा। घर किसके नाम से जाना जाता है, और कौन सा गाँव या गली है?'
        : p.city
          ? `धन्यवाद, नोट कर लिया। ${p.pin} ${p.city} का पिनकोड है। वहाँ का मकान या फ़्लैट नंबर और गली क्या है?`
          : got.hi(p) + 'आपका मकान या फ़्लैट नंबर और गली क्या है?',
    ta: (p) =>
      p.whose
        ? 'பரவாயில்லை, வீட்டு எண் இல்லாமலும் வரலாம். அது யாருடைய வீடு, எந்த ஊர் அல்லது தெரு?'
        : p.city
          ? `நன்றி, குறித்துக்கொண்டேன். ${p.pin} என்பது ${p.city} பின்கோடு. அங்கே உங்கள் வீட்டு எண், தெரு பெயர் என்ன?`
          : got.ta(p) + 'உங்கள் வீட்டு எண், தெரு பெயர் என்ன?',
  },
  ask_landmark: {
    en: (p) => got.en(p) + 'Which landmark is close to you? A shop, temple or school, for example.',
    hinglish: (p) => got.hinglish(p) + 'Paas ka koi landmark bataiye, jaise koi dukaan, mandir ya school.',
    hi: (p) => got.hi(p) + 'पास का कोई लैंडमार्क बताइए, जैसे कोई दुकान, मंदिर या स्कूल।',
    ta: (p) => got.ta(p) + 'அருகிலுள்ள ஒரு லேண்ட்மார்க் சொல்லுங்கள், உதாரணமாக ஒரு கடை, கோவில் அல்லது பள்ளி.',
  },
  // `why`: the courier says that the pincode is wrong. The customer may have spoken only of the landmark.
  ask_pincode: {
    en: (p) =>
      got.en(p) +
      (p.unknown
        ? "No problem. It's printed on any bill or bank letter for your address, and a neighbour will know it too. Could you check and send it?"
        : p.why
          ? 'The pincode on your order looks wrong. Could you send the right 6-digit one?'
          : 'Could you also send the 6-digit pincode?'),
    hinglish: (p) =>
      got.hinglish(p) +
      (p.unknown
        ? 'Koi baat nahi. Bijli ke bill ya bank ki chitthi par likha hota hai, ya padosi se pooch lijiye. Dekhkar bhej dijiye.'
        : p.why
          ? 'Order par jo pincode hai woh galat lag raha hai. Sahi 6 digit ka pincode bhej dijiye.'
          : '6 digit ka pincode bhi bhej dijiye.'),
    hi: (p) =>
      got.hi(p) +
      (p.unknown
        ? 'कोई बात नहीं। बिजली के बिल या बैंक की चिट्ठी पर लिखा होता है, या पड़ोसी से पूछ लीजिए। देखकर भेज दीजिए।'
        : p.why
          ? 'ऑर्डर पर जो पिनकोड है वह गलत लग रहा है। सही 6 अंकों का पिनकोड भेज दीजिए।'
          : '6 अंकों का पिनकोड भी भेज दीजिए।'),
    ta: (p) =>
      got.ta(p) +
      (p.unknown
        ? 'பரவாயில்லை. மின் கட்டண பில் அல்லது வங்கிக் கடிதத்தில் இருக்கும், பக்கத்து வீட்டிலும் கேட்கலாம். பார்த்து அனுப்புங்கள்.'
        : p.why
          ? 'ஆர்டரில் உள்ள பின்கோடு தவறாகத் தெரிகிறது. சரியான 6 இலக்கப் பின்கோடை அனுப்புங்கள்.'
          : '6 இலக்கப் பின்கோடையும் அனுப்புங்கள்.'),
  },
  pincode_invalid: {
    en: (p) => `${p.pin} doesn't look like a valid pincode: it has 6 digits and doesn't start with 0. Could you check it and send it again?`,
    hinglish: (p) => `${p.pin} sahi pincode nahi lag raha: pincode 6 digit ka hota hai aur 0 se shuru nahi hota. Ek baar dekhkar phir bhej dijiye.`,
    hi: (p) => `${p.pin} सही पिनकोड नहीं लग रहा: पिनकोड 6 अंकों का होता है और 0 से शुरू नहीं होता। एक बार देखकर फिर भेज दीजिए।`,
    ta: (p) => `${p.pin} சரியான பின்கோடாகத் தெரியவில்லை: பின்கோடு 6 இலக்கங்கள் கொண்டது, 0-வில் தொடங்காது. ஒருமுறை பார்த்து மீண்டும் அனுப்புங்கள்.`,
  },
  pincode_unserviceable: {
    en: (p) => `Sorry, we don't deliver to pincode ${p.pin} yet. Could you check it, or send another address?`,
    hinglish: (p) => `Sorry, pincode ${p.pin} par abhi hamari delivery nahi hai. Ek baar check kar lijiye, ya koi doosra address bhej dijiye.`,
    hi: (p) => `माफ़ कीजिए, पिनकोड ${p.pin} पर अभी हमारी डिलीवरी नहीं है। एक बार देख लीजिए, या कोई दूसरा पता भेज दीजिए।`,
    ta: (p) => `மன்னிக்கவும், பின்கோடு ${p.pin} பகுதிக்கு இப்போது டெலிவரி இல்லை. ஒருமுறை சரிபாருங்கள், அல்லது வேறு முகவரி அனுப்புங்கள்.`,
  },
  // `city`: only when the new pincode is of another city than the one on the order.
  confirm_address: {
    en: (p) =>
      `${p.day ? `Noted, ${p.day}. We'll pick the time right after this. ` : ''}Let me read that back: ${p.line1}${p.landmark ? `, landmark ${p.landmark}` : ''}, pincode ${p.pincode}${p.city ? `, ${p.city}` : ''}.${p.date ? ` We'll come there ${p.date}, in the ${p.slot}.` : ''} Is that right?`,
    hinglish: (p) =>
      `${p.day ? `Ji, ${p.day} note kar liya, time iske baad tay karte hain. ` : ''}Ek baar dekh lijiye: ${p.line1}${p.landmark ? `, landmark ${p.landmark}` : ''}, pincode ${p.pincode}${p.city ? `, ${p.city}` : ''}.${p.date ? ` Wahan ${p.date}, ${p.slot} ko aayenge.` : ''} Sahi hai?`,
    hi: (p) =>
      `${p.day ? `जी, ${p.day} नोट कर लिया, समय इसके बाद तय करते हैं। ` : ''}एक बार देख लीजिए: ${p.line1}${p.landmark ? `, लैंडमार्क ${p.landmark}` : ''}, पिनकोड ${p.pincode}${p.city ? `, ${p.city}` : ''}।${p.date ? ` वहाँ ${p.date} ${p.slot} आएँगे।` : ''} सही है?`,
    ta: (p) =>
      `${p.day ? `சரி, ${p.day} குறித்துக்கொண்டோம், நேரத்தை இதற்குப் பிறகு முடிவு செய்யலாம். ` : ''}ஒருமுறை சரிபார்த்துச் சொல்லுங்கள்: ${p.line1}${p.landmark ? `, லேண்ட்மார்க் ${p.landmark}` : ''}, பின்கோடு ${p.pincode}${p.city ? `, ${p.city}` : ''}.${p.date ? ` அங்கே ${p.date} ${p.slot} டெலிவரிக்கு வருகிறோம்.` : ''} சரியா?`,
  },
  // In front of "and your delivery is booked for ...": the same yes covered both.
  saved_address: {
    en: () => 'Your address is updated.',
    hinglish: () => 'Aapka address update ho gaya hai.',
    hi: () => 'आपका पता अपडेट हो गया है।',
    ta: () => 'உங்கள் முகவரியை மாற்றிவிட்டோம்.',
  },
  done_address: {
    en: () => 'Thank you, your address is updated. The next delivery will go there.',
    hinglish: () => 'Thank you, aapka address update ho gaya hai. Agli delivery isi address par aayegi.',
    hi: () => 'धन्यवाद, आपका पता अपडेट हो गया है। अगली डिलीवरी इसी पते पर आएगी।',
    ta: () => 'நன்றி, உங்கள் முகவரியை மாற்றிவிட்டோம். அடுத்த டெலிவரி இந்த முகவரிக்கு வரும்.',
  },
  confirm_prepaid: {
    en: (p) =>
      `${p.day ? `Noted, ${p.day}. We'll pick the time right after this. ` : ''}So you'd pay ₹${p.amount} online instead of cash, with a payment link from Dellivery.${p.date ? ` And we'd come ${p.date}, in the ${p.slot}. Shall I set this up?` : ' Shall I switch it?'}`,
    hinglish: (p) =>
      `${p.day ? `Ji, ${p.day} note kar liya, time iske baad tay karte hain. ` : ''}Toh ₹${p.amount} cash ki jagah online dene hain, payment link Dellivery se aayega.${p.date ? ` Delivery ${p.date}, ${p.slot} ko aayegi. Aisa kar dein?` : ' Online payment par switch kar dein?'}`,
    hi: (p) =>
      `${p.day ? `जी, ${p.day} नोट कर लिया, समय इसके बाद तय करते हैं। ` : ''}₹${p.amount} कैश के बजाय ऑनलाइन देना चाहेंगे${p.date ? `, और डिलीवरी ${p.date} ${p.slot}` : ''}? पेमेंट लिंक Dellivery से आएगा।`,
    ta: (p) =>
      `${p.day ? `சரி, ${p.day} குறித்துக்கொண்டோம், நேரத்தை இதற்குப் பிறகு முடிவு செய்யலாம். ` : ''}₹${p.amount} தொகையை கேஷுக்குப் பதிலாக ஆன்லைனில் கட்டும்படி ${p.date ? `மாற்றி, ${p.date} ${p.slot} டெலிவரிக்கு வரலாமா` : 'மாற்றட்டுமா'}? பேமெண்ட் லிங்க் Dellivery-யிடமிருந்து வரும்.`,
  },
  done_prepaid: {
    en: () => 'Done, your order is on online payment now. The payment link will reach you shortly.',
    hinglish: () => 'Ho gaya, aapka order ab online payment par hai. Payment link thodi der mein aa jayega.',
    hi: () => 'हो गया, आपका ऑर्डर अब ऑनलाइन पेमेंट पर है। पेमेंट लिंक थोड़ी देर में आ जाएगा।',
    ta: () => 'உங்கள் ஆர்டரை ஆன்லைன் பேமெண்ட்டுக்கு மாற்றிவிட்டோம். பேமெண்ட் லிங்க் விரைவில் வரும்.',
  },
  // They asked something of the courier, but only a booking could carry it. The chat is on the desk's list (`finalize` in outcome.ts).
  note_to_team: {
    en: (p) => `I've also passed your note to our team: ${p.notes}.`,
    hinglish: (p) => `Aapka note bhi team ko de diya hai: ${p.notes}.`,
    hi: (p) => `आपका नोट भी टीम को दे दिया है: ${p.notes}।`,
    ta: (p) => `உங்கள் குறிப்பையும் எங்கள் குழுவிடம் கொடுத்துள்ளோம்: ${p.notes}.`,
  },
  note_read: {
    en: (p) => `Yes, it's in the note for the courier: ${p.notes}.`,
    hinglish: (p) => `Ji, courier ke note mein likha hai: ${p.notes}.`,
    hi: (p) => `जी, कूरियर के नोट में लिखा है: ${p.notes}।`,
    ta: (p) => `ஆமாம், கூரியருக்கான குறிப்பில் உள்ளது: ${p.notes}.`,
  },
  // After an address or a payment switch: the parcel comes without a day too, but they may name one.
  offer_visit: {
    en: () => "If a particular day suits you, tell me the day and time and I'll book it.",
    hinglish: () => 'Kisi khaas din chahiye toh din aur time bata dijiye, hum book kar denge.',
    hi: () => 'किसी ख़ास दिन चाहिए तो दिन और समय बता दीजिए, हम बुक कर देंगे।',
    ta: () => 'குறிப்பிட்ட ஒரு நாளில் வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள், புக் செய்கிறோம்.',
  },
  prepaid_unavailable: {
    en: (p) => `Sorry, online payment isn't available for this order.${p.open ? '' : ' ' + QUESTION.when.en}`,
    hinglish: (p) => `Sorry, is order par online payment nahi ho sakta.${p.open ? '' : ' ' + QUESTION.when.hinglish}`,
    hi: (p) => `माफ़ कीजिए, इस ऑर्डर पर ऑनलाइन पेमेंट नहीं हो सकता।${p.open ? '' : ' ' + QUESTION.when.hi}`,
    ta: (p) => `மன்னிக்கவும், இந்த ஆர்டருக்கு ஆன்லைனில் பணம் செலுத்த முடியாது.${p.open ? '' : ' ' + QUESTION.when.ta}`,
  },
  prepaid_already: {
    en: (p) => `This order is already on online payment, so you need no cash at the door.${p.open ? '' : ' ' + QUESTION.when.en}`,
    hinglish: (p) => `Yeh order pehle se online payment par hai, cash nahi dena hai.${p.open ? '' : ' ' + QUESTION.when.hinglish}`,
    hi: (p) => `यह ऑर्डर पहले से ऑनलाइन पेमेंट पर है, कैश नहीं देना है।${p.open ? '' : ' ' + QUESTION.when.hi}`,
    ta: (p) => `இந்த ஆர்டர் ஏற்கனவே ஆன்லைன் பேமெண்ட்டில் உள்ளது, கேஷ் கொடுக்க வேண்டியதில்லை.${p.open ? '' : ' ' + QUESTION.when.ta}`,
  },
  confirm_rto: {
    en: (p) => `Shall I cancel the delivery and return the order to ${p.brand}?`,
    hinglish: (p) => `Delivery cancel karke order ${p.brand} ko wapas bhej dein?`,
    hi: (p) => `डिलीवरी कैंसिल करके ऑर्डर ${p.brand} को वापस भेज दें?`,
    ta: (p) => `டெலிவரியை கேன்சல் செய்து ஆர்டரை ${p.brand}-க்குத் திருப்பி அனுப்பிவிடட்டுமா?`,
  },
  // "Send it" after "shall we send it back?": to them, or back? A yes answers neither, so each has its own word.
  keep_or_return: {
    en: (p) => `Just so I get this right: shall we deliver it to you, or return it to ${p.brand}? Please reply DELIVER or RETURN.`,
    hinglish: (p) => `Ek baat pakki kar dein: order aapko deliver karein, ya ${p.brand} ko wapas bhejein? "Deliver" ya "wapas" likh dijiye.`,
    hi: (p) => `एक बात पक्की कर दें: ऑर्डर आपको डिलीवर करें, या ${p.brand} को वापस भेजें? "डिलीवर" या "वापस" लिख दीजिए।`,
    ta: (p) =>
      `ஒன்றை மட்டும் உறுதி செய்துகொள்கிறோம்: ஆர்டரை உங்களுக்கு டெலிவரி செய்யவா, அல்லது ${p.brand}-க்குத் திருப்பி அனுப்பவா? "டெலிவரி" அல்லது "திருப்பி" என்று சொல்லுங்கள்.`,
  },
  done_rto: {
    en: (p) => `Done. The delivery is cancelled, and the order is going back to ${p.brand}. ${p.more || 'Thank you.'}`,
    hinglish: (p) => `Ho gaya. Delivery cancel kar di hai, order ${p.brand} ko wapas chala jayega. ${p.more || 'Thank you.'}`,
    hi: (p) => `हो गया। डिलीवरी कैंसिल कर दी है, ऑर्डर ${p.brand} को वापस चला जाएगा। ${p.more || 'धन्यवाद।'}`,
    ta: (p) => `டெலிவரியை கேன்சல் செய்துவிட்டோம், ஆர்டர் ${p.brand}-க்குத் திரும்பிச் சென்றுவிடும். ${p.more || 'நன்றி.'}`,
  },
  optout_done: {
    en: (p) =>
      `Okay, you won't get any more delivery messages from us.${p.unbooked ? ` Nothing has been booked. For that, please contact ${p.unbooked}.` : ''} Thank you.`,
    hinglish: (p) =>
      `Theek hai, ab hum aapko delivery ke messages nahi bhejenge.${p.unbooked ? ` Abhi kuch book nahi hua hai. Uske liye ${p.unbooked} par contact kijiye.` : ''} Thank you.`,
    hi: (p) => `ठीक है, अब हम आपको डिलीवरी के मैसेज नहीं भेजेंगे।${p.unbooked ? ` अभी कुछ बुक नहीं हुआ है। उसके लिए ${p.unbooked} पर संपर्क कीजिए।` : ''} धन्यवाद।`,
    ta: (p) =>
      `சரி, டெலிவரி மெசேஜ்களை இனி உங்களுக்கு அனுப்ப மாட்டோம்.${p.unbooked ? ` இப்போது எதுவும் புக் ஆகவில்லை. அதற்கு ${p.unbooked}-ஐத் தொடர்பு கொள்ளுங்கள்.` : ''} நன்றி.`,
  },
  close_abuse: {
    en: (p) =>
      `I'm sorry for the trouble. I won't message you about this order again. If you need help with this order, our support team is here for you: ${p.contact}.`,
    hinglish: (p) =>
      `Aapko jo pareshani hui, uske liye sorry. Is order ke baare mein ab aapko message nahi karenge. Is order mein madad chahiye toh hamari support team se contact kijiye: ${p.contact}.`,
    hi: (p) =>
      `आपको जो परेशानी हुई, उसके लिए माफ़ कीजिए। इस ऑर्डर के बारे में अब आपको मैसेज नहीं करेंगे। इस ऑर्डर में मदद चाहिए तो हमारी सपोर्ट टीम से बात कीजिए: ${p.contact}।`,
    ta: (p) =>
      `சிரமத்திற்கு மன்னிக்கவும். இந்த ஆர்டர் பற்றி இனி மெசேஜ் அனுப்ப மாட்டோம். உதவி தேவைப்பட்டால் எங்கள் வாடிக்கையாளர் சேவைக் குழுவைத் தொடர்பு கொள்ளுங்கள்: ${p.contact}.`,
  },
  no_promise: {
    en: (p) =>
      `Sorry, I can't change the price or the charges on this order. I can bring it at a time that suits you${p.rto ? ', or send it back' : ''}. What would you prefer?`,
    hinglish: (p) =>
      `Sorry, is order ka price ya charges hum badal nahi sakte. Haan, aapke time par la sakte hain${p.rto ? ', ya order wapas bhej sakte hain' : ''}. Bataiye, kya karein?`,
    hi: (p) =>
      `माफ़ कीजिए, हम इस ऑर्डर का दाम नहीं बदल सकते, न ही कोई चार्ज हटा सकते हैं। हम आपके समय पर ला सकते हैं${p.rto ? ', या ऑर्डर वापस भेज सकते हैं' : ''}। बताइए, क्या करें?`,
    ta: (p) =>
      `மன்னிக்கவும், இந்த ஆர்டரின் விலையையோ கட்டணத்தையோ எங்களால் மாற்ற முடியாது. உங்களுக்கு வசதியான நேரத்தில் டெலிவரி செய்யலாம்${p.rto ? ', அல்லது ஆர்டரைத் திருப்பி அனுப்பலாம்' : ''}. உங்களுக்கு எது வசதி?`,
  },
  // They ask once more: the same no, without the same sentence.
  no_promise_again: {
    en: (p) =>
      `I know that's not what you hoped for, but ${p.brand} sets the price, not us. ${p.rto ? 'Shall we bring the order, or would you rather send it back?' : 'When should we bring it?'}`,
    hinglish: (p) =>
      `Samajh sakte hain, par price ${p.brand} tay karta hai, hum nahi. ${p.rto ? 'Order le aayein, ya wapas bhejna hai?' : 'Toh order kab le aayein?'}`,
    hi: (p) => `समझ सकते हैं, पर दाम ${p.brand} तय करता है, हम नहीं। ${p.rto ? 'ऑर्डर ले आएँ, या वापस भेजना है?' : 'तो ऑर्डर कब ले आएँ?'}`,
    ta: (p) =>
      `புரிகிறது, ஆனால் விலையை ${p.brand} தான் முடிவு செய்கிறது, நாங்கள் இல்லை. ${p.rto ? 'ஆர்டரைக் கொண்டு வரலாமா, இல்லை திருப்பி அனுப்ப வேண்டுமா?' : 'எப்போது கொண்டு வரலாம்?'}`,
  },
  // The same after the outcome is saved: there is nothing left to choose.
  no_promise_short: {
    en: () => "Sorry, I can't change the price or the charges on this order.",
    hinglish: () => 'Sorry, is order ka price ya charges hum badal nahi sakte.',
    hi: () => 'माफ़ कीजिए, हम इस ऑर्डर का दाम नहीं बदल सकते, न ही कोई चार्ज हटा सकते हैं।',
    ta: () => 'மன்னிக்கவும், இந்த ஆர்டரின் விலையையோ கட்டணத்தையோ எங்களால் மாற்ற முடியாது.',
  },
  redirect: {
    en: (p) => `Sorry, I don't have an answer to that here. ${p.question}`,
    hinglish: (p) => `Sorry, iska jawab yahan hamare paas nahi hai. ${p.question}`,
    hi: (p) => `माफ़ कीजिए, इसका जवाब यहाँ हमारे पास नहीं है। ${p.question}`,
    ta: (p) => `மன்னிக்கவும், அதற்கு இங்கே எங்களிடம் பதில் இல்லை. ${p.question}`,
  },
  clarify: {
    en: (p) => `Sorry, I didn't quite get that. ${p.question}`,
    hinglish: (p) => `Sorry, yeh theek se samajh nahi aaya. ${p.question}`,
    hi: (p) => `माफ़ कीजिए, आपकी बात ठीक से समझ नहीं आई। ${p.question}`,
    ta: (p) => `மன்னிக்கவும், சரியாகப் புரியவில்லை. ${p.question}`,
  },
  // A yes was in it, and more that we could not read. A wrong yes is worse than one more question.
  yes_heard: {
    en: (p) => `${p.doubt ? "You don't sound sure yet. That's fine, another day works too." : "Sorry, I didn't follow the last part."} ${p.question}`,
    hinglish: (p) =>
      `${p.doubt ? 'Lagta hai abhi pakka nahi hai. Koi baat nahi, doosra din bhi ho sakta hai.' : 'Sorry, aakhri baat theek se samajh nahi aayi.'} ${p.question}`,
    hi: (p) => `${p.doubt ? 'लगता है अभी पक्का नहीं है। कोई बात नहीं, दूसरा दिन भी हो सकता है।' : 'माफ़ कीजिए, आख़िरी बात ठीक से समझ नहीं आई।'} ${p.question}`,
    ta: (p) =>
      p.doubt
        ? `இன்னும் உறுதியாகத் தெரியவில்லை போல. பரவாயில்லை, வேறு நாளும் வரலாம். ${p.question}`
        : `மன்னிக்கவும், கடைசியாகச் சொன்னது புரியவில்லை. ${p.question}`,
  },
  yes_heard_again: {
    en: (p) => `Let me just make sure. ${p.question} A simple YES is enough.`,
    hinglish: (p) => `Bas pakka karna tha. ${p.question} Sirf "haan" likhna kaafi hai.`,
    hi: (p) => `बस पक्का करना था। ${p.question} सिर्फ़ "हाँ" लिखना काफ़ी है।`,
    ta: (p) => `ஒருமுறை உறுதி செய்துகொள்கிறேன். ${p.question} "ஆமா" என்று மட்டும் சொன்னால் போதும்.`,
  },
  // The second time, in other words, and with the way to a person. The same sentence twice reads like a machine.
  clarify_again: {
    en: (p) => `I'm still not sure what you need. ${p.question} Or reply AGENT, and someone from our team will join you here.`,
    hinglish: (p) => `Abhi bhi theek se samajh nahi aaya. ${p.question} Chahein toh AGENT likhiye, hamari team se koi yahin baat karega.`,
    hi: (p) => `अब भी ठीक से समझ नहीं आया। ${p.question} चाहें तो AGENT लिखिए, हमारी टीम से कोई यहीं बात करेगा।`,
    ta: (p) => `இன்னும் சரியாகப் புரியவில்லை. ${p.question} இல்லையென்றால் AGENT என்று அனுப்புங்கள், எங்கள் குழுவிலிருந்து ஒருவர் இங்கே பேசுவார்.`,
  },
  handoff: {
    en: () => "I'm asking someone from our team to help you. They'll reply right here.",
    hinglish: () => 'Hum apni team se kisi ko bula rahe hain, woh yahin aapko reply karenge.',
    hi: () => 'हम अपनी टीम से किसी को बुला रहे हैं, वे यहीं आपको जवाब देंगे।',
    ta: () => 'எங்கள் வாடிக்கையாளர் சேவைக் குழுவிலிருந்து ஒருவர் உங்களுக்கு உதவுவார், இங்கேயே பதில் அளிப்பார்.',
  },
  // They need a day we cannot book, twice said. A person looks for a way.
  handoff_later_day: {
    en: () => "I can't book that far ahead, so I've asked someone from our team to look at the day you want. They'll reply right here.",
    hinglish: () => 'Itne aage ki booking yahan se nahi ho sakti, isliye aapka din team ko bata diya hai. Reply yahin aayega.',
    hi: () => 'इतने आगे की बुकिंग यहाँ से नहीं हो सकती, इसलिए आपका दिन टीम को बता दिया है। जवाब यहीं आएगा।',
    ta: () => 'அவ்வளவு நாள் தள்ளி இங்கே புக் செய்ய முடியாது, அதனால் நீங்கள் கேட்ட நாளை எங்கள் குழுவிடம் சொல்லியுள்ளோம். பதில் இங்கேயே வரும்.',
  },
  // They write again before anyone from the desk has answered. Said once, then we stay quiet.
  team_has_it: {
    en: () => 'Our team has your chat and will reply here. If there is anything else they should know, just write it.',
    hinglish: () => 'Aapki chat hamari team ke paas hai, reply yahin aayega. Kuch aur batana ho toh likh dijiye.',
    hi: () => 'आपकी चैट हमारी टीम के पास है, जवाब यहीं आएगा। कुछ और बताना हो तो लिख दीजिए।',
    ta: () => 'உங்கள் சாட் எங்கள் குழுவிடம் உள்ளது, பதில் இங்கேயே வரும். வேறு ஏதாவது சொல்ல வேண்டுமென்றால் எழுதுங்கள்.',
  },
  reminder: {
    en: (p) => `Just checking in about your ${p.brand} order. ${p.question} ${STOP_HINT.en}`,
    hinglish: (p) => `Aapke ${p.brand} order ke baare mein ek baar phir message kar rahe hain. ${p.question} ${STOP_HINT.hinglish}`,
    hi: (p) => `आपके ${p.brand} ऑर्डर के बारे में एक बार फिर मैसेज कर रहे हैं। ${p.question} ${STOP_HINT.hi}`,
    ta: (p) => `உங்கள் ${p.brand} ஆர்டர் பற்றி மீண்டும் ஒருமுறை கேட்கிறோம். ${p.question} ${STOP_HINT.ta}`,
  },
  already_resolved: {
    en: (p) =>
      `${p.now || 'This is already saved in our system.'} I can't change it from here, so I've passed your message to our team. They'll reply here.`,
    hinglish: (p) =>
      `${p.now || 'Yeh hamare system mein save ho chuka hai.'} Yahan se ise badal nahi sakte, isliye aapki baat team tak pahuncha di hai. Reply yahin aayega.`,
    hi: (p) => `${p.now || 'यह हमारे सिस्टम में सेव हो चुका है।'} यहाँ से इसे बदल नहीं सकते, इसलिए आपकी बात टीम तक पहुँचा दी है। जवाब यहीं आएगा।`,
    ta: (p) => `${p.now || 'இது ஏற்கனவே பதிவாகிவிட்டது.'} இங்கிருந்து மாற்ற முடியாது, அதனால் உங்கள் மெசேஜை எங்கள் குழுவுக்கு அனுப்பியுள்ளோம். பதில் இங்கேயே வரும்.`,
  },
  // They said yes, and the TMS holds another plan than this. "Already saved" would sound like theirs.
  not_saved_other: {
    en: () => "I couldn't save this, because something else is already recorded for this order.",
    hinglish: () => 'Yeh save nahi ho paya, kyunki is order par pehle se kuch aur darj hai.',
    hi: () => 'यह सेव नहीं हो पाया, क्योंकि इस ऑर्डर पर पहले से कुछ और दर्ज है।',
    ta: () => 'இதைப் பதிவு செய்ய முடியவில்லை, ஏனெனில் இந்த ஆர்டரில் ஏற்கனவே வேறொன்று பதிவாகியுள்ளது.',
  },
  // The order is on online payment, and now they would rather pay cash.
  cash_again: {
    en: () =>
      "This order is on online payment now, and I can't switch it back from here. I've told our team that you'd rather pay cash. They'll reply here.",
    hinglish: () =>
      'Yeh order ab online payment par hai, aur yahan se ise wapas cash par nahi kar sakte. Team ko bata diya hai ki aap cash dena chahte hain, reply yahin aayega.',
    hi: () => 'यह ऑर्डर अब ऑनलाइन पेमेंट पर है, और यहाँ से इसे वापस कैश पर नहीं कर सकते। टीम को बता दिया है कि आप कैश देना चाहते हैं, जवाब यहीं आएगा।',
    ta: () =>
      'இந்த ஆர்டர் இப்போது ஆன்லைன் பேமெண்ட்டில் உள்ளது, இங்கிருந்து அதைக் கேஷுக்கு மாற்ற முடியாது. நீங்கள் கேஷ் கொடுக்க விரும்புவதை எங்கள் குழுவிடம் சொல்லிவிட்டோம், பதில் இங்கேயே வரும்.',
  },
  passed_on: {
    en: () => "I've passed that on to our team. They'll reply here.",
    hinglish: () => 'Aapki baat team tak pahuncha di hai, reply yahin aayega.',
    hi: () => 'आपकी बात टीम तक पहुँचा दी है, जवाब यहीं आएगा।',
    ta: () => 'உங்கள் மெசேஜை எங்கள் குழுவுக்கு அனுப்பியுள்ளோம், பதில் இங்கேயே வரும்.',
  },
  write_pending: {
    en: () => "Thanks, I've noted that. I'll confirm here as soon as it's in our system.",
    hinglish: () => 'Thank you, humne note kar liya hai. System mein aate hi yahan confirm karenge.',
    hi: () => 'धन्यवाद, हमने नोट कर लिया है। सिस्टम में आते ही यहाँ बता देंगे।',
    ta: () => 'நன்றி, குறித்துக்கொண்டோம். எங்கள் சிஸ்டத்தில் பதிவானதும் இங்கே சொல்கிறோம்.',
  },
  write_failed: {
    en: () => "Sorry, I couldn't save that just now. Someone from our team will take it from here.",
    hinglish: () => 'Sorry, yeh abhi save nahi ho paya. Aage hamari team aapki madad karegi.',
    hi: () => 'माफ़ कीजिए, यह अभी सेव नहीं हो पाया। आगे हमारी टीम आपकी मदद करेगी।',
    ta: () => 'மன்னிக்கவும், இதை இப்போது பதிவு செய்ய முடியவில்லை. எங்கள் குழு தொடர்ந்து உதவும்.',
  },
  cancelled_pending: {
    en: (p) => `No problem, nothing is changed. ${p.question}`,
    hinglish: (p) => `Koi baat nahi, kuch badla nahi hai. ${p.question}`,
    hi: (p) => `कोई बात नहीं, कुछ बदला नहीं है। ${p.question}`,
    ta: (p) => `பரவாயில்லை, எதையும் மாற்றவில்லை. ${p.question}`,
  },
  ...ANSWERS,
  ...CALL_LINES,
} satisfies Record<string, Tpl>;

export type TemplateKey = keyof typeof TEMPLATES;

export function render(key: TemplateKey, lang: Lang, params: P = {}): string {
  return TEMPLATES[key][lang](params);
}

/** Used by the lint test: every opener and template, in every language, with dummy values. */
export function allRenderedTemplates(): { key: string; lang: Lang; text: string }[] {
  const langs: Lang[] = ['en', 'hinglish', 'hi', 'ta'];
  const dummy: P = {
    date: 'D',
    slot: 'S',
    pin: '000000',
    city: 'Pune',
    line1: 'L',
    landmark: 'M',
    pincode: '000000',
    amount: 1,
    brand: 'B',
    question: 'Q',
    contact: 'C',
    item: 'I',
    awb4: '0000',
    attempt: 'A',
    why: 'W',
    days: 'D',
    slots: 'S',
    last: 'D',
    online: 'O',
    rto: 'R',
    call: 'C',
    asked: 'X',
    key: '1',
    also: 'A',
    notes: 'N',
    more: '',
    hours: 'H',
    now: 'W',
  };
  const out: { key: string; lang: Lang; text: string }[] = [];
  for (const lang of langs) {
    // Twice: with every value there, and without the ones that may be missing, because the sentence says something else then.
    for (const key of Object.keys(TEMPLATES) as TemplateKey[])
      for (const values of [
        dummy,
        {
          ...dummy,
          amount: '',
          online: '',
          rto: '',
          call: '',
          also: '',
          ...(!['note_to_team', 'note_read'].includes(key) && { notes: '' }),
          more: 'M',
          now: '',
          ...(/^(recap|confirm)_(address|prepaid)$/.test(key) && { date: '', amount: '1' }),
        },
      ])
        out.push({ key, lang, text: render(key, lang, values) });
    for (const kind of Object.keys(NUDGE) as QuestionKind[])
      NUDGE[kind][lang].forEach((text, i) => out.push({ key: `nudge_${kind}_${i}`, lang, text }));
    for (const kind of Object.keys(WHY) as OpenerKind[])
      for (const allowed of [['prepaid', 'rto'], []]) {
        out.push({
          key: 'opener_' + kind,
          lang,
          text: renderOpener(kind, lang, { name: 'Asha', brand: 'B', amount: 1, tone: 'friendly', attempt: 'A', allowed }),
        });
      }
  }
  return out;
}
