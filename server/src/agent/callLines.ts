// What the simulated phone call says besides the engine's own sentences (the read-back is always the engine's).
// templates.ts spreads these into TEMPLATES, so `render` stays the only door for customer text and the lint test reads
// them too. They hold no name, phone or address: the browser may read them aloud with a voice that runs on a server.
import type { Tpl } from './templates.ts';

export const CALL_LINES = {
  voice_open: {
    en: (p) => `Hello, this is Dellivery, calling about your ${p.brand} order.`,
    hinglish: (p) => `Namaste, yeh call Dellivery se aapke ${p.brand} order ke baare mein hai.`,
    hi: (p) => `नमस्ते, यह कॉल Dellivery की ओर से आपके ${p.brand} ऑर्डर के बारे में है।`,
    ta: (p) => `வணக்கம், உங்கள் ${p.brand} ஆர்டர் பற்றி Dellivery-யிலிருந்து அழைக்கிறோம்.`,
  },
  // ---- why we call: where the order stands right now ----
  voice_why: {
    en: () => 'We could not deliver it. What would you like us to do?',
    hinglish: () => 'Hum ise deliver nahi kar paaye. Bataiye, ab kya karein?',
    hi: () => 'हम इसे पहुँचा नहीं पाए। बताइए, अब क्या करें?',
    ta: () => 'அதை டெலிவரி செய்ய முடியவில்லை. இப்போது என்ன செய்யலாம்?',
  },
  voice_why_address: {
    en: () => 'We could not deliver it because of a problem with the address. Please write the correct address in our chat.',
    hinglish: () => 'Address mein dikkat ki wajah se hum ise deliver nahi kar paaye. Please sahi address hamari chat mein likhiye.',
    hi: () => 'पते में दिक्कत की वजह से हम इसे पहुँचा नहीं पाए। कृपया सही पता हमारी चैट में लिखिए।',
    ta: () => 'முகவரியில் உள்ள சிக்கலால் அதை டெலிவரி செய்ய முடியவில்லை. சரியான முகவரியை எங்கள் சாட்டில் எழுதுங்கள்.',
  },
  voice_open_in_chat: {
    en: () => 'We have asked you something in the chat. Please answer it there.',
    hinglish: () => 'Humne chat mein aapse kuch poocha hai. Please wahin jawab dijiye.',
    hi: () => 'हमने चैट में आपसे कुछ पूछा है। कृपया वहीं जवाब दीजिए।',
    ta: () => 'சாட்டில் உங்களிடம் ஒன்று கேட்டிருக்கிறோம். அங்கேயே பதிலளியுங்கள்.',
  },
  voice_team: {
    en: () => 'Our team is looking after your order and will write to you in the chat.',
    hinglish: () => 'Aapka order hamari team dekh rahi hai. Woh aapko chat mein likhenge.',
    hi: () => 'आपका ऑर्डर हमारी टीम देख रही है। वे आपको चैट में लिखेंगे।',
    ta: () => 'உங்கள் ஆர்டரை எங்கள் குழு கவனித்து வருகிறது. அவர்கள் சாட்டில் உங்களுக்கு எழுதுவார்கள்.',
  },
  // ---- the keys ----
  voice_deliver: {
    en: () => 'To have it delivered, press 1.',
    hinglish: () => 'Order mangwane ke liye 1 dabaiye.',
    hi: () => 'ऑर्डर मँगवाने के लिए 1 दबाइए।',
    ta: () => 'டெலிவரி வேண்டும் என்றால் 1 அழுத்துங்கள்.',
  },
  voice_return: {
    en: () => 'To return the order, press 2.',
    hinglish: () => 'Order wapas bhejne ke liye 2 dabaiye.',
    hi: () => 'ऑर्डर वापस भेजने के लिए 2 दबाइए।',
    ta: () => 'ஆர்டரைத் திருப்பி அனுப்ப 2 அழுத்துங்கள்.',
  },
  voice_person: {
    en: () => 'To talk to our team, press 3.',
    hinglish: () => 'Hamari team se baat karne ke liye 3 dabaiye.',
    hi: () => 'हमारी टीम से बात करने के लिए 3 दबाइए।',
    ta: () => 'எங்கள் குழுவுடன் பேச 3 அழுத்துங்கள்.',
  },
  voice_stop: {
    en: () => 'To stop all our messages and calls, press 8.',
    hinglish: () => 'Hamare sabhi messages aur calls band karne ke liye 8 dabaiye.',
    hi: () => 'हमारे सभी संदेश और कॉल बंद करने के लिए 8 दबाइए।',
    ta: () => 'எங்கள் செய்திகளையும் அழைப்புகளையும் நிறுத்த 8 அழுத்துங்கள்.',
  },
  voice_repeat: {
    en: () => 'To hear this again, press 9.',
    hinglish: () => 'Dobara sunne ke liye 9 dabaiye.',
    hi: () => 'दोबारा सुनने के लिए 9 दबाइए।',
    ta: () => 'மீண்டும் கேட்க 9 அழுத்துங்கள்.',
  },
  voice_end: {
    en: () => 'To end the call, press 0.',
    hinglish: () => 'Call khatm karne ke liye 0 dabaiye.',
    hi: () => 'कॉल ख़त्म करने के लिए 0 दबाइए।',
    ta: () => 'அழைப்பை முடிக்க 0 அழுத்துங்கள்.',
  },
  voice_ask_day: {
    en: () => 'Which day suits you?',
    hinglish: () => 'Kaun sa din theek rahega?',
    hi: () => 'कौन सा दिन ठीक रहेगा?',
    ta: () => 'எந்த நாள் வசதி?',
  },
  voice_day: {
    en: (p) => `For ${p.date}, press ${p.key}.`,
    hinglish: (p) => `${p.date} ke liye ${p.key} dabaiye.`,
    hi: (p) => `${p.date} के लिए ${p.key} दबाइए।`,
    ta: (p) => `${p.date} என்றால் ${p.key} அழுத்துங்கள்.`,
  },
  voice_slot: {
    en: (p) => `For the ${p.slot}, press ${p.key}.`,
    hinglish: (p) => `${p.slot} ke liye ${p.key} dabaiye.`,
    hi: (p) => `${p.slot} के लिए ${p.key} दबाइए।`,
    ta: (p) => `${p.slot} என்றால் ${p.key} அழுத்துங்கள்.`,
  },
  voice_yes: {
    en: () => 'If that is right, press 1.',
    hinglish: () => 'Sahi hai toh 1 dabaiye.',
    hi: () => 'सही है तो 1 दबाइए।',
    ta: () => 'சரி என்றால் 1 அழுத்துங்கள்.',
  },
  voice_no: {
    en: () => 'If not, press 2.',
    hinglish: () => 'Nahi toh 2 dabaiye.',
    hi: () => 'नहीं तो 2 दबाइए।',
    ta: () => 'இல்லை என்றால் 2 அழுத்துங்கள்.',
  },
  // ---- after a key ----
  voice_unchanged: {
    en: () => 'All right, nothing has been changed.',
    hinglish: () => 'Theek hai, kuch nahi badla gaya.',
    hi: () => 'ठीक है, कुछ नहीं बदला गया।',
    ta: () => 'சரி, எதுவும் மாற்றப்படவில்லை.',
  },
  voice_not_offered: {
    en: () => 'Sorry, that key does nothing here.',
    hinglish: () => 'Sorry, yeh number yahan kaam nahi karta.',
    hi: () => 'क्षमा करें, यह नंबर यहाँ काम नहीं करता।',
    ta: () => 'மன்னிக்கவும், இந்த எண் இங்கே பயன்படாது.',
  },
  voice_bye: {
    en: () => 'Thank you. You can write to us in the chat at any time.',
    hinglish: () => 'Dhanyavaad. Aap hamein chat mein kabhi bhi likh sakte hain.',
    hi: () => 'धन्यवाद। आप हमें चैट में कभी भी लिख सकते हैं।',
    ta: () => 'நன்றி. நீங்கள் எப்போது வேண்டுமானாலும் சாட்டில் எங்களுக்கு எழுதலாம்.',
  },
} satisfies Record<string, Tpl>;
