// The sound of the simulated call: the ringing, and the browser reading the sentences aloud.
//
// There is no speech recognition, on purpose. The browser's own one sends what the microphone hears to the browser
// maker's servers, and rule 5 (CLAUDE.md) keeps what customers say away from third parties. They answer with keys.
// Some reading voices run on a server too. What we read holds no name, phone or address (tests/voice.test.ts checks
// it), and a voice on the device is taken first.

const TAG: Record<string, string> = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };
const tagOf = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-'); // Android writes hi_IN

/** Rings until the returned function is called. Silent where the browser wants a click first. */
export function ring(): () => void {
  if (!window.AudioContext) return () => undefined;
  const audio = new AudioContext();
  const burst = () => {
    for (const at of [0, 0.6]) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = 400; // the ringing tone of an Indian phone line: 400 Hz, twice, then a pause
      volume.gain.value = 0.07;
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + at);
      tone.stop(audio.currentTime + at + 0.4);
    }
  };
  audio.resume().then(burst, () => undefined);
  const timer = window.setInterval(() => audio.state === 'running' && burst(), 3000);
  return () => {
    window.clearInterval(timer);
    void audio.close();
  };
}

/** Call it inside the click that answers: phones let a page speak only if the first word follows a tap directly. */
export function openVoice(): void {
  window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
}
export function hush(): void {
  window.speechSynthesis?.cancel();
}

/** Reads the lines one after the other. Returns false if this browser has no voice for the language, and calls `noVoice` if that
 *  shows only when it tries: then the text on the screen has to do. */
export function speak(lines: string[], language: string, onLine: (index: number) => void, noVoice: () => void): boolean {
  if (!window.speechSynthesis) return false;
  hush();
  const tag = TAG[language];
  const all = speechSynthesis.getVoices(); // empty until the browser has loaded them; it then picks one by `lang`
  const points = (v: SpeechSynthesisVoice) => (v.localService ? 2 : 0) + (tagOf(v) === tag ? 1 : 0);
  const voice = all.filter((v) => tagOf(v).startsWith(tag.slice(0, 2))).sort((a, b) => points(b) - points(a))[0];
  if (all.length && !voice) return false;
  // One utterance per line: Chrome cuts a long one off after about 15 seconds.
  lines.forEach((line, i) => {
    const speech = new SpeechSynthesisUtterance(line);
    speech.lang = tag;
    if (voice) speech.voice = voice;
    speech.rate = 0.95;
    speech.onstart = () => onLine(i);
    speech.onerror = (e) => {
      if (['language-unavailable', 'voice-unavailable', 'synthesis-unavailable'].includes(e.error)) noVoice();
    };
    speechSynthesis.speak(speech);
  });
  return true;
}
