// The answers to everyday talk (nlu/talk.ts): a greeting, "who is this?", "how much do I pay?", a complaint.
// templates.ts spreads them into TEMPLATES, so `render` stays the only door for customer text and the
// lint test reads these sentences like all the others. Every fact in them comes from the shipment.
import type { Note } from '../nlu/notes.ts';
import type { Lang, Slot } from '../types.ts';
import type { Tpl } from './labels.ts';

/**
 * What the customer still owes at the door. `amount` is empty once the order is on online payment, `gone` is set once it goes back.
 * `switching`: we are agreeing on online payment, so no sentence speaks of cash at the door any more.
 */
const TO_PAY: Tpl = {
  en: (p) =>
    p.gone
      ? 'Nothing at all: the order is going back.'
      : p.switching
        ? `The amount is ₹${p.amount}.`
        : p.amount
          ? `It's ₹${p.amount}, in cash, when we deliver.`
          : "This order is on online payment, so there's no cash to pay at the door.",
  hinglish: (p) =>
    p.gone
      ? 'Kuch nahi dena hai, order wapas ja raha hai.'
      : p.switching
        ? `Amount ₹${p.amount} hai.`
        : p.amount
          ? `Delivery ke time ₹${p.amount} cash dena hai.`
          : 'Yeh order online payment par hai, delivery ke time cash nahi dena hai.',
  hi: (p) =>
    p.gone
      ? 'कुछ नहीं देना है, ऑर्डर वापस जा रहा है।'
      : p.switching
        ? `रकम ₹${p.amount} है।`
        : p.amount
          ? `डिलीवरी के समय ₹${p.amount} कैश देना है।`
          : 'यह ऑर्डर ऑनलाइन पेमेंट पर है, डिलीवरी के समय कैश नहीं देना है।',
  ta: (p) =>
    p.gone
      ? 'எதுவும் கொடுக்க வேண்டாம், ஆர்டர் திரும்பிப் போகிறது.'
      : p.switching
        ? `தொகை ₹${p.amount}.`
        : p.amount
          ? `டெலிவரியின் போது ₹${p.amount} கேஷாகக் கொடுக்க வேண்டும்.`
          : 'இந்த ஆர்டர் ஆன்லைன் பேமெண்ட்டில் உள்ளது, டெலிவரியின் போது கேஷ் கொடுக்க வேண்டியதில்லை.',
};
/** True by construction: no template asks for any of these. */
const NEVER_ASKED: Record<Lang, string> = {
  en: "We'll never ask you for a card number, UPI PIN or OTP here.",
  hinglish: 'Yahan hum kabhi card number, UPI PIN ya OTP nahi maangte.',
  hi: 'यहाँ हम कभी कार्ड नंबर, UPI पिन या OTP नहीं माँगते।',
  ta: 'கார்டு நம்பர், UPI பின், OTP எதையும் இங்கே நாங்கள் கேட்க மாட்டோம்.',
};

/** The notes for the courier, in the words we use with the customer. */
const NOTE_WORDS: Record<Lang, Record<Note, string>> = {
  en: {
    no_call: 'no phone call',
    call_first: 'call you first',
    no_bell: "don't ring the bell",
    bell: 'ring the bell loudly',
    knock: 'knock on the door',
    care: 'handle with care',
    other_rider: 'send someone else if possible',
    receiver: 'somebody else will receive it',
    only_me: 'hand it only to you',
    dog: 'there is a dog',
    no_lift: 'the lift is not working',
    new_number: 'your phone number has changed',
    gate: 'the gate or floor you named',
  },
  hinglish: {
    no_call: 'call na karein',
    call_first: 'pehle call karein',
    no_bell: 'bell na bajayein',
    bell: 'bell zor se bajayein',
    knock: 'darwaza khatkhatayein',
    care: 'sambhal kar laayein',
    other_rider: 'ho sake toh koi aur aaye',
    receiver: 'parcel koi aur lega',
    only_me: 'parcel sirf aapko dein',
    dog: 'wahan kutta hai',
    no_lift: 'lift nahi chal rahi',
    new_number: 'phone number badal gaya hai',
    gate: 'aapka bataya gate ya floor',
  },
  hi: {
    no_call: 'कॉल न करें',
    call_first: 'पहले कॉल करें',
    no_bell: 'घंटी न बजाएँ',
    bell: 'घंटी ज़ोर से बजाएँ',
    knock: 'दरवाज़ा खटखटाएँ',
    care: 'सँभालकर लाएँ',
    other_rider: 'हो सके तो कोई और आए',
    receiver: 'पार्सल कोई और लेगा',
    only_me: 'पार्सल सिर्फ़ आपको दें',
    dog: 'वहाँ कुत्ता है',
    no_lift: 'लिफ़्ट नहीं चल रही',
    new_number: 'फ़ोन नंबर बदल गया है',
    gate: 'आपका बताया गेट या फ़्लोर',
  },
  ta: {
    no_call: 'போன் செய்ய வேண்டாம்',
    call_first: 'முதலில் போன் செய்யவும்',
    no_bell: 'பெல் அடிக்க வேண்டாம்',
    bell: 'பெல்லைச் சத்தமாக அடிக்கவும்',
    knock: 'கதவைத் தட்டவும்',
    care: 'கவனமாகக் கொண்டு வரவும்',
    other_rider: 'முடிந்தால் வேறொருவர் வரவும்',
    receiver: 'பார்சலை வேறொருவர் வாங்குவார்',
    only_me: 'பார்சலை உங்களிடம் மட்டும் கொடுக்கவும்',
    dog: 'அங்கே நாய் இருக்கிறது',
    no_lift: 'லிஃப்ட் வேலை செய்யவில்லை',
    new_number: 'போன் நம்பர் மாறிவிட்டது',
    gate: 'நீங்கள் சொன்ன கேட் அல்லது மாடி',
  },
};
export const noteWords = (lang: Lang, notes: Note[]): string => notes.map((n) => NOTE_WORDS[lang][n]).join(', ');
/** The hours of a slot (SLOT_ENDS_AT_HOUR in nlu/dates.ts), for "when exactly?" after the booking. */
export const HOURS: Record<Lang, Record<Slot, string>> = {
  en: { morning: 'before 12 noon', afternoon: 'between 12 and 4 pm', evening: 'between 4 and 8 pm' },
  hinglish: { morning: 'dopahar 12 baje se pehle', afternoon: '12 se 4 baje ke beech', evening: 'shaam 4 se 8 baje ke beech' },
  hi: { morning: 'दोपहर 12 बजे से पहले', afternoon: '12 से 4 बजे के बीच', evening: 'शाम 4 से 8 बजे के बीच' },
  ta: { morning: 'மதியம் 12 மணிக்கு முன்', afternoon: 'மதியம் 12 முதல் 4 மணிக்குள்', evening: 'மாலை 4 முதல் 8 மணிக்குள்' },
};

/** The answer only. The engine adds the question that is still open. */
export const ANSWERS = {
  talk_greeting: {
    en: () => 'Hello! Thanks for writing back.',
    hinglish: () => 'Namaste! Reply karne ke liye thank you.',
    hi: () => 'नमस्ते! जवाब देने के लिए धन्यवाद।',
    ta: () => 'வணக்கம்! பதில் அனுப்பியதற்கு நன்றி.',
  },
  talk_thanks: {
    en: () => "You're welcome!",
    hinglish: () => 'Ji, aapka bhi thank you!',
    hi: () => 'जी, धन्यवाद आपका!',
    ta: () => 'மிக்க மகிழ்ச்சி, நன்றி!',
  },
  // "Hmm", "??", an emoji. There is nothing to answer: only the open question follows.
  talk_nudge: { en: () => '', hinglish: () => '', hi: () => '', ta: () => '' },
  // It says that it is a machine, where the number comes from, and what it will never ask for: what a careful customer wants to know.
  talk_who: {
    en: (p) => `I'm the automated assistant of Dellivery, the courier for your ${p.brand} order. Your number came with the order. ${NEVER_ASKED.en}`,
    hinglish: (p) =>
      `Main Dellivery ka automated assistant hoon. Aapka ${p.brand} order hum la rahe hain, aur aapka number order ke saath aaya tha. ${NEVER_ASKED.hinglish}`,
    hi: (p) => `मैं Dellivery का ऑटोमेटेड असिस्टेंट हूँ। आपका ${p.brand} ऑर्डर हम ला रहे हैं, और आपका नंबर ऑर्डर के साथ आया था। ${NEVER_ASKED.hi}`,
    ta: (p) => `நான் Dellivery-யின் தானியங்கி உதவியாளர். உங்கள் ${p.brand} ஆர்டரை நாங்கள் கொண்டு வருகிறோம், உங்கள் நம்பர் ஆர்டருடன் வந்தது. ${NEVER_ASKED.ta}`,
  },
  talk_safe: {
    en: (p) =>
      `That's a fair question. This is Dellivery, the courier for your ${p.brand} order, tracking number ending ${p.awb4}. ${NEVER_ASKED.en}`,
    hinglish: (p) =>
      `Aapne sahi poochha. Yeh Dellivery hai, aapke ${p.brand} order ka courier. Tracking number ke aakhri 4 digit ${p.awb4} hain. ${NEVER_ASKED.hinglish}`,
    hi: (p) => `आपकी चिंता समझ सकते हैं। यह Dellivery है, आपके ${p.brand} ऑर्डर का कूरियर। ट्रैकिंग नंबर के आख़िरी 4 अंक ${p.awb4} हैं। ${NEVER_ASKED.hi}`,
    ta: (p) => `உங்கள் கவலை புரிகிறது. இது Dellivery, உங்கள் ${p.brand} ஆர்டரின் கூரியர். டிராக்கிங் எண்ணின் கடைசி 4 இலக்கங்கள் ${p.awb4}. ${NEVER_ASKED.ta}`,
  },
  // The item is named only here, when the customer asks. The opener does not: someone else may read the phone.
  talk_order: {
    en: (p) => `It's your ${p.brand} order${p.item ? ` (${p.item})` : ''}, tracking number ending ${p.awb4}. ${TO_PAY.en(p)}`,
    hinglish: (p) =>
      `Yeh aapka ${p.brand} order hai${p.item ? ` (${p.item})` : ''}, tracking number ke aakhri 4 digit ${p.awb4}. ${TO_PAY.hinglish(p)}`,
    hi: (p) => `यह आपका ${p.brand} ऑर्डर है${p.item ? ` (${p.item})` : ''}, ट्रैकिंग नंबर के आख़िरी 4 अंक ${p.awb4}। ${TO_PAY.hi(p)}`,
    ta: (p) => `இது உங்கள் ${p.brand} ஆர்டர்${p.item ? ` (${p.item})` : ''}, டிராக்கிங் எண்ணின் கடைசி 4 இலக்கங்கள் ${p.awb4}. ${TO_PAY.ta(p)}`,
  },
  talk_amount: TO_PAY,
  talk_status: {
    en: (p) => `Your order is with us and hasn't been delivered yet. ${p.why}`,
    hinglish: (p) => `Aapka order hamare paas hai, abhi deliver nahi hua hai. ${p.why}`,
    hi: (p) => `आपका ऑर्डर हमारे पास है, अभी डिलीवर नहीं हुआ है। ${p.why}`,
    ta: (p) => `உங்கள் ஆர்டர் எங்களிடம் உள்ளது, இன்னும் டெலிவரி ஆகவில்லை. ${p.why}`,
  },
  // The courier's reason, in the words of our first message.
  talk_why: { en: (p) => `${p.why}`, hinglish: (p) => `${p.why}`, hi: (p) => `${p.why}`, ta: (p) => `${p.why}` },
  // They did not follow us: the same thing once more, without any detail.
  talk_explain: {
    en: (p) => `Let me put it simply: we have your ${p.brand} order and want to bring it to you.`,
    hinglish: (p) => `Seedhi baat: aapka ${p.brand} order hamare paas hai, aur humein ise aap tak pahunchana hai.`,
    hi: (p) => `सीधी बात: आपका ${p.brand} ऑर्डर हमारे पास है, और हमें इसे आप तक पहुँचाना है।`,
    ta: (p) => `சுருக்கமாகச் சொன்னால்: உங்கள் ${p.brand} ஆர்டர் எங்களிடம் உள்ளது, அதை உங்களிடம் கொண்டு வந்து சேர்க்க வேண்டும்.`,
  },
  // "When will it come?", asked after the outcome is saved.
  status_booked: {
    en: (p) => `Your delivery is booked for ${p.date}, in the ${p.slot}.`,
    hinglish: (p) => `Aapki delivery ${p.date}, ${p.slot} ke liye book hai.`,
    hi: (p) => `आपकी डिलीवरी ${p.date}, ${p.slot} के लिए बुक है।`,
    ta: (p) => `${p.date} ${p.slot} உங்கள் ஆர்டர் டெலிவரிக்கு வரும்.`,
  },
  status_returning: {
    en: (p) => `The delivery is cancelled, and the order is going back to ${p.brand}.`,
    hinglish: (p) => `Delivery cancel ho chuki hai, order ${p.brand} ko wapas ja raha hai.`,
    hi: (p) => `डिलीवरी कैंसिल हो चुकी है, ऑर्डर ${p.brand} को वापस जा रहा है।`,
    ta: (p) => `டெலிவரி கேன்சல் ஆகிவிட்டது, ஆர்டர் ${p.brand}-க்குத் திரும்பிப் போகிறது.`,
  },
  // After a new address or a payment switch the parcel goes out again, but nobody has picked a day.
  status_no_day: {
    en: () => 'That is saved on your order. No day is fixed for the delivery yet.',
    hinglish: () => 'Yeh aapke order par save ho gaya hai. Delivery ka din abhi tay nahi hai.',
    hi: () => 'यह आपके ऑर्डर पर सेव हो गया है। डिलीवरी का दिन अभी तय नहीं है।',
    ta: () => 'இது உங்கள் ஆர்டரில் பதிவாகிவிட்டது. டெலிவரி நாள் இன்னும் முடிவாகவில்லை.',
  },
  // "When will they reply?", once our team has the chat. We do not know, and say so.
  status_team: {
    en: () => "I can't see when exactly, but our team has your message and the reply comes right here.",
    hinglish: () => 'Exact time yahan se nahi dikhta, par aapka message team ke paas hai aur reply yahin aayega.',
    hi: () => 'पक्का समय यहाँ से नहीं दिखता, पर आपका मैसेज टीम के पास है और जवाब यहीं आएगा।',
    ta: () => 'எப்போது என்று சரியாகத் தெரியவில்லை, ஆனால் உங்கள் மெசேஜ் எங்கள் குழுவிடம் உள்ளது, பதில் இங்கேயே வரும்.',
  },
  status_hours: {
    en: (p) => `${p.date ? `You can expect us ${p.date}` : 'You can expect us'}${p.date ? ',' : ''} ${p.hours}. I can't fix an exact time.`,
    hinglish: (p) => `Delivery ${p.date ? `${p.date}, ` : ''}${p.hours} aayegi. Exact time fix nahi ho sakta.`,
    hi: (p) => `डिलीवरी ${p.date ? `${p.date}, ` : ''}${p.hours} आएगी। पक्का समय तय नहीं हो सकता।`,
    ta: (p) => `${p.date ? `${p.date} ` : ''}${p.hours} வருவோம். சரியான நேரத்தை உறுதி சொல்ல முடியாது.`,
  },
  // The hours are how we read the three words (SLOT_ENDS_AT_HOUR in nlu/dates.ts). The TMS knows no exact hour, so we promise none.
  talk_window: {
    en: () => "Morning is before 12, afternoon is 12 to 4, and evening is 4 to 8 pm, the latest we come. I can't fix an exact hour.",
    hinglish: () =>
      'Subah matlab 12 baje se pehle, dopahar 12 se 4, aur shaam 4 se 8 baje; uske baad delivery nahi hoti. Exact time fix nahi ho sakta.',
    hi: () => 'सुबह यानी 12 बजे से पहले, दोपहर 12 से 4, और शाम 4 से 8 बजे; उसके बाद डिलीवरी नहीं होती। पक्का घंटा तय नहीं हो सकता।',
    ta: () => 'காலை என்றால் 12 மணிக்கு முன், மதியம் 12 முதல் 4 வரை, மாலை 4 முதல் 8 வரை. அதற்குப் பிறகு டெலிவரி இல்லை. சரியான நேரத்தை உறுதி சொல்ல முடியாது.',
  },
  talk_limits: {
    en: (p) => `I can book any day up to ${p.last}, except Sunday. Our system doesn't take bookings beyond 3 days.`,
    hinglish: (p) => `${p.last} tak ka koi bhi din book ho sakta hai, Sunday chhodkar. System 3 din se aage ki booking nahi leta.`,
    hi: (p) => `${p.last} तक का कोई भी दिन बुक हो सकता है, रविवार छोड़कर। सिस्टम 3 दिन से आगे की बुकिंग नहीं लेता।`,
    ta: (p) => `${p.last} வரை எந்த நாளும் புக் செய்யலாம், ஞாயிறு தவிர. 3 நாட்களுக்குப் பிறகான புக்கிங்கை சிஸ்டம் ஏற்காது.`,
  },
  // UPI at the door depends on the person who comes. We do not know, so we do not say yes. And the TMS knows cash or online, not half of each.
  talk_door_pay: {
    en: (p) =>
      p.switching
        ? `It's the full ₹${p.amount} through the payment link, not to the person at the door.`
        : p.amount
          ? `It has to be the full ₹${p.amount} one way: in cash at the door${p.online ? ', or online, which I can switch now' : ''}. I can't promise UPI or a card at the door.`
          : TO_PAY.en(p),
    hinglish: (p) =>
      p.switching
        ? `Poore ₹${p.amount} payment link se hi dene honge, delivery wale ko nahi.`
        : p.amount
          ? `Poore ₹${p.amount} ek hi tarike se dene honge: delivery ke time cash${p.online ? ', ya online, jo abhi switch ho sakta hai' : ''}. Delivery ke time UPI ya card chalega ya nahi, yeh hum pakka nahi keh sakte.`
          : TO_PAY.hinglish(p),
    hi: (p) =>
      p.switching
        ? `पूरे ₹${p.amount} पेमेंट लिंक से ही देने होंगे, डिलीवरी वाले को नहीं।`
        : p.amount
          ? `पूरे ₹${p.amount} एक ही तरीके से देने होंगे: डिलीवरी के समय कैश${p.online ? ', या ऑनलाइन, जो अभी स्विच हो सकता है' : ''}। डिलीवरी के समय UPI या कार्ड चलेगा या नहीं, यह हम पक्का नहीं कह सकते।`
          : TO_PAY.hi(p),
    ta: (p) =>
      p.switching
        ? `முழு ₹${p.amount}-ஐயும் பேமெண்ட் லிங்கில் தான் கட்ட வேண்டும், டெலிவரி ஊழியரிடம் அல்ல.`
        : p.amount
          ? `முழு ₹${p.amount}-ஐயும் ஒரே வழியில் தான் கொடுக்க முடியும்: டெலிவரியின் போது கேஷ்${p.online ? ', அல்லது ஆன்லைன், அதை இப்போதே மாற்றலாம்' : ''}. டெலிவரியின் போது UPI அல்லது கார்டு ஏற்பார்களா என்று உறுதி சொல்ல முடியாது.`
          : TO_PAY.ta(p),
  },
  // They named no day, so this ends in its own question.
  talk_no_cash: {
    en: (p) => `No problem. When would the cash be ready?${p.online ? ' You can also pay online, if that is easier.' : ''}`,
    hinglish: (p) => `Koi baat nahi. Cash kab tak ready ho jayega?${p.online ? ' Online dena aasaan ho toh woh bhi chalega.' : ''}`,
    hi: (p) => `कोई बात नहीं। कैश कब तक तैयार हो जाएगा?${p.online ? ' ऑनलाइन देना आसान हो तो वह भी चलेगा।' : ''}`,
    ta: (p) => `பரவாயில்லை. கேஷ் எப்போது தயாராக இருக்கும்?${p.online ? ' ஆன்லைனில் செலுத்துவது எளிது என்றால் அதுவும் சரி.' : ''}`,
  },
  talk_location: {
    en: () => "I can't open a map location in this chat, only text.",
    hinglish: () => 'Is chat mein map location nahi khulti, sirf text padh sakte hain.',
    hi: () => 'इस चैट में मैप लोकेशन नहीं खुलती, हम सिर्फ़ लिखा हुआ पढ़ सकते हैं।',
    ta: () => 'இந்த சாட்டில் மேப் லொகேஷனைத் திறக்க முடியாது, எழுதி அனுப்புவதை மட்டுமே படிக்க முடியும்.',
  },
  // The exact amount saves a second trip. Whether the person who comes has change, we do not know.
  talk_change: {
    en: (p) => (p.amount ? `The courier may not have change, so ₹${p.amount} exact would be safest.` : TO_PAY.en(p)),
    hinglish: (p) => (p.amount ? `Courier ke paas shayad chutta na ho, isliye poore ₹${p.amount} rakhiyega toh achha rahega.` : TO_PAY.hinglish(p)),
    hi: (p) => (p.amount ? `कूरियर के पास शायद छुट्टा न हो, इसलिए पूरे ₹${p.amount} रखिएगा तो अच्छा रहेगा।` : TO_PAY.hi(p)),
    ta: (p) => (p.amount ? `கூரியரிடம் சில்லறை இல்லாமல் இருக்கலாம், அதனால் ₹${p.amount} சரியாக எடுத்து வைத்தால் நல்லது.` : TO_PAY.ta(p)),
  },
  talk_return_cost: {
    en: (p) =>
      p.amount
        ? `This is a cash on delivery order, so you haven't paid anything. Whether ${p.brand} charges for a return, only they can tell you.`
        : `About money already paid, or a charge for the return, only ${p.brand} can tell you.`,
    hinglish: (p) =>
      p.amount
        ? `Yeh cash on delivery order hai, aapne abhi tak kuch pay nahi kiya hai. Return ka koi charge hai ya nahi, yeh ${p.brand} hi bata payega.`
        : `Jo payment ho chuka hai, ya return ka koi charge, uske baare mein ${p.brand} hi bata payega.`,
    hi: (p) =>
      p.amount
        ? `यह कैश ऑन डिलीवरी ऑर्डर है, आपने अभी तक कुछ नहीं दिया है। वापसी का कोई चार्ज है या नहीं, यह ${p.brand} ही बता पाएगा।`
        : `जो पेमेंट हो चुका है, या वापसी का कोई चार्ज, उसके बारे में ${p.brand} ही बता पाएगा।`,
    ta: (p) =>
      p.amount
        ? `இது கேஷ் ஆன் டெலிவரி ஆர்டர், இதுவரை நீங்கள் எதுவும் கட்டவில்லை. திருப்பி அனுப்பக் கட்டணம் உண்டா என்று ${p.brand} தான் சொல்ல முடியும்.`
        : `ஏற்கனவே கட்டிய பணம், திருப்பி அனுப்பும் கட்டணம் பற்றி ${p.brand}-ஆல் தான் சொல்ல முடியும்.`,
  },
  talk_charges: {
    en: (p) =>
      p.amount
        ? `The only amount due is ₹${p.amount}${p.switching ? '' : ', when we deliver'}, nothing on top. It's a cash on delivery order, so nothing has been paid yet.`
        : `This order is on online payment. For anything about money already paid, please ask ${p.brand}, the seller.`,
    hinglish: (p) =>
      p.amount
        ? `Sirf ₹${p.amount} dena hai${p.switching ? '' : ', delivery ke time'}, uske upar kuch nahi. Yeh cash on delivery order hai, abhi tak koi payment nahi hua hai.`
        : `Yeh order online payment par hai. Jo payment ho chuka hai, uske baare mein ${p.brand} se hi poochhiye.`,
    hi: (p) =>
      p.amount
        ? `सिर्फ़ ₹${p.amount} देना है${p.switching ? '' : ', डिलीवरी के समय'}, उसके ऊपर कुछ नहीं। यह कैश ऑन डिलीवरी ऑर्डर है, अभी तक कोई पेमेंट नहीं हुआ है।`
        : `यह ऑर्डर ऑनलाइन पेमेंट पर है। जो पेमेंट हो चुका है, उसके बारे में ${p.brand} से ही पूछिए।`,
    ta: (p) =>
      p.amount
        ? `${p.switching ? '' : 'டெலிவரியின் போது '}₹${p.amount} மட்டும் கொடுத்தால் போதும், அதற்கு மேல் எதுவும் இல்லை. இது கேஷ் ஆன் டெலிவரி ஆர்டர், இதுவரை நீங்கள் எதுவும் செலுத்தவில்லை.`
        : `இந்த ஆர்டர் ஆன்லைன் பேமெண்ட்டில் உள்ளது. ஏற்கனவே செலுத்திய பணம் பற்றி விற்பனையாளரான ${p.brand}-இடம் கேளுங்கள்.`,
  },
  talk_price: {
    en: (p) => `The price is set by ${p.brand}, and I can't change it.${p.amount ? ` Our record says ₹${p.amount} to pay.` : ''}`,
    hinglish: (p) => `Price ${p.brand} tay karta hai, hum use badal nahi sakte.${p.amount ? ` Hamare record mein ₹${p.amount} dena hai.` : ''}`,
    hi: (p) => `दाम ${p.brand} तय करता है, हम उसे बदल नहीं सकते।${p.amount ? ` हमारे रिकॉर्ड में ₹${p.amount} देना है।` : ''}`,
    ta: (p) => `விலையை ${p.brand} தான் முடிவு செய்கிறது, எங்களால் மாற்ற முடியாது.${p.amount ? ` எங்கள் பதிவில் ₹${p.amount} கொடுக்க வேண்டும் என்று உள்ளது.` : ''}`,
  },
  // Before the switch, and after it. After it the desk is told: a customer who asks has probably not received it.
  talk_link: {
    en: () => 'The payment link comes in a separate message from Dellivery, not in this chat, once the order is on online payment.',
    hinglish: () => 'Order online payment par switch hone ke baad payment link Dellivery ke alag message mein aata hai, is chat mein nahi.',
    hi: () => 'ऑर्डर ऑनलाइन पेमेंट पर स्विच होने के बाद पेमेंट लिंक Dellivery के अलग मैसेज में आता है, इस चैट में नहीं।',
    ta: () => 'ஆர்டரை ஆன்லைன் பேமெண்ட்டுக்கு மாற்றிய பிறகு பேமெண்ட் லிங்க் Dellivery-யின் தனி மெசேஜில் வரும், இந்த சாட்டில் அல்ல.',
  },
  link_waiting: {
    en: () => "The payment link comes in a separate message from Dellivery, not in this chat. I've told our team that you're waiting for it.",
    hinglish: () =>
      'Payment link Dellivery ke alag message mein aata hai, is chat mein nahi. Humne team ko bata diya hai ki aapko link ka intezaar hai.',
    hi: () => 'पेमेंट लिंक Dellivery के अलग मैसेज में आता है, इस चैट में नहीं। हमने टीम को बता दिया है कि आपको लिंक का इंतज़ार है।',
    ta: () => 'பேமெண்ட் லிங்க் Dellivery-யின் தனி மெசேஜில் வரும், இந்த சாட்டில் அல்ல. நீங்கள் லிங்குக்காகக் காத்திருப்பதை எங்கள் குழுவிடம் சொல்லியுள்ளோம்.',
  },
  // We see no payments, so we neither confirm nor doubt one.
  talk_paid: {
    en: () => "I can't see payments from here, so I've asked our team to check. They'll reply here.",
    hinglish: () => 'Payment yahan se dikhta nahi hai, isliye humne team ko check karne ko kaha hai. Reply yahin aayega.',
    hi: () => 'पेमेंट यहाँ से दिखता नहीं है, इसलिए हमने टीम को देखने को कहा है। जवाब यहीं आएगा।',
    ta: () => 'பேமெண்ட் விவரம் இங்கே தெரியாது, அதனால் எங்கள் குழுவைப் பார்க்கச் சொல்லியுள்ளோம். பதில் இங்கேயே வரும்.',
  },
  talk_receiver: {
    en: (p) =>
      `${p.neighbour ? 'The courier comes to your address, and a neighbour can take it there for you.' : 'Yes, someone else can take it at your address.'}${p.amount && !p.switching ? ` Please leave ₹${p.amount} in cash with them.` : ''}`,
    hinglish: (p) =>
      `${p.neighbour ? 'Courier aapke address par aayega, wahan padosi aapki taraf se le sakte hain.' : 'Ji haan, aapke address par koi aur bhi le sakta hai.'}${p.amount && !p.switching ? ` ₹${p.amount} cash unke paas rakhwa dijiyega.` : ''}`,
    hi: (p) =>
      `${p.neighbour ? 'कूरियर आपके पते पर आएगा, वहाँ पड़ोसी आपकी तरफ़ से ले सकते हैं।' : 'जी हाँ, आपके पते पर कोई और भी ले सकता है।'}${p.amount && !p.switching ? ` ₹${p.amount} कैश उनके पास रखवा दीजिएगा।` : ''}`,
    ta: (p) =>
      `${p.neighbour ? 'கூரியர் உங்கள் முகவரிக்கு வருவார், அங்கே பக்கத்து வீட்டுக்காரர் உங்களுக்காக வாங்கிக்கொள்ளலாம்.' : 'ஆமாம், உங்கள் முகவரியில் வேறு யாராவது வாங்கிக்கொள்ளலாம்.'}${p.amount && !p.switching ? ` ₹${p.amount} கேஷ் அவர்களிடம் கொடுத்து வையுங்கள்.` : ''}`,
  },
  // True because the booking carries it: see `notes` in writeback/outbox.ts.
  talk_note: {
    en: (p) => (p.notes ? `Sure, I'll put it in the note for the courier: ${p.notes}.` : "Sure, I'll put that in the note for the courier."),
    hinglish: (p) => (p.notes ? `Theek hai, courier ke note mein likh denge: ${p.notes}.` : 'Theek hai, yeh courier ke note mein likh denge.'),
    hi: (p) => (p.notes ? `ठीक है, कूरियर के नोट में लिख देंगे: ${p.notes}।` : 'ठीक है, यह कूरियर के नोट में लिख देंगे।'),
    ta: (p) => (p.notes ? `சரி, கூரியருக்கான குறிப்பில் சேர்க்கிறோம்: ${p.notes}.` : 'சரி, இதைக் கூரியருக்கான குறிப்பில் சேர்க்கிறோம்.'),
  },
  // "I'm his sister", "this is my mother's phone": somebody at home answers for the customer.
  talk_relative: {
    en: () => "That's fine, you can sort this out for them. Anyone at home can take the parcel.",
    hinglish: () => 'Koi baat nahi, aap unki taraf se bata dijiye. Parcel ghar par koi bhi le sakta hai.',
    hi: () => 'कोई बात नहीं, आप उनकी तरफ़ से बता दीजिए। पार्सल घर पर कोई भी ले सकता है।',
    ta: () => 'சரி, அவர்களுக்காக நீங்களே சொல்லலாம். வீட்டில் யார் வேண்டுமானாலும் பார்சலை வாங்கிக்கொள்ளலாம்.',
  },
  // On the timeline and on the desk's list (`complaint` in smallTalk.ts), so "our team" has really got it.
  talk_complaint: {
    en: (p) =>
      `I've noted your complaint for our team, with this order. You can also reach them directly: ${p.contact}.${p.due ? ` You owe only ₹${p.due} for this order, nothing more.` : ''}`,
    hinglish: (p) =>
      `Aapki shikayat is order ke saath team ke liye note kar li hai. Seedhe baat karni ho toh: ${p.contact}.${p.due ? ` Is order ke sirf ₹${p.due} dene hain, usse zyada kuch nahi.` : ''}`,
    hi: (p) =>
      `आपकी शिकायत इस ऑर्डर के साथ टीम के लिए नोट कर ली है। सीधे बात करनी हो तो: ${p.contact}।${p.due ? ` इस ऑर्डर के सिर्फ़ ₹${p.due} देने हैं, उससे ज़्यादा कुछ नहीं।` : ''}`,
    ta: (p) =>
      `உங்கள் புகாரை இந்த ஆர்டருடன் எங்கள் குழுவுக்குக் குறித்துவிட்டோம். நேரடியாகப் பேச: ${p.contact}.${p.due ? ` இந்த ஆர்டருக்கு ₹${p.due} மட்டும்தான் தர வேண்டும், அதற்கு மேல் எதுவும் இல்லை.` : ''}`,
  },
  lead_complaint: {
    en: (p) => `Your complaint is noted for our team.${p.due ? ` You owe only ₹${p.due} for this order, nothing more.` : ''}`,
    hinglish: (p) => `Aapki shikayat team ke liye note hai.${p.due ? ` Is order ke sirf ₹${p.due} dene hain, usse zyada kuch nahi.` : ''}`,
    hi: (p) => `आपकी शिकायत टीम के लिए नोट है।${p.due ? ` इस ऑर्डर के सिर्फ़ ₹${p.due} देने हैं, उससे ज़्यादा कुछ नहीं।` : ''}`,
    ta: (p) => `உங்கள் புகார் எங்கள் குழுவுக்குக் குறிக்கப்பட்டுள்ளது.${p.due ? ` இந்த ஆர்டருக்கு ₹${p.due} மட்டும்தான் தர வேண்டும், அதற்கு மேல் எதுவும் இல்லை.` : ''}`,
  },
  // `calls`: "will he call me?"
  talk_rider: {
    en: (p) =>
      p.calls
        ? `I can't promise that the courier will call${p.done ? '' : ', so please keep your phone on'}.`
        : `I don't have the delivery partner's number here.${p.done ? '' : " If you'd like a call before they come, just say so and I'll add a note."}`,
    hinglish: (p) =>
      p.calls
        ? `Courier call karega hi, yeh pakka nahi keh sakte${p.done ? '' : ', isliye phone on rakhiyega'}.`
        : `Delivery partner ka number yahan hamare paas nahi hai.${p.done ? '' : ' Aane se pehle call chahiye toh bata dijiye, note laga denge.'}`,
    hi: (p) =>
      p.calls
        ? `कूरियर कॉल करेगा ही, यह पक्का नहीं कह सकते${p.done ? '' : ', इसलिए फ़ोन चालू रखिएगा'}।`
        : `डिलीवरी पार्टनर का नंबर यहाँ हमारे पास नहीं है।${p.done ? '' : ' आने से पहले कॉल चाहिए तो बता दीजिए, नोट लगा देंगे।'}`,
    ta: (p) =>
      p.calls
        ? `கூரியர் கண்டிப்பாகப் போன் செய்வார் என்று சொல்ல முடியாது${p.done ? '' : ', அதனால் போனை ஆனில் வையுங்கள்'}.`
        : `டெலிவரி ஊழியரின் நம்பர் இங்கே எங்களிடம் இல்லை.${p.done ? '' : ' வருவதற்கு முன் போன் வேண்டுமென்றால் சொல்லுங்கள், குறிப்பு சேர்க்கிறோம்.'}`,
  },
  // `back`: they ask who will collect a return. It never left us.
  talk_pickup: {
    en: (p) =>
      p.back
        ? 'The parcel is still with us, so nobody has to come and collect it.'
        : "I can't arrange a pickup from our office, only a delivery to your address.",
    hinglish: (p) =>
      p.back
        ? 'Parcel abhi hamare paas hi hai, isliye use lene kisi ko aana nahi hai.'
        : 'Office se pickup yahan se nahi ho sakta, sirf aapke address par delivery ho sakti hai.',
    hi: (p) =>
      p.back ? 'पार्सल अभी हमारे पास ही है, इसलिए उसे लेने किसी को आना नहीं है।' : 'ऑफ़िस से पिकअप यहाँ से नहीं हो सकता, सिर्फ़ आपके पते पर डिलीवरी हो सकती है।',
    ta: (p) =>
      p.back
        ? 'பார்சல் இன்னும் எங்களிடமே உள்ளது, அதனால் அதை எடுக்க யாரும் வர வேண்டியதில்லை.'
        : 'அலுவலகத்தில் வந்து வாங்குவதை இங்கே ஏற்பாடு செய்ய முடியாது, உங்கள் முகவரிக்கு டெலிவரி மட்டுமே செய்ய முடியும்.',
  },
  // "Who said I refused?", "do not cancel it".
  talk_keep: {
    en: () => "Don't worry, your order is not cancelled.",
    hinglish: () => 'Chinta mat kijiye, aapka order cancel nahi hua hai.',
    hi: () => 'चिंता मत कीजिए, आपका ऑर्डर कैंसिल नहीं हुआ है।',
    ta: () => 'கவலைப்படாதீர்கள், உங்கள் ஆர்டர் கேன்சல் ஆகவில்லை.',
  },
  talk_wrong_person: {
    en: () => "Sorry to bother you. I've told our team that this is the wrong number, so they can correct it.",
    hinglish: () => 'Sorry, aapko pareshani hui. Humne team ko bata diya hai ki yeh number galat hai, woh ise theek kar denge.',
    hi: () => 'माफ़ कीजिए, आपको परेशानी हुई। हमने टीम को बता दिया है कि यह नंबर गलत है, वे इसे ठीक कर देंगे।',
    ta: () => 'தொந்தரவுக்கு மன்னிக்கவும். இது தவறான நம்பர் என்று எங்கள் குழுவிடம் சொல்லியுள்ளோம், அவர்கள் சரி செய்வார்கள்.',
  },
  talk_received: {
    en: () => "Thanks for telling me. Our record still shows it as not delivered, so I've asked our team to check.",
    hinglish: () => 'Batane ke liye thank you. Hamare record mein yeh abhi deliver nahi dikh raha, isliye team ko check karne ko kaha hai.',
    hi: () => 'बताने के लिए धन्यवाद। हमारे रिकॉर्ड में यह अभी डिलीवर नहीं दिख रहा, इसलिए टीम को देखने को कहा है।',
    ta: () => 'சொன்னதற்கு நன்றி. எங்கள் பதிவில் இது இன்னும் டெலிவரி ஆகவில்லை என்று உள்ளது, அதனால் எங்கள் குழுவைப் பார்க்கச் சொல்லியுள்ளோம்.',
  },
  // Open box, exchange, warranty: the seller's rules. We do not know them, so we do not guess.
  talk_product: {
    en: (p) =>
      `${p.broken ? "I'm sorry about last time. " : ''}Only ${p.brand} can answer that: opening the parcel first, size, exchange, anything about the product. We just look after the delivery.`,
    hinglish: (p) =>
      `${p.broken ? 'Pichhli baar ke liye sorry. ' : ''}Yeh toh ${p.brand} hi bata payega: parcel khol kar dekhna, size, exchange, ya product ki koi bhi baat. Hum sirf delivery sambhalte hain.`,
    hi: (p) =>
      `${p.broken ? 'पिछली बार के लिए माफ़ कीजिए। ' : ''}यह तो ${p.brand} ही बता पाएगा: पार्सल खोलकर देखना, साइज़, एक्सचेंज, या प्रोडक्ट की कोई भी बात। हम सिर्फ़ डिलीवरी सँभालते हैं।`,
    ta: (p) =>
      `${p.broken ? 'போன தடவை நடந்ததற்கு மன்னிக்கவும். ' : ''}அதை ${p.brand}-ஆல் தான் சொல்ல முடியும்: பார்சலைத் திறந்து பார்ப்பது, சைஸ், எக்ஸ்சேஞ்ச், பொருள் பற்றிய எதுவும். நாங்கள் டெலிவரியை மட்டும் பார்த்துக்கொள்கிறோம்.`,
  },
  // We do not argue and do not admit a fault we cannot check. The timeline gets the event `attempt_disputed`.
  talk_not_attempted: {
    en: (p) =>
      `I'm sorry about that.${p.attempt ? ` Our record shows an attempt ${p.attempt}.` : ''} I've noted on your order what you told me, so our team can check it.`,
    hinglish: (p) =>
      `Yeh nahi hona chahiye tha, sorry.${p.attempt ? ` Hamare record mein ${p.attempt} ek koshish dikh rahi hai.` : ''} Aapki baat order par note kar li hai, taaki team ise check kar sake.`,
    hi: (p) =>
      `इसके लिए माफ़ कीजिए।${p.attempt ? ` हमारे रिकॉर्ड में ${p.attempt} एक कोशिश दिख रही है।` : ''} आपकी बात ऑर्डर पर नोट कर ली है, ताकि टीम इसे देख सके।`,
    ta: (p) =>
      `இதற்கு மன்னிக்கவும்.${p.attempt ? ` எங்கள் பதிவில் ${p.attempt} ஒரு முயற்சி நடந்ததாக உள்ளது.` : ''} நீங்கள் சொன்னதை ஆர்டரில் குறித்துள்ளோம், எங்கள் குழு இதைப் பார்க்கும்.`,
  },
  talk_missed: {
    en: () => 'No problem at all, that happens.',
    hinglish: () => 'Koi baat nahi, aisa ho jaata hai.',
    hi: () => 'कोई बात नहीं, ऐसा हो जाता है।',
    ta: () => 'பரவாயில்லை, அப்படி நடப்பது சகஜம்தான்.',
  },
  // They sent a PIN, a card number or an OTP. We say so at once, whatever else is open.
  talk_secret: {
    en: () =>
      "Please don't share that with anyone, not even with us. We never need a PIN, card number, CVV or OTP, so it's best to delete that message.",
    hinglish: () =>
      'Yeh kisi ko mat bhejiye, humein bhi nahi. Humein PIN, card number, CVV ya OTP kabhi nahi chahiye, isliye woh message delete kar dijiye.',
    hi: () => 'यह किसी को मत भेजिए, हमें भी नहीं। हमें PIN, कार्ड नंबर, CVV या OTP कभी नहीं चाहिए, इसलिए वह मैसेज डिलीट कर दीजिए।',
    ta: () => 'இதை யாருக்கும் அனுப்பாதீர்கள், எங்களுக்கும் வேண்டாம். PIN, கார்டு நம்பர், CVV, OTP எதுவும் எங்களுக்குத் தேவையே இல்லை. அந்த மெசேஜை டெலீட் செய்துவிடுங்கள்.',
  },
  // A death, a hospital, an illness. No question behind it: the parcel can wait.
  talk_ill: {
    en: () => "I'm really sorry to hear that. The parcel can wait. Please look after yourself and your family, and write here whenever you're ready.",
    hinglish: () =>
      'Yeh sunkar bahut dukh hua. Parcel ki koi jaldi nahi hai. Aap apna aur ghar walon ka dhyan rakhiye, jab theek lage tab yahin likh dijiyega.',
    hi: () => 'यह सुनकर बहुत दुख हुआ। पार्सल की कोई जल्दी नहीं है। आप अपना और घरवालों का ध्यान रखिए, जब ठीक लगे तब यहीं लिख दीजिएगा।',
    ta: () => 'கேட்கவே வருத்தமாக இருக்கிறது. பார்சலுக்கு அவசரமே இல்லை. உங்களையும் குடும்பத்தையும் பார்த்துக்கொள்ளுங்கள், முடியும்போது இங்கே எழுதுங்கள்.',
  },
  lead_ill: {
    en: () => "I'm really sorry to hear that, please take care.",
    hinglish: () => 'Yeh sunkar bahut dukh hua, apna dhyan rakhiye.',
    hi: () => 'यह सुनकर बहुत दुख हुआ, अपना ध्यान रखिए।',
    ta: () => 'கேட்கவே வருத்தமாக இருக்கிறது, உடம்பைப் பார்த்துக்கொள்ளுங்கள்.',
  },
  // "Yes maybe", "ok, if I am free". `visit`: a day and a time are read back.
  talk_doubt: {
    en: (p) =>
      `No hurry, nothing is fixed until you're sure.${p.visit ? ' If you may not be at home, someone else can take it, or just name another day.' : ''}`,
    hinglish: (p) =>
      `Koi jaldi nahi, jab tak aap pakka na karein, kuch fix nahi hoga.${p.visit ? ' Aap ghar par na hon toh koi aur le sakta hai, ya koi doosra din bata dijiye.' : ''}`,
    hi: (p) => `कोई जल्दी नहीं, जब तक आप पक्का न करें, कुछ तय नहीं होगा।${p.visit ? ' आप घर पर न हों तो कोई और ले सकता है, या कोई दूसरा दिन बता दीजिए।' : ''}`,
    ta: (p) =>
      `அவசரமில்லை, நீங்கள் உறுதியாகச் சொல்லும் வரை எதுவும் முடிவாகாது.${p.visit ? ' நீங்கள் வீட்டில் இல்லையென்றால் வேறு யாராவது வாங்கிக்கொள்ளலாம், அல்லது வேறு நாள் சொல்லுங்கள்.' : ''}`,
  },
  // Bought elsewhere, ordered by mistake, the birthday is over. No arguing: the question behind it is whether they still want it.
  talk_reason: {
    en: () => 'I understand, thanks for telling me.',
    hinglish: () => 'Samajh gaye, batane ke liye thank you.',
    hi: () => 'समझ गए, बताने के लिए धन्यवाद।',
    ta: () => 'புரிகிறது, சொன்னதற்கு நன்றி.',
  },
  // "Today itself possible?" is answered by reading today back or by the next day we can offer (smallTalk.ts), so there is no sentence.
  talk_today: { en: () => '', hinglish: () => '', hi: () => '', ta: () => '' },
  talk_sure: {
    en: () => "Once you confirm the day, it goes straight to the courier. I can't swear to it, but the plan is to be there.",
    hinglish: () => 'Aap din confirm kar dein toh seedhe courier ko chala jata hai. 100% guarantee toh nahi de sakte, par plan aane ka hi hai.',
    hi: () => 'आप दिन कन्फर्म कर दें तो सीधे कूरियर को चला जाता है। सौ फ़ीसदी तो नहीं कह सकते, पर आने की पूरी तैयारी रहती है।',
    ta: () => 'நீங்கள் நாளை உறுதி செய்தவுடன் அது நேராகக் கூரியருக்குப் போகும். நூறு சதவீதம் என்று சொல்ல முடியாது, ஆனால் வருவதற்குத்தான் ஏற்பாடு.',
  },
  // True: a return is only written after a yes of its own.
  talk_if_not: {
    en: (p) => `Then the order goes back to ${p.brand}. I won't send it back unless you tell me to.`,
    hinglish: (p) => `Toh order ${p.brand} ko wapas chala jata hai. Aapke kahe bina hum ise wapas nahi bhejenge.`,
    hi: (p) => `तो ऑर्डर ${p.brand} को वापस चला जाता है। आपके कहे बिना हम इसे वापस नहीं भेजेंगे।`,
    ta: (p) => `அப்படியென்றால் ஆர்டர் ${p.brand}-க்குத் திரும்பிப் போகும். நீங்கள் சொல்லாமல் நாங்கள் திருப்பி அனுப்ப மாட்டோம்.`,
  },
  talk_how_to_stop: {
    en: () => 'Only if you want no more messages from us: then reply STOP, and we stop at once.',
    hinglish: () => 'Sirf tab, jab aapko hamare messages nahi chahiye: STOP likhiye, aur hum turant band kar denge.',
    hi: () => 'सिर्फ़ तब, जब आपको हमारे मैसेज नहीं चाहिए: STOP लिखिए, और हम तुरंत बंद कर देंगे।',
    ta: () => 'எங்கள் மெசேஜ்கள் வேண்டாம் என்றால் மட்டும் STOP என்று அனுப்புங்கள், உடனே நிறுத்திவிடுவோம்.',
  },
  talk_other_order: {
    en: (p) => `This chat is only about your ${p.brand} order ending ${p.awb4}. I can't see your other orders from here.`,
    hinglish: (p) => `Yeh chat sirf aapke ${p.brand} order (number ke aakhri ank ${p.awb4}) ke liye hai. Doosre order yahan nahi dikhte.`,
    hi: (p) => `यह चैट सिर्फ़ आपके ${p.brand} ऑर्डर (नंबर के आख़िरी अंक ${p.awb4}) के लिए है। दूसरे ऑर्डर यहाँ नहीं दिखते।`,
    ta: (p) => `இந்த சாட் உங்கள் ${p.brand} ஆர்டருக்கு (கடைசி எண்கள் ${p.awb4}) மட்டும்தான். மற்ற ஆர்டர்களை இங்கே பார்க்க முடியாது.`,
  },
  // We never see the payment page.
  talk_apps: {
    en: () => "The page behind the payment link shows which apps and cards you can use. I can't see that list from here.",
    hinglish: () => 'Payment link kholne par dikh jata hai ki kaun se app ya card chalenge. Woh list yahan se nahi dikhti.',
    hi: () => 'पेमेंट लिंक खोलने पर दिख जाता है कि कौन से ऐप या कार्ड चलेंगे। वह लिस्ट यहाँ से नहीं दिखती।',
    ta: () => 'பேமெண்ட் லிங்கைத் திறந்தால் எந்த ஆப், எந்த கார்டு பயன்படுத்தலாம் என்று தெரியும். அந்த விவரம் இங்கிருந்து தெரியாது.',
  },
  talk_chat: {
    en: () => "That's kind of you! I'm only an automated assistant, though, and parcels are all I know about.",
    hinglish: () => 'Achha laga aapne poochha! Par main bas ek automated assistant hoon, parcel ke alawa kuch nahi aata.',
    hi: () => 'अच्छा लगा आपने पूछा! पर मैं बस एक ऑटोमेटेड असिस्टेंट हूँ, पार्सल के अलावा कुछ नहीं आता।',
    ta: () => 'கேட்டதற்கு மகிழ்ச்சி! நான் ஒரு தானியங்கி உதவியாளர்தான், பார்சலைத் தவிர வேறு எதுவும் தெரியாது.',
  },
  // The second question on the same subject: the whole block again would read like a machine.
  lead_who: {
    en: () => "I'm the automated assistant of Dellivery, the courier, not a person.",
    hinglish: () => 'Main Dellivery courier ka automated assistant hoon, insaan nahi.',
    hi: () => 'मैं Dellivery कूरियर का ऑटोमेटेड असिस्टेंट हूँ, इंसान नहीं।',
    ta: () => 'நான் Dellivery கூரியரின் தானியங்கி உதவியாளர், மனிதர் அல்ல.',
  },
  lead_order: {
    en: (p) => `It comes from ${p.brand}${p.item ? `: ${p.item}` : ''}.`,
    hinglish: (p) => `Yeh ${p.brand} ne bheja hai${p.item ? `: ${p.item}` : ''}.`,
    hi: (p) => `यह ${p.brand} ने भेजा है${p.item ? `: ${p.item}` : ''}।`,
    ta: (p) => `இதை அனுப்பியது ${p.brand}${p.item ? `: ${p.item}` : ''}.`,
  },
  lead_charges: {
    en: (p) => (p.amount ? `Only the ₹${p.amount}, nothing on top.` : 'Nothing at the door: this order is on online payment.'),
    hinglish: (p) => (p.amount ? `Sirf wahi ₹${p.amount}, uske upar kuch nahi.` : 'Delivery ke time kuch nahi: yeh order online payment par hai.'),
    hi: (p) => (p.amount ? `सिर्फ़ वही ₹${p.amount}, उसके ऊपर कुछ नहीं।` : 'डिलीवरी के समय कुछ नहीं: यह ऑर्डर ऑनलाइन पेमेंट पर है।'),
    ta: (p) => (p.amount ? `அதே ₹${p.amount} மட்டும்தான், அதற்கு மேல் எதுவும் இல்லை.` : 'டெலிவரியின் போது எதுவும் இல்லை: இந்த ஆர்டர் ஆன்லைன் பேமெண்ட்டில் உள்ளது.'),
  },
  lead_product: {
    en: (p) => `That is for ${p.brand} to say too.`,
    hinglish: (p) => `Yeh bhi ${p.brand} hi bata payega.`,
    hi: (p) => `यह भी ${p.brand} ही बता पाएगा।`,
    ta: (p) => `அதையும் ${p.brand}-ஆல் தான் சொல்ல முடியும்.`,
  },
  // Three of them in a few words: in front of a read-back ("Sorry I missed the call. Please come tomorrow evening."), or said again.
  // They named an hour. It goes into the note for the courier, and we do not fix it.
  // An address is open and they also want to pay online: first the one, then the other.
  lead_pay_next: {
    en: () => "Sure, we'll take up the online payment right after this.",
    hinglish: () => 'Ji, online payment iske turant baad kar dete hain.',
    hi: () => 'जी, ऑनलाइन पेमेंट इसके तुरंत बाद कर देते हैं।',
    ta: () => 'சரி, ஆன்லைன் பேமெண்ட்டை இது முடிந்தவுடன் பார்த்துக்கொள்ளலாம்.',
  },
  lead_hours: {
    en: (p) =>
      `${p.also ? "Sure, I'll put both in the note for the courier" : `Noted, ${p.hours}. I'll pass that on to the courier`}, but I can't fix an exact time.`,
    hinglish: (p) =>
      `Theek hai, ${p.also ? 'dono baatein courier ke note mein likh denge' : `${p.hours}. Courier ko bata denge`}, par exact time fix nahi ho sakta.`,
    hi: (p) => `ठीक है, ${p.also ? 'दोनों बातें कूरियर के नोट में लिख देंगे' : `${p.hours}। कूरियर को बता देंगे`}, पर पक्का समय तय नहीं हो सकता।`,
    ta: (p) =>
      `சரி, ${p.also ? 'இரண்டையும் கூரியருக்கான குறிப்பில் சேர்க்கிறேன்' : `${p.hours}. கூரியரிடம் சொல்லிவிடுகிறேன்`}, ஆனால் சரியான நேரத்தை உறுதி சொல்ல முடியாது.`,
  },
  lead_missed: {
    en: () => 'No problem at all.',
    hinglish: () => 'Koi baat nahi.',
    hi: () => 'कोई बात नहीं।',
    ta: () => 'பரவாயில்லை.',
  },
  lead_upset: {
    en: () => "I'm sorry for the trouble.",
    hinglish: () => 'Pareshani ke liye sorry.',
    hi: () => 'परेशानी के लिए माफ़ कीजिए।',
    ta: () => 'சிரமத்திற்கு மன்னிக்கவும்.',
  },
  lead_not_attempted: {
    en: () => "I'm sorry about that. I've noted it on your order.",
    hinglish: () => 'Iske liye sorry. Yeh aapke order par note kar liya hai.',
    hi: () => 'इसके लिए माफ़ कीजिए। यह आपके ऑर्डर पर नोट कर लिया है।',
    ta: () => 'இதற்கு மன்னிக்கவும். அதை உங்கள் ஆர்டரில் குறித்துக்கொண்டோம்.',
  },
  talk_later: {
    en: () => "No problem, take your time. Just reply here when you're ready.",
    hinglish: () => 'Koi baat nahi, aaram se. Jab time mile, yahin reply kar dijiye.',
    hi: () => 'कोई बात नहीं, आराम से। जब समय मिले, यहीं जवाब दे दीजिए।',
    ta: () => 'பரவாயில்லை, அவசரமில்லை. நேரம் கிடைக்கும்போது இங்கேயே பதில் அனுப்புங்கள்.',
  },
  talk_upset: {
    en: () => "I'm sorry for the trouble this has caused you. Let's sort it out now.",
    hinglish: () => 'Aapko jo pareshani hui, uske liye sorry. Chaliye, ise abhi theek karte hain.',
    hi: () => 'आपको जो परेशानी हुई, उसके लिए माफ़ कीजिए। चलिए, इसे अभी ठीक करते हैं।',
    ta: () => 'உங்களுக்கு ஏற்பட்ட சிரமத்திற்கு மன்னிக்கவும். இப்போதே இதைச் சரி செய்வோம்.',
  },
} satisfies Record<string, Tpl>;
