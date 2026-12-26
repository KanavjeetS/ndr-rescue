// The live list. The filters live in the address bar, so Back, reload and a shared link all keep them.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api.ts';
import { ago, LANGUAGE, minutes, needOf, notLoaded, REASON, rupees, STAGE, STATE, statusOf } from '../labels.ts';
import { useLive, useSettled, useTick } from '../live.ts';
import { Count, Ring, Skeleton, useChanged } from '../motion.tsx';
import { arrive, follow, go, lastList, useUrl } from '../nav.ts';
import { DemoMenu } from './Demo.tsx';
import { NobodyThere, NothingYet, Scope, withScope } from './Scope.tsx';
import { pressed } from './timeline.ts';

type Row = {
  id: string;
  awb: string;
  brand: string;
  reason_code: string;
  courier_remark: string;
  city: string;
  cod_amount: number;
  payment_mode: string;
  stand_in: number;
  attempt_no: number;
  customer_name: string;
  state: string;
  outcome: string | null;
  language: string;
  human: number;
  owner: string | null;
  flag: string;
  reminder_count: number;
  opened_at: string;
  last_customer_at: string | null;
  last_agent_at: string | null;
  said: { text: string; pressed?: { key: string; means: string } } | null;
  needs: number;
  handoff: string | null;
  runs: number | null;
  asked: string | null;
  since: string | null;
  turn: number;
};
const PAGE = 100;
/** Sets a list's place in line, for the CSS that brings rows and cards in one after the other. */
export const nth = (i: number) => ({ '--i': i }) as CSSProperties;

export function Shipments() {
  const { search, searchParams } = useUrl();
  const [list, setList] = useState<{ total: number; conversations: Row[] } | null>(null);
  const [tally, setTally] = useState<any>(null);
  const [facets, setFacets] = useState<{ brands: string[]; cities: string[]; reasons: string[] } | null>(null);
  /** Which question the list on screen answers. Until the new answer is here, the old one is shown faded. */
  const [answers, setAnswers] = useState(search);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [notice, setNotice] = useState('');
  const [pages, setPages] = useState(1);
  const [typed, setTyped] = useState(lastList.find);
  const settled = useSettled(typed);
  const find = typed && settled; // an emptied field shows the whole list at once
  useTick();

  // Two fetches can overtake each other when somebody clicks through the switches. Only the last one asked for counts.
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = ++asked.current;
    const query = Object.fromEntries(new URLSearchParams(search));
    Promise.all([api.conversations({ ...query, limit: String(pages * PAGE) }, find.trim()), api.metrics(query)])
      .then(([l, m]) => {
        if (mine === asked.current) {
          setList(l);
          setTally(m);
          setAnswers(search);
          setError('');
        }
      })
      .catch((e) => {
        if (mine === asked.current) setError(notLoaded(e));
      });
  }, [search, pages, find]);
  const connected = useLive(load);
  useEffect(() => {
    lastList.url = '/console' + search;
    setPages(1);
  }, [search]);
  useEffect(() => {
    lastList.find = find;
    setPages(1);
  }, [find]);
  // The desk works in other tabs too. The number tells them that somebody waits.
  useEffect(() => {
    document.title = `${tally?.needs_person ? `(${tally.needs_person}) ` : ''}NDR desk`;
  }, [tally?.needs_person]);
  useEffect(() => {
    const timer = window.setTimeout(() => setNotice(''), 20_000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    api
      .facets()
      .then(setFacets)
      .catch(() => undefined);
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
    <label>
      {label}
      <select value={value(key)} onChange={(e) => set(key, e.target.value)}>
        <option value="">{any}</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  // The switches say whose chats and since when. Everything else narrows the list down.
  const filtered = Boolean(find.trim()) || [...searchParams.keys()].some((k) => !['sort', 'source', 'period'].includes(k));
  const clear = () => {
    setTyped('');
    go(withScope('/console', searchParams), true);
  };
  /** The same search, whoever the chats belong to and whenever they were opened. */
  function everywhere() {
    const next = new URLSearchParams(search);
    next.set('source', 'all');
    next.delete('period');
    go('/console?' + next, true);
  }
  const some = tally?.contacted > 0;
  return (
    <main className={'shipments' + (answers !== search && !error ? ' old' : '')} aria-busy={answers !== search && !error}>
      <h1 className="visually-hidden" tabIndex={-1} ref={arrive}>
        Shipments
      </h1>
      <div className="scope-bar">
        <Scope sources={tally?.sources} need={tally?.need_in} />
        <DemoMenu notice={setNotice} />
      </div>
      {!tally && !error && <Skeleton of="figures" n={7} />}
      {tally && <NobodyThere m={tally} />}
      {some && (
        <>
          <ul className="figures" aria-label="The desk at a glance">
            <li className="figure" style={nth(0)}>
              <span className="figure-label">Contacted</span>
              <b className="figure-value">
                <Count value={tally.contacted} />
              </b>
              <span className="note">failed deliveries messaged</span>
            </li>
            <li className="figure" style={nth(1)}>
              <span className="figure-label">Replied</span>
              <b className="figure-value">
                <Count value={tally.replied} />
              </b>
              <span className="note">{tally.reply_rate_pct}% of those contacted</span>
              <Ring pct={tally.reply_rate_pct} />
            </li>
            <li className="figure" style={nth(2)}>
              <span className="figure-label">Resolved</span>
              <b className="figure-value">
                <Count value={tally.resolved} />
              </b>
              <span className="note">an outcome is saved, returns too</span>
            </li>
            <li className="figure good" style={nth(3)}>
              <span className="figure-label">Rescued</span>
              <b className="figure-value">
                <Count value={tally.rescued} />
                {/* On a narrow screen there is no room for the line below, and this is the figure that the desk is judged by. */}
                <small className="only-narrow">{tally.rescued_pct}%</small>
              </b>
              <span className="note">{tally.rescued_pct}% back on track</span>
              <Ring pct={tally.rescued_pct} />
            </li>
            <li className="figure-desk" style={nth(4)}>
              <button
                type="button"
                className={'figure' + (tally.needs_person ? ' wants-you' : '')}
                aria-pressed={value('needs_ops') === '1'}
                onClick={() => flip('needs_ops', '1')}
              >
                <span className="figure-label">Need a person</span>
                <b className="figure-value">
                  <Count value={tally.needs_person} />
                </b>
                <span className="note">
                  {tally.needs_person_settled > 0
                    ? `${tally.needs_person_settled} of them had an outcome already`
                    : value('needs_ops')
                      ? 'showing only these'
                      : 'press to show only these'}
                </span>
              </button>
            </li>
            <li className="figure" style={nth(5)}>
              <span className="figure-label">Time to resolve</span>
              <b className="figure-value">{minutes(tally.median_minutes_to_resolve)}</b>
              <span className="note">median from the failed attempt, target under 2 h</span>
            </li>
            <li className="figure" style={nth(6)}>
              <span className="figure-label">Cost per rescue</span>
              <b className="figure-value">
                {tally.cost.per_rescue_inr === null ? 'none yet' : <Count value={tally.cost.per_rescue_inr} format={rupees} />}
              </b>
              {tally.cost.per_rescue_inr !== null && <Meter value={tally.cost.per_rescue_inr} max={tally.cost.target_inr} />}
              <span className="note">target under {rupees(tally.cost.target_inr)}</span>
            </li>
          </ul>
          <Mix stages={tally.stages} chosen={value('stage')} pick={(stage) => flip('stage', stage)} />
        </>
      )}

      {(some || filtered) && (
        <div className="tools">
          <div className="toolbar">
            <button type="button" aria-pressed={value('sort') === 'risk'} onClick={() => flip('sort', 'risk')}>
              Most money at risk first
            </button>
            <button type="button" className="only-narrow" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
              Filters
            </button>
          </div>
          <div className={'filters' + (showFilters ? ' open' : '')}>
            <label>
              AWB or phone
              <input type="search" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Last 4 digits" />
            </label>
            {pick('state', 'Status', Object.entries(STATE))}
            {pick(
              'owner',
              'Who has it',
              [
                ['mine', 'Mine'],
                ['nobody', "Nobody's"],
              ],
              'Everybody',
            )}
            {pick('reason', 'Reason', Object.entries(REASON))}
            {pick(
              'brand',
              'Brand',
              (facets?.brands ?? []).map((b) => [b, b]),
            )}
            {pick('language', 'Language', Object.entries(LANGUAGE))}
            {pick(
              'city',
              'City',
              (facets?.cities ?? []).map((c) => [c, c]),
            )}
          </div>
          {/* After the fields, so that it does not push them aside while somebody types into the first one. */}
          {filtered && (
            <button type="button" onClick={clear}>
              Clear the filters
            </button>
          )}
        </div>
      )}

      <p className="list-state" role="status">
        {error ? (
          <span className="error">The list could not be loaded. {error}</span>
        ) : !list || !tally ? (
          'Loading shipments'
        ) : !some && !filtered ? (
          ''
        ) : (
          `${list.conversations.length < list.total ? `First ${list.conversations.length} of ${list.total.toLocaleString('en-IN')}` : list.total} ${list.total === 1 ? 'shipment' : 'shipments'}. `
        )}
        {list &&
          list.total > 0 &&
          value('sort') === 'risk' &&
          'The highest order value is on top. A parcel that has failed twice or more counts one and a half times. Settled and closed chats come last. '}
        {notice || (list && !connected && 'Live updates stopped. Reconnecting.')}
      </p>

      {tally && !some && !filtered && (
        <NothingYet sources={tally.sources}>
          <p className="note">Under "Demo" you can create a test chat and play the customer yourself.</p>
        </NothingYet>
      )}
      {!list && !error && <Skeleton of="rows" n={6} />}
      {list && list.total === 0 && filtered && (
        <div className="nothing">
          <p>No shipment matches these filters.</p>
          {(value('source') !== 'all' || value('period')) && (
            <button type="button" className="primary" onClick={everywhere}>
              Look in all chats
            </button>
          )}
          <button type="button" onClick={clear}>
            Clear the filters
          </button>
        </div>
      )}
      {list && list.total > 0 && (
        <>
          <div className="row row-head" aria-hidden="true">
            <span>Status</span>
            <span>Shipment</span>
            <span>What the courier wrote</span>
            <span>Customer</span>
            <span>To collect</span>
            <span>Last message</span>
          </div>
          <ul className="rows" id="list" tabIndex={-1}>
            {list.conversations.map((c, i) => (
              <ShipmentRow key={c.id} c={c} i={i} />
            ))}
          </ul>
          {list.conversations.length < list.total && (
            <button type="button" className="more" onClick={() => setPages(pages + 1)}>
              Show more
            </button>
          )}
        </>
      )}
    </main>
  );
}

/** How close a figure is to its limit. Green while under it, amber once over. The figures stand next to it as text. */
const Meter = ({ value, max }: { value: number; max: number }) => (
  <span className={'meter' + (value > max ? ' over' : '')} aria-hidden="true">
    <i style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
  </span>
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
          <button
            key={key}
            type="button"
            tabIndex={-1}
            data-stage={key}
            data-tip={tip(name, stages[key])}
            aria-hidden="true"
            aria-pressed={chosen === key}
            style={{ flexGrow: stages[key] }}
            onClick={() => pick(key)}
          />
        ))}
      </div>
      <ul className="mix-legend">
        {STAGE.map(([key, name]) => (
          <li key={key}>
            <button type="button" data-stage={key} aria-pressed={chosen === key} onClick={() => pick(key)}>
              <i aria-hidden="true" />
              {name} <b>{(stages[key] ?? 0).toLocaleString('en-IN')}</b>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ShipmentRow({ c, i }: { c: Row; i: number }) {
  const s = statusOf(c);
  const need = needOf(c);
  // A new message or a new status since the last fetch lights the row up once.
  const changed = useChanged(`${c.state}|${c.outcome}|${c.flag}|${c.owner}|${c.last_customer_at}|${c.last_agent_at}`);
  return (
    <li style={nth(i)}>
      <a className={'row' + (changed ? ' changed' : '')} href={'/console/chat/' + c.id} onClick={follow}>
        <span>
          <b className={'tag ' + s.tone}>{s.text}</b>
          {need && (
            <small className="why">
              {need.why}.{c.owner && s.text !== 'With ' + c.owner && ` ${c.owner} has it.`} <b className={c.turn === 0 ? 'waits' : ''}>{need.wait}</b>
            </small>
          )}
        </span>
        <span>
          <b>{c.awb}</b>
          <br />
          {c.brand}
          {Boolean(c.stand_in) && <small>, on the stand-in TMS</small>}
        </span>
        <span>
          {REASON[c.reason_code] ?? c.reason_code}
          {c.attempt_no > 1 && `, attempt ${c.attempt_no}`}
          <br />
          <small>{c.courier_remark}</small>
        </span>
        <span>
          {c.customer_name}, {c.city}
          <br />
          <small>{LANGUAGE[c.language]}</small>
        </span>
        <span className="money">
          {rupees(c.cod_amount)}
          {c.payment_mode !== 'COD' && (
            <>
              <br />
              <small>online payment</small>
            </>
          )}
        </span>
        <span>
          <small>
            {c.last_customer_at && c.last_customer_at >= (c.last_agent_at ?? '') ? 'Customer, ' : c.reminder_count ? 'Reminder, ' : ''}
            {ago([c.last_customer_at, c.last_agent_at, c.opened_at].filter(Boolean).sort().at(-1)!)}
          </small>
        </span>
        {c.said && (
          <span className="said">
            <small>
              {c.said.pressed ? (
                pressed(c.said.pressed)
              ) : (
                <>
                  <span className="visually-hidden">Customer wrote: </span>“{c.said.text}”
                </>
              )}
            </small>
          </span>
        )}
      </a>
    </li>
  );
}
