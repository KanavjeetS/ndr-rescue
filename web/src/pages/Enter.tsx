// The door of the desk. The public demo asks one question and lets everybody in as a guest. A desk with a password of its own asks for that.
import { useEffect, useState, type FormEvent } from 'react';
import { api, signedInAs } from '../api.ts';
import { Icon } from '../icons.tsx';
import { enter } from '../nav.ts';
import { Ask } from './Ask.tsx';

/** Every browser gets its own number: a chat is held under a name, and two people called "Guest" would hold each other's. */
function guestName(): string {
  const mine = () => 'Guest ' + (1000 + Math.floor(Math.random() * 9000));
  try {
    const name = localStorage.getItem('desk_guest') ?? mine();
    localStorage.setItem('desk_guest', name);
    return name;
  } catch {
    return mine();
  }
}

/** One button, one question, and the desk is open. */
export function OpenDesk({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<'' | 'asked' | 'busy'>('');
  const [error, setError] = useState('');
  async function yes() {
    setStep('busy');
    setError('');
    try {
      await api.login(signedInAs() || guestName());
      enter();
      onDone();
    } catch {
      setError('The server is not answering. Try again.');
      setStep('');
    }
  }
  if (!step) {
    return (
      <>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="primary" onClick={() => setStep('asked')}>
          <Icon name="headset" />
          Open desk
        </button>
      </>
    );
  }
  return (
    <Ask question="Open the desk as a guest? All customers in it are test data." no={() => step === 'asked' && setStep('')}>
      <button type="button" className="primary" disabled={step === 'busy'} onClick={() => void yes()}>
        {step === 'busy' ? 'Opening' : 'Yes, open'}
      </button>
      <button type="button" disabled={step === 'busy'} onClick={() => setStep('')}>
        No
      </button>
    </Ask>
  );
}

/** For a desk with a password of its own. */
export function PasswordForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.login(name.trim() || 'ops', password);
      onDone();
    } catch (err) {
      const m = (err as Error).message;
      setError(
        m === 'wrong password'
          ? 'That password is not right.'
          : m.startsWith('too many')
            ? 'Too many wrong passwords. Wait a minute, then try again.'
            : 'The server is not answering. Try again.',
      );
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <label>
        Your name
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" />
        <small>Shown next to what you do.</small>
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        Sign in
      </button>
    </form>
  );
}

/** Whether the desk is open to everybody. null: not known yet. Without an answer it is taken for closed, and the form says what is wrong. */
export function useOpenDesk(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    api
      .demo()
      .then((d) => setOpen(d.open_console))
      .catch(() => setOpen(false));
  }, []);
  return open;
}
