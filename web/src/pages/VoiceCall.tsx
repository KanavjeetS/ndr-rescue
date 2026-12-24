// The simulated phone call for a customer who did not answer the chat. The browser reads the script aloud and
// always shows it too, because many devices have no Hindi or Tamil voice. A key press goes to the same agent.
import { useEffect, useRef, useState } from 'react';

const VOICE: Record<string, string> = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };

export function VoiceCall({ brand, script, language, onKey }: { brand: string; script: string; language: string; onKey: (digit: string) => void }) {
  const [answered, setAnswered] = useState(false);
  const box = useRef<HTMLDialogElement>(null);

  // showModal keeps keyboard focus inside the call and lets Escape hang up.
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
    return () => window.speechSynthesis?.cancel();
  }, []);

  function answer() {
    setAnswered(true);
    if (!window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(script);
    speech.lang = VOICE[language];
    speech.rate = 0.95;
    window.speechSynthesis.speak(speech);
  }
  function press(digit: string) {
    window.speechSynthesis?.cancel();
    box.current?.close();
    onKey(digit);
  }

  return (
    <dialog ref={box} className="call" aria-label={`Call about your ${brand} order`} onCancel={(e) => { e.preventDefault(); press(''); }}>
      <p className="call-from">Dellivery</p>
      <p className="call-about">{answered ? `About your ${brand} order` : `Incoming call about your ${brand} order`}</p>
      {answered ? (
        <>
          <p className="call-script" lang={language === 'hinglish' ? 'hi-Latn' : language}>{script}</p>
          <div className="keypad">
            {['1', '2', '3'].map((d) => <button key={d} type="button" onClick={() => press(d)}>{d}</button>)}
          </div>
          <button type="button" className="hang-up" onClick={() => press('')}>Hang up</button>
        </>
      ) : (
        <div className="call-choice">
          <button type="button" className="hang-up" onClick={() => press('')}>Decline</button>
          <button type="button" className="answer" onClick={answer} autoFocus>Answer</button>
        </div>
      )}
      <p className="call-note">This is a simulated call. No phone number is dialled.</p>
    </dialog>
  );
}
