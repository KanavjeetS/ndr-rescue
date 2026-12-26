// The live list. The filters live in the address bar, so Back, reload and a shared link all keep them.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api.ts';
import { Icon, Product, Tag } from '../icons.tsx';
import { ago, LANGUAGE, minutes, needOf, notLoaded, REASON, rupees, STAGE, STATE, statusOf } from '../labels.ts';
import { useLive, useSettled, useTick } from '../live.ts';
import { Count, Ring, Skeleton, useChanged } from '../motion.tsx';
import { arrive, follow, go, lastList, useUrl } from '../nav.ts';
import { DemoMenu, DemoStart, useDemo } from './Demo.tsx';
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
  item_name: string;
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
const PANEL = ['stage', 'state', 'owner', 'reason', 'brand', 'language', 'city'];
/** Sets a list's place in line, for the CSS that brings rows and cards in one after the other. */
export const nth = (i: number) => ({ '--i': i }) as CSSProperties;

export function Shipments() {
  const { search, searchParams } = useUrl();
  const [kept] = useState(() => (lastList.kept?.of === search + '|' + lastList.find ? lastList.kept : undefined));
  const [list, setList] = useState<{ total: number; conversations: Row[] } | null>(kept?.list ?? null);
  const [tally, setTally] = useState<any>(kept?.tally ?? null);
  const [facets, setFacets] = useState<{ brands: string[]; cities: string[]; reasons: string[] } | null>(null);
  /** Which question the list on screen answers. Until the new answer is here, the old one is shown faded. */
  const [answers, setAnswers] = useState(search);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [notice, setNotice] = useState('');
  const demo = useDemo(setNotice);
  const [pages, setPages] = useState(kept?.pages ?? 1);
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
          lastList.kept = { of: search + '|' + find, list: l, tally: m, pages };
        }
      })
      .catch((e) => {
        if (mine === asked.current) setError(notLoaded(e));
      });
  }, [search, pages, find]);
  const connected = useLive(load);
  const shown = useRef(search + '|' + find);
  useEffect(() => {
    lastList.url = '/console' + search;
    lastList.find = find;
    if (shown.current !== search + '|' + find) setPages(1);
    shown.current = search + '|' + find;
  }, [search, find]);
  useLayoutEffect(() => {
    const y = lastList.y;
    lastList.y = 0;
    if (!kept || !y) return;
    // The browser's own Back puts the page somewhere too, a moment later.
    window.scrollTo(0, y);
    const again = window.setTimeout(() => window.scrollTo(0, y), 50);
    return () => window.clearTimeout(again);
  }, []);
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
  /** How many of the filters in the panel are on, so that a closed panel hides nothing. */
  const on = PANEL.filter((k) => value(k)).length;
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
      <div className="head">
        <h1 tabIndex={-1} ref={arrive}>
          Shipments
        </h1>
        <Scope sources={tally?.sources} need={tally?.need_in} />
        <DemoMenu demo={demo} />
      </div>
      {!tally && !error && <Skeleton of="glance-waits" n={1} />}
      {tally && <NobodyThere m={tally} />}
      {some && (
        <div className="card glance">
          <ul className="figures" aria-label="The desk at a glance">
            <li className="figure" style={nth(0)} title="failed deliveries messaged">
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
            <li className="figure" style={nth(2)} title="an outcome is saved, returns too">
              <span className="figure-label">Resolved</span>
              <b className="figure-value">
                <Count value={tally.resolved} />
              </b>
              <span className="note">an outcome is saved, returns too</span>
            </li>
            <li className="figure good" style={nth(3)} title="delivery is back on track: a new visit, a right address or online payment">
              <span className="figure-label">Rescued</span>
              <b className="figure-value">
                <Count value={tally.rescued} />{' '}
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
                <span className="figure-label">Need you</span>
                <b className="figure-value">
                  <Count value={tally.needs_person} />
                </b>
                <span className={'note' + (tally.needs_person_settled > 0 ? ' stays' : '')}>
                  {tally.needs_person_settled > 0
                    ? `${tally.needs_person_settled} of them had an outcome already`
                    : value('needs_ops')
                      ? 'showing only these'
                      : 'press to see only these'}
                </span>
              </button>
            </li>
            <li className="figure" style={nth(5)} title="failed attempt to outcome, target under 2 h">
              <span className="figure-label">Median time</span>
              <b className="figure-value">{minutes(tally.median_minutes_to_resolve).replace('under ', '<')}</b>
              <span className="note">failed attempt to outcome, target under 2 h</span>
            </li>
            <li className="figure" style={nth(6)}>
              <span className="figure-label">Rescue cost</span>
              <b className="figure-value">
                {tally.cost.per_rescue_inr === null ? 'none yet' : <Count value={tally.cost.per_rescue_inr} format={rupees} />}
              </b>
              {tally.cost.per_rescue_inr !== null && <Meter value={tally.cost.per_rescue_inr} max={tally.cost.target_inr} />}
              <span className="note">target under {rupees(tally.cost.target_inr)}</span>
            </li>
          </ul>
          <Mix stages={tally.stages} chosen={value('stage')} pick={(stage) => flip('stage', stage)} />
        </div>
      )}

      {(some || filtered) && (
        <div className="tools">
          <div className="toolbar">
            <label className="find">
              <span className="visually-hidden">Search by AWB or phone</span>
              <Icon name="search" />
              <input type="search" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="AWB or phone" />
            </label>
            <button type="button" title="Change the order of the list" onClick={() => flip('sort', 'risk')}>
              <Icon name="risk" />
              {value('sort') === 'risk' ? 'Sort: most at risk' : 'Sort: longest wait'}
            </button>
            <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
              <Icon name="filter" />
              Filters{on > 0 && ` (${on})`}
            </button>
            {filtered && (
              <button type="button" onClick={clear}>
                <Icon name="cross" />
                Clear
              </button>
            )}
          </div>
          {showFilters && (
            <div className="card filters">
              {pick('stage', 'Stage', STAGE)}
              {pick('state', 'Status', Object.entries(STATE))}
              {pick(
                'owner',
                'Owner',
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
          <DemoStart demo={demo} />
        </NothingYet>
      )}
      {!list && !error && <Skeleton of="rows" n={6} />}
      {list && list.total === 0 && filtered && !error && (
        <div className="nothing">
          <p>{value('needs_ops') ? 'Nobody waits for you here.' : 'No shipment matches these filters.'}</p>
          {(value('source') !== 'all' || value('period')) && (
            <button type="button" className="primary" onClick={everywhere}>
              Search everywhere
            </button>
          )}
          <button type="button" onClick={clear}>
            Clear
          </button>
        </div>
      )}
      {list && list.total > 0 && (
        <>
          <div className="row row-head" aria-hidden="true">
            <span />
            <span>Shipment</span>
            <span>Customer</span>
            <span>Reason</span>
            <span>Status</span>
            <span>Last message</span>
            <span>Order value</span>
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
      <h2 id="mix" className="visually-hidden">
        Stages
      </h2>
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
      <a
        className={'card row' + (changed ? ' changed' : '')}
        href={'/console/chat/' + c.id}
        onClick={(e) => {
          lastList.y = window.scrollY;
          follow(e);
        }}
      >
        <Product name={c.item_name} />
        <span>
          <b>{c.awb}</b>
          <br />
          {c.brand}
          {Boolean(c.stand_in) && <small>, stand-in TMS</small>}
        </span>
        <span>
          {c.customer_name}
          <br />
          <small>
            {c.city}, {LANGUAGE[c.language]}
          </small>
        </span>
        <span>
          {REASON[c.reason_code] ?? c.reason_code}
          {c.attempt_no > 1 && `, attempt ${c.attempt_no}`}
          <br />
          <small>{c.courier_remark}</small>
        </span>
        <span>
          <Tag {...s} />
          {need && (
            <small className="why">
              {need.why}.{c.owner && s.text !== 'With ' + c.owner && ` ${c.owner} has it.`} <b className={c.turn === 0 ? 'waits' : ''}>{need.wait}</b>
            </small>
          )}
        </span>
        <span>
          {c.said && (
            <span className="said">
              {c.said.pressed ? (
                pressed(c.said.pressed)
              ) : (
                <>
                  <span className="visually-hidden">Customer wrote: </span>“{c.said.text}”
                </>
              )}
            </span>
          )}
          <small>
            {c.last_customer_at && c.last_customer_at >= (c.last_agent_at ?? '') ? 'Customer, ' : c.reminder_count ? 'Reminder, ' : ''}
            {ago([c.last_customer_at, c.last_agent_at, c.opened_at].filter(Boolean).sort().at(-1)!)}
          </small>
        </span>
        <span className="money">
          {rupees(c.cod_amount)}
          {c.payment_mode !== 'COD' && (
            <>
              <br />
              <small>online</small>
            </>
          )}
        </span>
      </a>
    </li>
  );
}
