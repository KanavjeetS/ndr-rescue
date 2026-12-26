// What each brand allows the agent to do. A change applies from the next message on.
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Icon, Tag } from '../icons.tsx';
import { LANGUAGE, listed, moment, notLoaded, trouble } from '../labels.ts';
import { useLive } from '../live.ts';
import { Skeleton } from '../motion.tsx';
import { arrive } from '../nav.ts';

type Config = { tone: string; allowed_actions: string[]; languages: string[]; hinglish_openers: boolean; support_contact: string };
type Change = { at: string; by: string; what: (keyof Config)[] };
type Brand = { brand: string; config: Config; changes: Change[] };
const SETTING: Record<keyof Config, string> = {
  tone: 'the tone',
  allowed_actions: 'what the agent may do',
  languages: 'the languages',
  hinglish_openers: 'the first message in Hinglish',
  support_contact: 'the contact',
};
const ACTIONS: Record<string, string> = {
  reattempt: 'Book a re-attempt',
  address: 'Correct the address',
  prepaid: 'Switch to online payment',
  rto: 'Return to the brand',
};

/** Changes that are not saved yet, by brand: a look at another brand or another page must not throw them away. */
const unsaved: Record<string, Config> = {};

/** Nothing here changes by itself, but the bar above says whether the desk is connected. */
const nothing = () => undefined;

export function Brands() {
  useLive(nothing);
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [usual, setUsual] = useState<{ defaults: Config; for_an_hour: boolean; may_change: boolean } | null>(null);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    document.title = 'Brands, NDR desk';
    api
      .brands()
      .then((b) => {
        setBrands(b.brands);
        setUsual(b);
        setChosen(b.brands[0]?.brand ?? '');
      })
      .catch((e) => setError(notLoaded(e)));
  }, []);

  if (error)
    return (
      <main className="case-empty">
        <p className="error" role="alert">
          The brands could not be loaded. {error}
        </p>
      </main>
    );
  if (!brands || !usual)
    return (
      <main className="brands" aria-busy="true">
        <div className="head">
          <h1>Brands</h1>
        </div>
        <p className="visually-hidden" role="status">
          Loading the brands
        </p>
        <Skeleton of="panels" n={2} />
      </main>
    );
  const current = brands.find((b) => b.brand === chosen);
  if (!current)
    return (
      <main className="case-empty">
        <p>Brands appear here with their first failed delivery.</p>
      </main>
    );
  return (
    <main className="brands">
      <div className="head">
        <h1 tabIndex={-1} ref={arrive}>
          Brands
        </h1>
        <label className="brand-pick">
          <span className="visually-hidden">Brand</span>
          <select value={chosen} onChange={(e) => setChosen(e.target.value)}>
            {brands.map((b) => (
              <option key={b.brand}>{b.brand}</option>
            ))}
          </select>
        </label>
      </div>
      {usual.for_an_hour && <p className="note">This desk is open to everybody, so a change lasts for one hour. Then the usual settings are back.</p>}
      {!usual.may_change && <p className="note">Only a lead can change these settings. You see what the agent goes by.</p>}
      <BrandForm
        key={chosen}
        brand={chosen}
        config={current.config}
        usual={usual.defaults}
        unsaved={unsaved}
        locked={usual.for_an_hour}
        readOnly={!usual.may_change}
        onSaved={(saved) => setBrands(brands.map((b) => (b.brand === chosen ? { brand: chosen, ...saved } : b)))}
      />
      <section className="card" aria-labelledby="changes">
        <h2 id="changes">Changes</h2>
        {current.changes.length === 0 ? (
          <p className="note">Nobody has changed these settings yet.</p>
        ) : (
          <ul className="changes">
            {current.changes.map((c) => (
              <li key={c.at}>
                <b>{c.by}</b> changed {listed(c.what.map((w) => SETTING[w] ?? w))}, {moment(c.at)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function BrandForm({
  brand,
  config,
  usual,
  unsaved,
  locked,
  readOnly,
  onSaved,
}: {
  brand: string;
  config: Config;
  usual: Config;
  unsaved: Record<string, Config>;
  /** On the open desk nobody may put their own contact there (server: ops.ts). */
  locked: boolean;
  /** Not a lead: the server would refuse the change. */
  readOnly: boolean;
  onSaved: (saved: Pick<Brand, 'config' | 'changes'>) => void;
}) {
  const [c, setC] = useState(unsaved[brand] ?? config);
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [problem, setProblem] = useState('');
  const change = (part: Partial<Config>) => {
    setC((unsaved[brand] = { ...c, ...part }));
    setState('');
    setProblem('');
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  async function save(e: FormEvent) {
    e.preventDefault();
    setState('saving');
    try {
      onSaved(await api.saveBrand(brand, c));
      delete unsaved[brand];
      setState('saved');
    } catch (err) {
      setState('');
      setProblem(trouble(err));
    }
  }
  return (
    <form className="settings" onSubmit={save} {...(readOnly ? { inert: '' } : {})}>
      <div className="stack">
        <fieldset className="card">
          <legend>Tone</legend>
          {['friendly', 'formal'].map((t) => (
            <label key={t} className="tick">
              <input type="radio" name="tone" checked={c.tone === t} onChange={() => change({ tone: t })} />
              {t === 'friendly' ? 'Friendly, with the first name' : 'Formal, without a name'}
            </label>
          ))}
        </fieldset>
        <fieldset className="card">
          <legend>Contact</legend>
          <label>
            Email or phone
            <input
              value={c.support_contact}
              maxLength={80}
              required
              disabled={locked}
              onChange={(e) => change({ support_contact: e.target.value })}
            />
          </label>
          <p className="note">Customers get it for refunds and other questions that the agent does not answer.</p>
          {locked && (
            <small className="note">
              Locked: customers write to this address, and this desk is open to everybody. A desk with a password can change it.
            </small>
          )}
        </fieldset>
      </div>
      <fieldset className="card">
        <legend>Allowed fixes</legend>
        {Object.entries(ACTIONS).map(([a, label]) => (
          <label key={a} className="tick">
            <input
              type="checkbox"
              checked={c.allowed_actions.includes(a)}
              onChange={() => change({ allowed_actions: toggle(c.allowed_actions, a) })}
            />
            {label}
          </label>
        ))}
        <p className="note">
          The agent does not offer what is unticked. A customer who asks for it all the same is passed to the desk; without online payment they are
          asked for cash at the door.
        </p>
      </fieldset>
      <fieldset className="card">
        <legend>Languages</legend>
        {Object.entries(LANGUAGE).map(([l, label]) => (
          <label key={l} className="tick">
            <input
              type="checkbox"
              checked={c.languages.includes(l)}
              disabled={c.languages.length === 1 && c.languages[0] === l}
              onChange={() => change({ languages: toggle(c.languages, l) })}
            />
            {label}
          </label>
        ))}
        <label className="tick">
          <input type="checkbox" checked={c.hinglish_openers} onChange={() => change({ hinglish_openers: !c.hinglish_openers })} />
          Hinglish first, when the language is not known
        </label>
      </fieldset>
      <div className="toolbar" hidden={readOnly}>
        <button className="primary" disabled={state === 'saving'}>
          <Icon name="check" />
          Save
        </button>
        <button type="button" disabled={state === 'saving'} onClick={() => change({ ...usual, support_contact: c.support_contact })}>
          <Icon name="back" />
          Usual settings
        </button>
      </div>
      <p role="status">
        {state === 'saved' && <Tag tone="green" text={`Saved. The next message for ${brand} uses it.`} />}
        {state === '' && unsaved[brand] && !problem && 'Not saved yet.'}
        {problem && <span className="error">Not saved. {problem}</span>}
      </p>
    </form>
  );
}
