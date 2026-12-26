// /call/<token>: the simulated call on a page of its own. It rings when it is opened, so its link can go to a phone.
// The token is the chat's own secret, and what is agreed here stands in that chat.
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from '../icons.tsx';
import { go } from '../nav.ts';
import { VoiceCall } from './VoiceCall.tsx';

const COPY: Record<string, [copy: string, copied: string]> = {
  en: ['Copy this link to take the call on your phone', 'Link copied. Open it on your phone.'],
  hinglish: ['Phone par call lene ke liye link copy kijiye', 'Link copy ho gaya. Ise phone par kholiye.'],
  hi: ['फ़ोन पर कॉल लेने के लिए लिंक कॉपी कीजिए', 'लिंक कॉपी हो गया। इसे फ़ोन पर खोलिए।'],
  ta: ['போனில் அழைப்பை எடுக்க இந்த இணைப்பை நகலெடுங்கள்', 'இணைப்பு நகலெடுக்கப்பட்டது. போனில் திறக்கவும்.'],
};

export function Call({ token }: { token: string }) {
  const [chat, setChat] = useState<{ brand: string; language: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.title = 'Dellivery is calling';
    api
      .chat(token)
      .then(setChat, (err: Error) =>
        setProblem(err.message === 'chat not found' ? 'This call link does not work' : 'The call cannot be placed right now'),
      );
  }, [token]);

  if (problem) {
    return (
      <main className="chat-empty">
        <h1>{problem}</h1>
        <p>Open the link from your latest delivery message again.</p>
        <p>
          <a href="/">Go to the start page</a>
        </p>
      </main>
    );
  }
  return (
    <main className="call-page">
      {chat && <VoiceCall token={token} brand={chat.brand} language={chat.language} toChat={() => go('/c/' + token)} />}
      {chat && (
        <button
          type="button"
          className="call-link"
          onClick={() => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true))}
        >
          <Icon name={copied ? 'check' : 'copy'} />
          {COPY[chat.language][copied ? 1 : 0]}
        </button>
      )}
    </main>
  );
}
