// The live list. The filters live in the address bar, so Back, reload and a shared link all keep them.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { ago, LANGUAGE, minutes, REASON, rupees, STATE, statusOf } from '../labels.ts';
import { useLive } from '../live.ts';
import { follow, go, lastList, useUrl } from '../nav.ts';

type Row = {
  id: string; awb: string; brand: string; reason_code: string; courier_remark: string; city: string; cod_amount: number; attempt_no: number; customer_name: string;
  state: string; outcome: string | null; language: string; human: number; flagged: number; reminder_count: number; opened_at: string; last_customer_at: string | null; last_agent_at: string | null;
};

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
    setNotice(busy ? 'This minute\'s calls to the TMS are used up. Try again in a minute.' : started ? `${started} customers are typing their replies now.` : 'No chat is waiting for a first reply. Create a test NDR first.');
  }

  const filtered = [...searchParams.keys()].some((k) => k !== 'sort');
  return (
    <main className="shipments">
      <h1 className="visually-hidden">Shipments</h1>
      {tally && (
        <dl className="tally">
          <div><dt>Contacted</dt><dd>{tally.contacted}</dd></div>
          <div><dt>Replied</dt><dd>{tally.replied} <small>{tally.reply_rate_pct}%</small></dd></div>
          <div><dt>Rescued</dt><dd>{tally.rescued} <small>{tally.rescued_pct}%</small></dd></div>
          <div className={tally.needs_person ? 'wants-you' : ''}><dt>Need a person</dt><dd>{tally.needs_person}</dd></div>
          <div><dt>Median time to resolve</dt><dd>{minutes(tally.median_minutes_to_resolve)}</dd></div>
          <div><dt>Cost per rescue</dt><dd>{tally.cost.per_rescue_inr === null ? 'none yet' : rupees(tally.cost.per_rescue_inr)}</dd></div>
        </dl>
      )}

      <div className="toolbar">
        <button type="button" aria-pressed={value('needs_ops') === '1'} onClick={() => set('needs_ops', value('needs_ops') ? '' : '1')}>Needs a person</button>
        <button type="button" aria-pressed={value('sort') === 'risk'} onClick={() => set('sort', value('sort') ? '' : 'risk')}>Most money at risk first</button>
        <button type="button" className="only-narrow" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters</button>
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
          : `${list.conversations.length < list.total ? `First ${list.conversations.length} of ${list.total.toLocaleString('en-IN')}` : list.total} shipments. `}
        {notice || (list && !connected && 'Live updates stopped. Reconnecting.')}
      </p>

      {list && list.total === 0 && (
        <div className="nothing">
          <p>{filtered ? 'No shipment matches these filters.' : 'No failed delivery has come in yet.'}</p>
          {filtered ? <button type="button" onClick={() => go('/console', true)}>Clear the filters</button> : <p className="note">The desk checks the TMS every minute. You can also create a test NDR.</p>}
        </div>
      )}
      {list && list.total > 0 && (
        <>
          <div className="row row-head" aria-hidden="true"><span>Status</span><span>Shipment</span><span>What the courier wrote</span><span>Customer</span><span>To collect</span><span>Last message</span></div>
          <ul className="rows">
            {list.conversations.map((c) => {
              const s = statusOf(c);
              return (
                <li key={c.id}>
                  <a className="row" href={'/console/chat/' + c.id} onClick={follow}>
                    <span><b className={'tag ' + s.tone}>{s.text}</b></span>
                    <span><b>{c.awb}</b><br />{c.brand}</span>
                    <span>{REASON[c.reason_code] ?? c.reason_code}{c.attempt_no > 1 && `, attempt ${c.attempt_no}`}<br /><small>{c.courier_remark}</small></span>
                    <span>{c.customer_name}, {c.city}<br /><small>{LANGUAGE[c.language]}</small></span>
                    <span className="money">{rupees(c.cod_amount)}</span>
                    <span><small>{c.last_customer_at && c.last_customer_at >= (c.last_agent_at ?? '') ? 'Customer, ' : c.reminder_count ? 'Reminder, ' : ''}{ago([c.last_customer_at, c.last_agent_at, c.opened_at].filter(Boolean).sort().at(-1)!)}</small></span>
                  </a>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <NewNdr box={newNdr} />
    </main>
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
