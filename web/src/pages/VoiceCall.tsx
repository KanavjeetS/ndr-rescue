// The simulated phone call: it rings, reads each sentence aloud and always shows it too, because many devices have no
// Hindi or Tamil voice. What is said and which keys count comes from the server (server/src/agent/call.ts); only the
// few words around it live here. Used by the page /call/<token> and, after an unanswered reminder, over the open chat.
import { useEffect, useRef, useState } from 'react';
import { api, type CallPrompt } from '../api.ts';
import { Icon, Mark } from '../icons.tsx';
import { hush, openVoice, ring, speak } from '../sound.ts';

/** How long it rings before it counts as not answered. */
const RINGS_FOR_MS = 30_000;
type Phase = 'placing' | 'ringing' | 'talking' | 'ended' | 'missed' | 'stopped' | 'failed';

const WORDS: Record<
  string,
  Record<
    'incoming' | 'about' | 'answer' | 'decline' | 'ended' | 'missed' | 'stopped' | 'failed' | 'again' | 'chat' | 'retry' | 'noVoice' | 'note',
    string
  >
> = {
  en: {
    incoming: 'Incoming call about your order from',
    about: 'About your order from',
    answer: 'Answer',
    decline: 'Decline',
    ended: 'Call ended',
    missed: 'Missed call',
    stopped: 'You asked us to stop, so we do not call.',
    failed: 'The call did not connect',
    again: 'Call me again',
    chat: 'Go on in the chat',
    retry: 'That did not get through. Please press the key again.',
    noVoice: 'This browser has no voice for this language, so please read the call here. A phone or Microsoft Edge usually speaks it.',
    note: 'This is a simulated call in your browser. No phone number is dialled.',
  },
  hinglish: {
    incoming: 'Call aa rahi hai, aapke order ke baare mein:',
    about: 'Aapke order ke baare mein:',
    answer: 'Uthaiye',
    decline: 'Kaat dijiye',
    ended: 'Call khatm hui',
    missed: 'Call chhoot gayi',
    stopped: 'Aapne mana kiya tha, isliye hum call nahi karte.',
    failed: 'Call nahi lagi',
    again: 'Dobara call kijiye',
    chat: 'Chat mein aage badhein',
    retry: 'Woh number nahi pahuncha. Please dobara dabaiye.',
    noVoice: 'Is browser mein is bhasha ki awaaz nahi hai, isliye please yahin padh lijiye. Phone ya Microsoft Edge aam taur par bolta hai.',
    note: 'Yeh browser mein ek simulated call hai. Koi phone number dial nahi hota.',
  },
  hi: {
    incoming: 'कॉल आ रही है, आपके ऑर्डर के बारे में:',
    about: 'आपके ऑर्डर के बारे में:',
    answer: 'उठाइए',
    decline: 'काट दीजिए',
    ended: 'कॉल ख़त्म हुई',
    missed: 'कॉल छूट गई',
    stopped: 'आपने मना किया था, इसलिए हम कॉल नहीं करते।',
    failed: 'कॉल नहीं लगी',
    again: 'दोबारा कॉल कीजिए',
    chat: 'चैट में आगे बढ़ें',
    retry: 'वह नंबर नहीं पहुँचा। कृपया दोबारा दबाइए।',
    noVoice: 'इस ब्राउज़र में हिंदी आवाज़ नहीं है, इसलिए कृपया यहीं पढ़ लीजिए। फ़ोन या Microsoft Edge आम तौर पर हिंदी बोलता है।',
    note: 'यह ब्राउज़र में एक सिम्युलेटेड कॉल है। कोई फ़ोन नंबर डायल नहीं होता।',
  },
  ta: {
    incoming: 'அழைப்பு வருகிறது, உங்கள் ஆர்டர் பற்றி:',
    about: 'உங்கள் ஆர்டர் பற்றி:',
    answer: 'எடுங்கள்',
    decline: 'நிராகரி',
    ended: 'அழைப்பு முடிந்தது',
    missed: 'தவறிய அழைப்பு',
    stopped: 'நீங்கள் நிறுத்தச் சொன்னதால் நாங்கள் அழைப்பதில்லை.',
    failed: 'அழைப்பு இணைக்கப்படவில்லை',
    again: 'மீண்டும் அழையுங்கள்',
    chat: 'சாட்டில் தொடருங்கள்',
    retry: 'அந்த எண் வந்து சேரவில்லை. மீண்டும் அழுத்துங்கள்.',
    noVoice: 'இந்த உலாவியில் தமிழ்க் குரல் இல்லை, அதனால் இங்கேயே படித்துக்கொள்ளுங்கள். போன் அல்லது Microsoft Edge பொதுவாகத் தமிழில் பேசும்.',
    note: 'இது உலாவியில் நடக்கும் மாதிரி அழைப்பு. எந்த போன் எண்ணும் டயல் செய்யப்படாது.',
  },
};
export const langTag = (language: string) => (language === 'hinglish' ? 'hi-Latn' : language);

type Props = { token: string; brand: string; language: string; /** The way on: to the chat page, or back to the chat below. */ toChat: () => void };

export function VoiceCall({ token, brand, language, toChat }: Props) {
  const [phase, setPhase] = useState<Phase>('placing');
  const [prompt, setPrompt] = useState<CallPrompt | null>(null);
  const [reading, setReading] = useState(-1);
  const [silent, setSilent] = useState(false);
  const [retry, setRetry] = useState(false);
  const [standIn, setStandIn] = useState(false);
  const busy = useRef(false);
  const shownAt = useRef(0);
  const script = useRef<HTMLParagraphElement>(null);
  const words = WORDS[language];

  useEffect(() => {
    window.speechSynthesis?.getVoices(); // the first call makes the browser load its voices
    return hush;
  }, []);

  // The server decides whether it may ring at all: never after a STOP.
  useEffect(() => {
    if (phase !== 'placing') return;
    let current = true;
    api.callPlaced(token).then(
      (r) => {
        if (!current) return;
        setStandIn(r.stand_in);
        setPhase(r.rings ? 'ringing' : 'stopped');
      },
      () => current && setPhase('failed'),
    );
    return () => void (current = false);
  }, [phase, token]);

  useEffect(() => {
    if (phase !== 'ringing') return;
    const stopRinging = ring();
    const timer = window.setTimeout(() => {
      setPhase('missed');
      api.callNotTaken(token, 'no_answer').catch(() => undefined);
    }, RINGS_FOR_MS);
    return () => {
      stopRinging();
      window.clearTimeout(timer);
    };
  }, [phase, token]);

  // Each new sentence takes the focus, so a screen reader reads it and a second Enter cannot hit the next question.
  useEffect(() => {
    script.current?.focus();
  }, [prompt]);

  function show(p: CallPrompt, digit = '') {
    setPrompt(p);
    setRetry(false);
    setReading(-1);
    shownAt.current = Date.now();
    setPhase(!p.over ? 'talking' : digit === '8' || !p.say ? 'stopped' : 'ended');
    setSilent(!speak([p.say, ...p.keys.map((k) => k.text)], p.language, setReading, () => setSilent(true)));
  }

  async function answer() {
    if (busy.current) return;
    busy.current = true;
    openVoice();
    await api.callAnswered(token).then(show, () => setPhase('failed'));
    busy.current = false;
  }
  function decline() {
    api.callNotTaken(token, 'declined').catch(() => undefined);
    toChat();
  }
  async function press(digit: string) {
    // A double tap must not answer a question that nobody has heard yet.
    if (!prompt || busy.current || (digit !== '0' && Date.now() - shownAt.current < 400)) return;
    busy.current = true;
    hush();
    await api.callKey(token, digit, prompt.at).then(
      (p) => show(p, digit),
      () => (digit === '0' ? setPhase('ended') : setRetry(true)),
    );
    busy.current = false;
  }

  // The number keys of a keyboard work too. Escape hangs up.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (phase === 'talking' && /^[0-9]$/.test(e.key)) void press(e.key);
      if (e.key === 'Escape' && phase === 'talking') void press('0');
      if (e.key === 'Escape' && phase === 'ringing') decline();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const over = phase === 'ended' || phase === 'missed' || phase === 'stopped' || phase === 'failed';
  const heading =
    phase === 'placing'
      ? ''
      : phase === 'ringing'
        ? `${words.incoming} ${brand}`
        : phase === 'talking'
          ? `${words.about} ${brand}`
          : words[phase === 'stopped' ? 'ended' : phase];
  return (
    <div className={`call ${phase}${silent ? ' silent' : ''}`} lang={langTag(language)}>
      <Mark />
      <h1 className="call-from">Dellivery</h1>
      <p className="call-about" role="status">
        {heading}
      </p>

      {silent && phase === 'talking' && (
        <p className="call-silent" role="status">
          {words.noVoice}
        </p>
      )}
      {(phase === 'talking' || over) && (
        <p className="call-script" ref={script} tabIndex={-1}>
          {phase === 'stopped' ? prompt?.say || words.stopped : phase === 'talking' || phase === 'ended' ? prompt?.say : ''}
        </p>
      )}
      {phase === 'talking' && prompt && (
        <ul className="call-keys">
          {prompt.keys.map(({ key, text }, i) => (
            <li key={key} className={key === '0' ? 'call-end' : key === '8' || key === '9' ? 'quiet' : undefined}>
              <button type="button" onClick={() => void press(key)} data-reading={reading === i + 1 || undefined}>
                <b aria-hidden="true">{key}</b>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
      {retry && (
        <p className="call-retry" role="alert">
          {words.retry}
        </p>
      )}

      {phase === 'ringing' && (
        <div className="call-choice">
          <button type="button" className="hang-up" onClick={decline}>
            <Icon name="phoneOff" />
            {words.decline}
          </button>
          <button type="button" className="answer" onClick={() => void answer()} autoFocus>
            <Icon name="phone" />
            {words.answer}
          </button>
        </div>
      )}
      {over && (
        <div className="call-choice after">
          <button type="button" className="answer" onClick={toChat}>
            <Icon name="chat" />
            {words.chat}
          </button>
          {phase !== 'stopped' && (
            <button type="button" onClick={() => setPhase('placing')}>
              <Icon name="phone" />
              {words.again}
            </button>
          )}
        </div>
      )}
      <p className="call-note">
        {words.note}
        {standIn && ' Test call on our stand-in for the TMS.'}
      </p>
    </div>
  );
}

/** The call over the open chat. showModal keeps the keyboard focus inside it. */
export function CallOverChat(props: Props) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  return (
    <dialog ref={box} className="call-over" aria-label="Dellivery" onCancel={(e) => e.preventDefault()} onClose={props.toChat}>
      <VoiceCall {...props} />
    </dialog>
  );
}
