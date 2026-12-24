// The live list. The filters live in the address bar, so Back, reload and a shared link all keep them.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { api } from '../api.ts';
import { ago, LANGUAGE, minutes, REASON, rupees, STAGE, STATE, statusOf } from '../labels.ts';
import { useLive } from '../live.ts';
import { Count, Ring, useChanged } from '../motion.tsx';
import { follow, go, lastList, useUrl } from '../nav.ts';

type Row = {
  id: string; awb: string; brand: string; reason_code: string; courier_remark: string; city: string; cod_amount: number; attempt_no: number; customer_name: string;
  state: string; outcome: string | null; language: string; human: number; flag: string; reminder_count: number; opened_at: string; last_customer_at: string | null; last_agent_at: string | null;
};
/** Sets a list's place in line, for the CSS that brings rows and cards in one after the other. */
export const nth = (i: number) => ({ '--i': i }) as CSSProperties;

export function Shipments() {
  const { search, searchParams } = useUrl();
  const [list, setList] = useState<{ total: number; conversations: Row[] } | null>(null);
  const [tally, setTally] = useState<any>(null);
  const [facets, setFacets] = useState<{ brands: string[]; cities: string[]; reasons: string[] } | null>(null);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [notice, setNotice] = useState('');
  const newNdr = useRef<HTMLDialogElement>(null);

  const load = useCallback(() => {
    const scope = new URLSearchParams(search).get('source') === 'eval' ? 'eval' : 'live';
    Promise.all([api.conversations(Object.fromEntries(new URLSearchParams(search))), api.metrics(scope)])
      .then(([l, m]) => { setList(l); setTally(m); setError(''); })
      .catch((e: Error) => setError(e.message));
  }, [search]);
  const connected = useLive(load);
  useEffect(() => { lastList.url = '/console' + search; }, [search]);
  useEffect(() => {
    document.title = 'NDR desk';
    api.facets().then(setFacets).catch(() => undefined);
  }, []);

  const value = (key: string) => searchParams.get(key) ?? '';
  function set(key: string, v: string) {
    const next = new URLSearchParams(search);
    if (v) next.set(key, v);
    else next.delete(key);
    go('/console' + (next.size ? '?' + next : ''), true);
  }
  /** A button that is on or off: pressing it again takes the filter away. */
  const flip = (key: string, v: string) => set(key, value(key) === v ? '' : v);
  const pick = (key: string, label: string, options: [string, string][], any = 'Any') => (
    <label>{label}
      <select value={value(key)} onChange={(e) => set(key, e.target.value)}>
        <option value="">{any}</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );

  async function simulate() {
    const { started, busy } = await api.simulate(12);
    setNotice(busy ? 'This minute\'s calls to the TMS are used up. Try again in a minute.' : started ? `${started} test customers are typing now. Real chats are left alone.` : 'Nothing was started.');
  }

  const filtered = [...searchParams.keys()].some((k) => k !== 'sort');
  return (
    <main className="shipments">
      <h1 className="visually-hidden">Shipments</h1>
      {tally && (
        <>
          <ul className="figures" aria-label="The desk at a glance">
            <li className="figure" style={nth(0)}><span className="figure-label">Contacted</span><b className="figure-value"><Count value={tally.contacted} /></b><span className="note">failed deliveries messaged</span></li>
            <li className="figure" style={nth(1)}><span className="figure-label">Replied</span><b className="figure-value"><Count value={tally.replied} /></b><span className="note">{tally.reply_rate_pct}% of those contacted</span><Ring pct={tally.reply_rate_pct} /></li>
            <li className="figure good" style={nth(2)}><span className="figure-label">Rescued</span><b className="figure-value"><Count value={tally.rescued} /></b><span className="note">{tally.rescued_pct}% back on track</span><Ring pct={tally.rescued_pct} /></li>
            <li style={nth(3)}>
              <button type="button" className={'figure' + (tally.needs_person ? ' wants-you' : '')} aria-pressed={value('needs_ops') === '1'} onClick={() => flip('needs_ops', '1')}>
                <span className="figure-label">Need a person</span><b className="figure-value"><Count value={tally.needs_person} /></b><span className="note">{value('needs_ops') ? 'showing only these' : 'press to show only these'}</span>
              </button>
            </li>
            <li className="figure" style={nth(4)}><span className="figure-label">Median time to resolve</span><b className="figure-value">{minutes(tally.median_minutes_to_resolve)}</b><span className="note">target under 2 h</span></li>
            <li className="figure" style={nth(5)}>
              <span className="figure-label">Cost per rescue</span>
              <b className="figure-value">{tally.cost.per_rescue_inr === null ? 'none yet' : <Count value={tally.cost.per_rescue_inr} format={rupees} />}</b>
              {tally.cost.per_rescue_inr !== null && <Meter value={tally.cost.per_rescue_inr} max={tally.cost.target_inr} />}
              <span className="note">target under {rupees(tally.cost.target_inr)}</span>
            </li>
          </ul>
          <Mix stages={tally.stages} chosen={value('stage')} pick={(stage) => flip('stage', stage)} />
        </>
      )}

      <div className="toolbar">
        <button type="button" aria-pressed={value('sort') === 'risk'} onClick={() => flip('sort', 'risk')}>Most money at risk first</button>
        <button type="button" className="only-narrow" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters</button>
        {filtered && <button type="button" onClick={() => go('/console' + (value('sort') ? '?sort=risk' : ''), true)}>Clear the filters</button>}
        <span className="spacer" />
        <button type="button" onClick={() => void simulate()}>Simulate customers</button>
        <button type="button" className="primary" onClick={() => newNdr.current?.showModal()}>Create test NDR</button>
      </div>
      <div className={'filters' + (showFilters ? ' open' : '')}>
        <label>AWB<input type="search" value={value('q')} onChange={(e) => set('q', e.target.value.trim())} placeholder="Any part of it" /></label>
        {pick('state', 'Status', Object.entries(STATE))}
        {pick('reason', 'Reason', Object.entries(REASON))}
        {pick('brand', 'Brand', (facets?.brands ?? []).map((b) => [b, b]))}
        {pick('language', 'Language', Object.entries(LANGUAGE))}
        {pick('city', 'City', (facets?.cities ?? []).map((c) => [c, c]))}
        {pick('source', 'Traffic', [['live', 'From the TMS'], ['demo', 'Test NDRs'], ['eval', 'Eval hooks']], 'All but eval')}
      </div>

      <p className="list-state" role="status">
        {error ? <span className="error">The list could not be loaded: {error}.</span>
          : !list ? 'Loading shipments'
          : `${list.conversations.length < list.total ? `First ${list.conversations.length} of ${list.total.toLocaleString('en-IN')}` : list.total} ${list.total === 1 ? 'shipment' : 'shipments'}. `}
        {notice || (list && !connected && 'Live updates stopped. Reconnecting.')}
      </p>

      {!list && !error && <ul className="rows" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <li key={i} className="skeleton" />)}</ul>}
      {list && list.total === 0 && (
        <div className="nothing">
          <p>{filtered ? 'No shipment matches these filters.' : 'No failed delivery has come in yet.'}</p>
          {filtered ? <button type="button" onClick={() => go('/console', true)}>Clear the filters</button> : <p className="note">The desk checks the TMS every minute. You can also create a test NDR.</p>}
        </div>
      )}
      {list && list.total > 0 && (
        <>
          <div className="row row-head" aria-hidden="true"><span>Status</span><span>Shipment</span><span>What the courier wrote</span><span>Customer</span><span>To collect</span><span>Last message</span></div>
          <ul className="rows">{list.conversations.map((c, i) => <ShipmentRow key={c.id} c={c} i={i} />)}</ul>
        </>
      )}
      <NewNdr box={newNdr} />
    </main>
  );
}

/** How close a figure is to its limit. Green while under it, amber once over. The figures stand next to it as text. */
const Meter = ({ value, max }: { value: number; max: number }) => (
  <span className={'meter' + (value > max ? ' over' : '')} aria-hidden="true"><i style={{ width: `${Math.min(100, (value / max) * 100)}%` }} /></span>
);

/** Every chat in one bar, by where it stands. A part, or its name below, filters the list to that stage. */
function Mix({ stages, chosen, pick }: { stages: Record<string, number>; chosen: string; pick: (stage: string) => void }) {
  const total = Object.values(stages).reduce((a, b) => a + b, 0);
  if (!total) return null;
  const tip = (name: string, n: number) => `${name}: ${n.toLocaleString('en-IN')}, ${Math.round((n / total) * 100)}%`;
  return (
    <section className="mix" aria-labelledby="mix">
      <h2 id="mix">Where the chats stand</h2>
      {/* The bar is for the eye and the mouse. The same choices, with their numbers, are the buttons below it. */}
      <div className={'mix-bar' + (chosen ? ' picked' : '')}>
        {STAGE.filter(([key]) => stages[key] > 0).map(([key, name]) => (
          <button key={key} type="button" tabIndex={-1} data-stage={key} data-tip={tip(name, stages[key])} aria-hidden="true" aria-pressed={chosen === key} style={{ flexGrow: stages[key] }} onClick={() => pick(key)} />
        ))}
      </div>
      <ul className="mix-legend">
        {STAGE.map(([key, name]) => (
          <li key={key}><button type="button" data-stage={key} aria-pressed={chosen === key} onClick={() => pick(key)}><i aria-hidden="true" />{name} <b>{(stages[key] ?? 0).toLocaleString('en-IN')}</b></button></li>
        ))}
      </ul>
    </section>
  );
}

function ShipmentRow({ c, i }: { c: Row; i: number }) {
  const s = statusOf(c);
  // A new message or a new status since the last fetch lights the row up once.
  const changed = useChanged(`${c.state}|${c.outcome}|${c.flag}|${c.human}|${c.last_customer_at}|${c.last_agent_at}`);
  return (
    <li style={nth(i)}>
      <a className={'row' + (changed ? ' changed' : '')} href={'/console/chat/' + c.id} onClick={follow}>
        <span><b className={'tag ' + s.tone}>{s.text}</b></span>
        <span><b>{c.awb}</b><br />{c.brand}</span>
        <span>{REASON[c.reason_code] ?? c.reason_code}{c.attempt_no > 1 && `, attempt ${c.attempt_no}`}<br /><small>{c.courier_remark}</small></span>
        <span>{c.customer_name}, {c.city}<br /><small>{LANGUAGE[c.language]}</small></span>
        <span className="money">{rupees(c.cod_amount)}</span>
        <span><small>{c.last_customer_at && c.last_customer_at >= (c.last_agent_at ?? '') ? 'Customer, ' : c.reminder_count ? 'Reminder, ' : ''}{ago([c.last_customer_at, c.last_agent_at, c.opened_at].filter(Boolean).sort().at(-1)!)}</small></span>
      </a>
    </li>
  );
}

/** Asks the sandbox for one more failed delivery, then offers both sides of the new chat. */
function NewNdr({ box }: { box: React.RefObject<HTMLDialogElement> }) {
  const [made, setMade] = useState<{ awb: string; conversation_id: string; chat_token: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      setMade(await api.testNdr(form));
    } catch (err) {
      setError(`Nothing was created: ${(err as Error).message}.`);
    }
    setBusy(false);
  }
  return (
    <dialog ref={box} className="sheet" aria-labelledby="new-ndr" onClose={() => { setMade(null); setError(''); }}>
      <h2 id="new-ndr">{made ? 'The customer has been messaged' : 'Create a test NDR'}</h2>
      {made ? (
        <>
          <p>Shipment <b>{made.awb}</b>. Open both sides next to each other to watch it work.</p>
          <div className="actions">
            <a className="button" href={'/c/' + made.chat_token} target="_blank" rel="noreferrer">Chat as the customer</a>
            <a className="button" href={'/console/chat/' + made.conversation_id} onClick={follow}>Open it here</a>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>Why was it not delivered?
            <select name="reason_code">{Object.entries(REASON).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label>Customer's language
            <select name="language"><option value="">Not known</option><option value="en">English</option><option value="hi">Hindi</option><option value="ta">Tamil</option></select>
          </label>
          <label>Customer's name<input name="customer_name" maxLength={40} placeholder="Leave empty for the sandbox's own" /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Creating' : 'Create'}</button>
        </form>
      )}
      <button type="button" onClick={() => box.current?.close()}>Close</button>
    </dialog>
  );
}
