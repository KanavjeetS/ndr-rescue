// The answers to everyday talk (nlu/talk.ts): a greeting, "who is this?", "how much do I pay?", a complaint.
// templates.ts spreads them into TEMPLATES, so `render` stays the only door for customer text and the
// lint test reads these sentences like all the others. Every fact in them comes from the shipment.
import type { Lang } from '../types.ts';
import type { Tpl } from './templates.ts';

/** What the customer still owes at the door. `amount` is empty once the order is on online payment. */
const TO_PAY: Tpl = {
  en: (p) => (p.amount ? `The amount to pay on delivery is ₹${p.amount}, in cash.` : 'This order is on online payment, so there is no cash to pay on delivery.'),
  hinglish: (p) => (p.amount ? `Delivery par ₹${p.amount} cash dena hai.` : 'Yeh order online payment par hai, delivery par koi cash nahi dena hai.'),
  hi: (p) => (p.amount ? `डिलीवरी पर ₹${p.amount} नकद देना है।` : 'यह ऑर्डर ऑनलाइन भुगतान पर है, इसलिए डिलीवरी पर नकद कुछ नहीं देना है।'),
  ta: (p) => (p.amount ? `டெலிவரியின் போது ₹${p.amount} பணமாகச் செலுத்த வேண்டும்.` : 'இந்த ஆர்டர் ஆன்லைனில் பணம் செலுத்தும் முறையில் உள்ளது; டெலிவரியின் போது ரொக்கமாக எதுவும் செலுத்த வேண்டியதில்லை.'),
};
/** True by construction: no template asks for any of these. */
const NEVER_ASKED: Record<Lang, string> = {
  en: 'We never ask for a card number, UPI PIN or OTP in this chat.',
  hinglish: 'Is chat mein hum kabhi card number, UPI PIN ya OTP nahi maangte.',
  hi: 'इस चैट में हम कभी कार्ड नंबर, UPI पिन या OTP नहीं माँगते।',
  ta: 'இந்தச் சாட்டில் கார்டு எண், UPI பின், OTP ஆகியவற்றை நாங்கள் ஒருபோதும் கேட்பதில்லை.',
};

/** The answer only. The engine adds the question that is still open. */
export const ANSWERS = {
  talk_greeting: {
    en: () => 'Hello! Thank you for getting back to us.',
    hinglish: () => 'Namaste! Reply karne ke liye shukriya.',
    hi: () => 'नमस्ते! जवाब देने के लिए धन्यवाद।',
    ta: () => 'வணக்கம்! பதில் அளித்ததற்கு நன்றி.',
  },
  talk_thanks: {
    en: () => 'You are welcome!',
    hinglish: () => 'Ji, koi baat nahi!',
    hi: () => 'जी, कोई बात नहीं!',
    ta: () => 'பரவாயில்லை, மகிழ்ச்சி!',
  },
  // It says that it is a machine, and what it will never ask for. Both are what a careful customer wants to know.
  talk_who: {
    en: (p) => `This is Dellivery, the courier company bringing your ${p.brand} order. I am its automated delivery assistant. ${NEVER_ASKED.en}`,
    hinglish: (p) => `Yeh Dellivery hai, aapka ${p.brand} order pahunchane wali courier company. Main iska automated delivery assistant hoon. ${NEVER_ASKED.hinglish}`,
    hi: (p) => `यह Dellivery है, आपका ${p.brand} ऑर्डर पहुँचाने वाली कूरियर कंपनी। मैं इसका ऑटोमेटेड डिलीवरी असिस्टेंट हूँ। ${NEVER_ASKED.hi}`,
    ta: (p) => `இது Dellivery, உங்கள் ${p.brand} ஆர்டரைக் கொண்டு வரும் கூரியர் நிறுவனம். நான் இதன் தானியங்கி டெலிவரி உதவியாளர். ${NEVER_ASKED.ta}`,
  },
  talk_safe: {
    en: (p) => `That is a fair question. This is Dellivery, the courier for your ${p.brand} order, tracking number ending ${p.awb4}. ${NEVER_ASKED.en}`,
    hinglish: (p) => `Aapne bilkul sahi poochha. Yeh Dellivery hai, aapke ${p.brand} order ka courier; tracking number ke aakhri 4 digit ${p.awb4} hain. ${NEVER_ASKED.hinglish}`,
    hi: (p) => `आपने बिल्कुल सही पूछा। यह Dellivery है, आपके ${p.brand} ऑर्डर का कूरियर; ट्रैकिंग नंबर के आख़िरी अंक ${p.awb4} हैं। ${NEVER_ASKED.hi}`,
    ta: (p) => `நியாயமான கேள்வி. இது Dellivery, உங்கள் ${p.brand} ஆர்டருக்கான கூரியர்; டிராக்கிங் எண்ணின் கடைசி 4 இலக்கங்கள் ${p.awb4}. ${NEVER_ASKED.ta}`,
  },
  // The item is named only here, when the customer asks. The opener does not: someone else may read the phone.
  talk_order: {
    en: (p) => `It is your ${p.brand} order${p.item ? ` (${p.item})` : ''}, tracking number ending ${p.awb4}. ${TO_PAY.en(p)}`,
    hinglish: (p) => `Yeh aapka ${p.brand} order hai${p.item ? ` (${p.item})` : ''}; tracking number ke aakhri 4 digit ${p.awb4} hain. ${TO_PAY.hinglish(p)}`,
    hi: (p) => `यह आपका ${p.brand} ऑर्डर है${p.item ? ` (${p.item})` : ''}; ट्रैकिंग नंबर के आख़िरी अंक ${p.awb4} हैं। ${TO_PAY.hi(p)}`,
    ta: (p) => `இது உங்கள் ${p.brand} ஆர்டர்${p.item ? ` (${p.item})` : ''}; டிராக்கிங் எண்ணின் கடைசி 4 இலக்கங்கள் ${p.awb4}. ${TO_PAY.ta(p)}`,
  },
  talk_amount: TO_PAY,
  talk_status: {
    en: (p) => `Your order is with Dellivery and has not been delivered yet.${p.attempt ? ` Our last attempt was ${p.attempt}.` : ''}`,
    hinglish: (p) => `Aapka order Dellivery ke paas hai, abhi tak deliver nahi hua hai.${p.attempt ? ` Hamari pichhli koshish ${p.attempt} hui thi.` : ''}`,
    hi: (p) => `आपका ऑर्डर Dellivery के पास है, अभी तक डिलीवर नहीं हुआ है।${p.attempt ? ` हमारी पिछली कोशिश ${p.attempt} हुई थी।` : ''}`,
    ta: (p) => `உங்கள் ஆர்டர் Dellivery-யிடம் உள்ளது; இன்னும் டெலிவரி ஆகவில்லை.${p.attempt ? ` ${p.attempt} டெலிவரி செய்ய முயன்றோம்.` : ''}`,
  },
  // "When will it come?", asked after the outcome is saved.
  status_booked: {
    en: (p) => `Your delivery is booked for ${p.date}, ${p.slot}.`,
    hinglish: (p) => `Aapki delivery ${p.date}, ${p.slot} ke liye book hai.`,
    hi: (p) => `आपकी डिलीवरी ${p.date}, ${p.slot} के लिए बुक है।`,
    ta: (p) => `${p.date}, ${p.slot} உங்கள் ஆர்டரை டெலிவரி செய்யப் பதிவு செய்துள்ளோம்.`,
  },
  status_recorded: {
    en: () => 'Your request is recorded, and there is nothing more you need to do.',
    hinglish: () => 'Aapki request record ho chuki hai, aapko aur kuch nahi karna hai.',
    hi: () => 'आपका अनुरोध दर्ज हो चुका है, आपको और कुछ नहीं करना है।',
    ta: () => 'உங்கள் கோரிக்கை பதிவு செய்யப்பட்டுவிட்டது; நீங்கள் வேறு எதுவும் செய்ய வேண்டியதில்லை.',
  },
  // The hours are how we read the three words (SLOT_ENDS_AT_HOUR in nlu/dates.ts). The TMS knows no exact hour, so we promise none.
  talk_window: {
    en: () => 'Morning means before 12 noon, afternoon is 12 to 4 pm, and evening is 4 to 8 pm. The courier cannot fix an exact hour.',
    hinglish: () => 'Subah matlab dopahar 12 baje se pehle, dopahar matlab 12 se 4 baje tak, aur shaam matlab 4 se 8 baje tak. Courier exact time fix nahi kar sakta.',
    hi: () => 'सुबह यानी दोपहर 12 बजे से पहले, दोपहर यानी 12 से 4 बजे तक, और शाम यानी 4 से 8 बजे तक। कूरियर कोई पक्का समय तय नहीं कर सकता।',
    ta: () => 'காலை என்றால் மதியம் 12 மணிக்கு முன், மதியம் என்றால் 12 முதல் 4 மணி வரை, மாலை என்றால் 4 முதல் இரவு 8 மணி வரை. குறிப்பிட்ட நேரத்தைக் கூரியரால் உறுதி செய்ய முடியாது.',
  },
  // Open box, exchange, warranty: the seller's rules. We do not know them, so we do not guess.
  talk_product: {
    en: (p) => `Questions about the product itself, such as size, exchange or what happens after delivery, are answered by ${p.brand}, the seller. I look after the delivery.`,
    hinglish: (p) => `Product se judi jaankari, jaise size, exchange ya delivery ke baad kya hoga, ${p.brand} (seller) hi de payenge. Hum delivery sambhalte hain.`,
    hi: (p) => `प्रोडक्ट से जुड़ी जानकारी, जैसे साइज़, एक्सचेंज या डिलीवरी के बाद क्या होगा, ${p.brand} (विक्रेता) ही दे पाएँगे। हम डिलीवरी सँभालते हैं।`,
    ta: (p) => `பொருள் தொடர்பான கேள்விகளுக்கு, உதாரணமாக அளவு, பொருளை மாற்றுவது அல்லது டெலிவரிக்குப் பிறகு என்ன நடக்கும் என்பதற்கு, விற்பனையாளரான ${p.brand} தான் பதில் சொல்ல முடியும். நாங்கள் டெலிவரியை மட்டும் கவனித்துக்கொள்கிறோம்.`,
  },
  // We do not argue and do not admit a fault we cannot check. The timeline gets the event `attempt_disputed`.
  talk_not_attempted: {
    en: (p) => `I am sorry about that.${p.attempt ? ` Our record shows an attempt ${p.attempt}.` : ''} I have noted on your order that you say nobody came.`,
    hinglish: (p) => `Iske liye maafi chahte hain.${p.attempt ? ` Hamare record ke hisaab se ${p.attempt} ek koshish hui thi.` : ''} Aapne bataya ki koi nahi aaya; yeh humne aapke order par note kar liya hai.`,
    hi: (p) => `इसके लिए क्षमा चाहते हैं।${p.attempt ? ` हमारे रिकॉर्ड के अनुसार ${p.attempt} एक कोशिश हुई थी।` : ''} आपने बताया कि कोई नहीं आया; यह हमने आपके ऑर्डर पर नोट कर लिया है।`,
    ta: (p) => `இதற்காக வருந்துகிறோம்.${p.attempt ? ` எங்கள் பதிவின்படி ${p.attempt} ஒரு டெலிவரி முயற்சி நடந்துள்ளது.` : ''} யாரும் வரவில்லை என்று நீங்கள் கூறியதை உங்கள் ஆர்டரில் குறித்துள்ளோம்.`,
  },
  talk_missed: {
    en: () => 'No problem at all, that happens.',
    hinglish: () => 'Koi baat nahi, aisa ho jaata hai.',
    hi: () => 'कोई बात नहीं, ऐसा हो जाता है।',
    ta: () => 'பரவாயில்லை, அப்படி நடப்பது சகஜம்தான்.',
  },
  // The same two in a few words, in front of a read-back: "Sorry I missed the call. Please come tomorrow evening."
  lead_missed: {
    en: () => 'No problem at all.',
    hinglish: () => 'Koi baat nahi.',
    hi: () => 'कोई बात नहीं।',
    ta: () => 'பரவாயில்லை.',
  },
  lead_upset: {
    en: () => 'I am sorry for the trouble.',
    hinglish: () => 'Pareshani ke liye maafi chahte hain.',
    hi: () => 'परेशानी के लिए क्षमा चाहते हैं।',
    ta: () => 'சிரமத்திற்கு வருந்துகிறோம்.',
  },
  talk_later: {
    en: () => 'No problem, take your time. Just reply here when you are ready.',
    hinglish: () => 'Koi baat nahi, aaram se. Jab time mile, yahin reply kar dijiye.',
    hi: () => 'कोई बात नहीं, आराम से। जब समय मिले, यहीं जवाब दे दीजिए।',
    ta: () => 'பரவாயில்லை, அவசரமில்லை. நேரம் கிடைக்கும்போது இங்கேயே பதில் அனுப்புங்கள்.',
  },
  talk_upset: {
    en: () => 'I am sorry for the trouble this has caused you. Let us sort it out now.',
    hinglish: () => 'Aapko hui pareshani ke liye maafi chahte hain. Chaliye ise abhi theek karte hain.',
    hi: () => 'आपको हुई परेशानी के लिए क्षमा चाहते हैं। चलिए इसे अभी ठीक करते हैं।',
    ta: () => 'உங்களுக்கு ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம். இப்போதே இதைச் சரி செய்வோம்.',
  },
} satisfies Record<string, Tpl>;
