// What Ritu takes to finance: how many deliveries were saved, what each one cost, and whether the plumbing held.
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api } from '../api.ts';
import { ACTION, LANGUAGE, minutes, moment, notLoaded, REASON, rupees, STAGE } from '../labels.ts';
import { useLive } from '../live.ts';
import { Count, Ring, Skeleton } from '../motion.tsx';
import { arrive, useUrl } from '../nav.ts';
import { NobodyThere, NothingYet, Scope } from './Scope.tsx';
import { nth } from './Shipments.tsx';

type Group = { key: string; contacted: number; resolved: number; rescued: number };
const BY: [key: 'by_reason' | 'by_language' | 'by_brand', tab: string, name: (k: string) => string][] = [
  ['by_reason', 'Reason', (k) => REASON[k] ?? k],
  ['by_language', 'Language', (k) => LANGUAGE[k] ?? k],
  ['by_brand', 'Brand', (k) => k],
];

/** Whose waiting time we measure (server/src/http/latency.ts). */
const ANSWERS: [key: string, name: string][] = [
  ['customer', 'a customer'],
  ['desk', 'the desk'],
  ['test_hooks', 'the test hooks, with the write to the TMS'],
];
const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

export function Numbers() {
  const { search } = useUrl();
  const [by, setBy] = useState(0);
  const [m, setM] = useState<any>(null);
  const [answers, setAnswers] = useState(search); // as in the list: old figures are shown faded
  const [error, setError] = useState('');
  const asked = useRef(0); // only the last fetch counts, as in the list
  const load = useCallback(() => {
    const mine = ++asked.current;
    api
      .metrics(Object.fromEntries(new URLSearchParams(search)))
      .then((x) => {
        if (mine === asked.current) {
          setM(x);
          setAnswers(search);
          setError('');
        }
      })
      .catch((e) => {
        if (mine === asked.current) setError(notLoaded(e));
      });
  }, [search]);
  useLive(load);
  useEffect(() => {
    document.title = `${m?.needs_person ? `(${m.needs_person}) ` : ''}Numbers, NDR desk`;
  }, [m?.needs_person]);

  if (!m && !error)
    return (
      <main className="numbers" aria-busy="true">
        <div className="head">
          <h1>Numbers</h1>
        </div>
        <p className="visually-hidden" role="status">
          Loading the numbers
        </p>
        <Skeleton of="figures-wait" n={4} />
        <Skeleton of="panels" n={4} />
      </main>
    );
  if (!m)
    return (
      <main className="case-empty">
        <p role="status">The numbers could not be loaded. {error}</p>
      </main>
    );
  const head = (
    <>
      <div className="head">
        <h1 tabIndex={-1} ref={arrive}>
          Numbers
        </h1>
        <Scope sources={m.sources} need={m.need_in} />
      </div>
      {error && (
        <p className="error" role="alert">
          These numbers may be old. {error}
        </p>
      )}
    </>
  );
  if (!m.contacted)
    return (
      <main className="numbers">
        {head}
        <NothingYet sources={m.sources} />
      </main>
    );
  const r = m.reliability;
  const funnel: [string, number][] = [
    ['Contacted', m.contacted],
    ['Replied', m.replied],
    ['Resolved', m.resolved],
    ['Rescued', m.rescued],
  ];
  // How every chat ended, or where it still stands. The four outcomes first, then the three stages without one.
  const ends: [string, number][] = [
    ...['reattempt', 'address', 'prepaid', 'rto'].map((a): [string, number] => [ACTION[a], m.by_outcome[a] ?? 0]),
    ...STAGE.filter(([key]) => ['open', 'desk', 'stopped'].includes(key)).map(([key, name]): [string, number] => [name, m.stages[key]]),
  ];
  const all = ends.reduce((sum, [, n]) => sum + n, 0);
  const [groupKey, , groupName] = BY[by];
  return (
    <main className={'numbers' + (answers !== search && !error ? ' old' : '')} aria-busy={answers !== search && !error}>
      {head}
      <NobodyThere m={m} />

      <ul className="figures" aria-label="The result so far">
        <li className="figure good" style={nth(0)}>
          <span className="figure-label">Rescued</span>
          <b className="figure-value">
            <Count value={m.rescued} />
          </b>
          <span className="note">
            {m.rescued_pct}% of {m.contacted.toLocaleString('en-IN')} contacted: {(m.rescued - m.rescued_by_desk).toLocaleString('en-IN')} by the
            agent, {m.rescued_by_desk.toLocaleString('en-IN')} by the desk
          </span>
          <Ring pct={m.rescued_pct} />
        </li>
        <li className="figure" style={nth(1)}>
          <span className="figure-label">Value saved</span>
          <b className="figure-value">
            <Count value={m.value.cod_value_rescued_inr} format={rupees} />
          </b>
          <span className="note">{rupees(m.value.cash_to_collect_inr)} of it is cash still to collect</span>
        </li>
        <li className="figure" style={nth(2)}>
          <span className="figure-label">Freight avoided</span>
          <b className="figure-value">
            <Count value={m.value.rto_cost_avoided_inr} format={rupees} />
          </b>
          <span className="note">if every rescue is delivered</span>
        </li>
        <li className="figure" style={nth(3)}>
          <span className="figure-label">Rescue cost</span>
          <b className="figure-value">{m.cost.per_rescue_inr === null ? 'none yet' : <Count value={m.cost.per_rescue_inr} format={rupees} />}</b>
          <span className="note">target under {rupees(m.cost.target_inr)}, without the desk's time</span>
        </li>
      </ul>
      <p className="note">
        Known only after delivery, so not measured here: how many parcels are returned (target under 24%) and how many re-attempts succeed (target
        over 70%).
      </p>

      <div className="panels">
        <div className="stack">
          <section className="card" aria-labelledby="funnel" style={nth(1)}>
            <h2 id="funnel">Funnel</h2>
            <ul className="funnel">
              {funnel.map(([label, n], i) => (
                <li key={label}>
                  <span>{label}</span>
                  <Bar n={n} of={m.contacted} i={i} />
                  <span>
                    <b>{n.toLocaleString('en-IN')}</b>
                    <small>{share(n, m.contacted)}</small>
                  </span>
                </li>
              ))}
            </ul>
            <p className="note">
              Rescued means a re-attempt, a corrected address or online payment. A confirmed return is resolved, not rescued. "By the desk" is what a
              person recorded, after a phone call for example.
            </p>
          </section>
          <section className="card" aria-labelledby="money" style={nth(4)}>
            <h2 id="money">Cost and speed</h2>
            <dl className="facts">
              <dt>Spent</dt>
              <dd>
                {rupees(m.cost.total_inr)} in all: {rupees(m.cost.channel_inr)} for {m.cost.paid_messages} first messages and reminders,{' '}
                {rupees(m.cost.llm_inr)} for {m.cost.llm_calls} language model calls
              </dd>
              <dt>Median time</dt>
              <dd>{minutes(m.median_minutes_to_resolve)} from the failed attempt to the outcome in the TMS, target under 2 h</dd>
              <dt>Fast start</dt>
              <dd>{m.first_contact_within_30m_pct}% of failed attempts got a message within 30 min. An NDR that reaches us late counts as a miss.</dd>
              <dt>Double runs</dt>
              <dd>
                {m.double_bookings} courier {m.double_bookings === 1 ? 'run' : 'runs'} beyond one per failed delivery, target none. A second run that
                the desk booked on purpose counts too.
              </dd>
            </dl>
          </section>
        </div>

        {m.sides && (
          <section className="card wide" aria-labelledby="sides" style={nth(2)}>
            <h2 id="sides">Agent vs desk</h2>
            <table className="breakdown">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Who took it on</span>
                  </th>
                  <th scope="col">Failed</th>
                  <th scope="col">Resolved</th>
                  <th scope="col">Rescued</th>
                  <th scope="col">Median time</th>
                  <th scope="col" className="bar-cell">
                    Rescue rate
                  </th>
                </tr>
              </thead>
              <tbody>
                {(['agent', 'desk'] as const).map((who, i) => (
                  <tr key={who}>
                    <th scope="row">{who === 'agent' ? 'Agent first' : 'Desk alone'}</th>
                    <td>{m.sides[who].failed}</td>
                    <td>{m.sides[who].resolved}</td>
                    <td>{m.sides[who].rescued}</td>
                    <td>{minutes(m.sides[who].median_minutes)}</td>
                    <td className="bar-cell">
                      <Bar n={m.sides[who].rescued} of={m.sides[who].failed} i={i} /> {share(m.sides[who].rescued, m.sides[who].failed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">
              The last two digits of the AWB decide who gets a parcel, so brand, city and reason are alike on both sides. All other numbers here are
              about the agent's side.
            </p>
          </section>
        )}

        <section className="card" aria-labelledby="ends" style={nth(2)}>
          <h2 id="ends">Outcomes</h2>
          <ul className="ends">
            {ends.map(([label, n], i) => (
              <li key={label}>
                <span>{label}</span>
                <Bar n={n} of={all} i={i} />
                <span>
                  <b>{n.toLocaleString('en-IN')}</b>
                  <small>{share(n, all)}</small>
                </span>
              </li>
            ))}
          </ul>
          <p className="note">
            The agent answered {m.talk.questions_answered.toLocaleString('en-IN')} everyday{' '}
            {m.talk.questions_answered === 1 ? 'question' : 'questions'} itself ("who is this?", "how much do I pay?").
            {m.talk.attempts_disputed > 0 &&
              ` In ${m.talk.attempts_disputed.toLocaleString('en-IN')} ${m.talk.attempts_disputed === 1 ? 'chat' : 'chats'} the customer says nobody came: worth a word with the courier.`}
          </p>
        </section>

        <section className="card wide" aria-labelledby="split" style={nth(3)}>
          <div className="section-head">
            <h2 id="split">By {BY[by][1].toLowerCase()}</h2>
            <div className="tabs" role="group" aria-label="Split by">
              {BY.map(([key, tab], i) => (
                <button key={key} type="button" aria-pressed={by === i} onClick={() => setBy(i)}>
                  {tab}
                </button>
              ))}
            </div>
          </div>
          <Breakdown key={groupKey} rows={m[groupKey]} name={groupName} />
        </section>

        <WhatIf costPerContact={m.contacted ? m.cost.total_inr / m.contacted : 0} />

        <section className="card wide" aria-labelledby="plumbing" style={nth(6)}>
          <h2 id="plumbing">System health</h2>
          <div className="groups">
            <Facts
              name="TMS calls"
              facts={[
                [
                  'This minute',
                  <>
                    {r.rate_budget_used_last_minute} of {r.rate_budget_per_minute}
                    <span className={'meter' + (r.rate_budget_used_last_minute >= r.rate_budget_per_minute ? ' over' : '')} aria-hidden="true">
                      <i style={{ width: `${Math.min(100, (r.rate_budget_used_last_minute / r.rate_budget_per_minute) * 100)}%` }} />
                    </span>
                  </>,
                ],
                ['Since start', `${r.tms_calls}, of which ${r.tms_retries} were retries`],
                ['Failures', `${r.tms_5xx} server errors, ${r.tms_timeouts} timeouts, ${r.tms_429} "too many requests"`],
                ['Recovered', `${r.recovered_after_retry} by retrying, gave up on ${r.gave_up}`],
                ['Last read', r.ndr_feed_read ? moment(r.ndr_feed_read) : 'not yet'],
              ]}
            />
            <Facts
              name="TMS writes"
              facts={[
                [
                  'Status',
                  Object.entries(r.writes_by_status)
                    .map(([k, n]) => `${n} ${k}`)
                    .join(', ') || 'none yet',
                ],
                ['Doubles prevented', r.duplicate_writes_prevented],
                ['Settled later', `${r.verified_by_read_back} unclear writes, by reading back`],
                ['Compared', `${r.writes_checked} with the TMS, of which ${r.writes_that_differ} differ`],
              ]}
            />
            <Facts
              name="Our server"
              facts={[
                [
                  'Answer time',
                  ANSWERS.filter(([key]) => r.answer_times[key])
                    .map(([key, name]) => `${name} ${seconds(r.answer_times[key].p95)}`)
                    .join(', ') || 'none yet',
                ],
                ['Last backup', r.last_backup ? moment(r.last_backup) : 'not yet'],
                ['Model fallback', `${r.llm_fallbacks_to_rules} of ${r.llm_calls} calls went to the rules`],
                [
                  'Desk alerts',
                  r.desk_alerts
                    ? `${r.desk_alerts.sent} sent, ${r.desk_alerts.failed} not delivered, ${r.desk_alerts.held_back} held back`
                    : 'off: no webhook is set',
                ],
              ]}
            />
          </div>
          <p className="note">All traffic, test chats included. Of 100 answers, 95 came within the answer time.</p>
        </section>
      </div>
    </main>
  );
}

/** A few facts under one name. */
const Facts = ({ name, facts }: { name: string; facts: [label: string, value: ReactNode][] }) => (
  <div>
    <h3>{name}</h3>
    <dl className="facts">
      {facts.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </dl>
  </div>
);

const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '');
/** One bar of one colour: length is the only thing it says. The number stands next to it. */
const Bar = ({ n, of, i = 0 }: { n: number; of: number; i?: number }) => (
  <span className="bar" data-tip={`${n.toLocaleString('en-IN')} of ${of.toLocaleString('en-IN')}`} style={nth(i)}>
    {/* The colours belong to the whole track: a bar shows as much of them as it is long. */}
    <i style={{ width: of ? `${(n / of) * 100}%` : 0, '--full': n ? `${(of / n) * 100}%` : undefined } as CSSProperties} />
  </span>
);

function Breakdown({ rows, name }: { rows: Group[]; name: (k: string) => string }) {
  if (rows.length === 0) return <p className="note">No chats to count yet.</p>;
  return (
    <table className="breakdown">
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">Name</span>
          </th>
          <th scope="col">Contacted</th>
          <th scope="col">Resolved</th>
          <th scope="col">Rescued</th>
          <th scope="col" className="bar-cell">
            Rescue rate
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.key}>
            <th scope="row">{name(r.key)}</th>
            <td>{r.contacted}</td>
            <td>{r.resolved}</td>
            <td>{r.rescued}</td>
            <td className="bar-cell">
              <Bar n={r.rescued} of={r.contacted} i={i} /> {share(r.rescued, r.contacted)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Finance's question: what is a lower return rate worth? All inputs are the reader's; only the cost per chat is measured. */
function WhatIf({ costPerContact }: { costPerContact: number }) {
  const [v, setV] = useState({ shipments: 100000, fail: 18, before: 31, after: 24, freight: 175 });
  const slider = (key: keyof typeof v, label: string, min: number, max: number, step: number, show: (n: number) => string) => (
    <label>
      {label}
      <output>{show(v[key])}</output>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={show(v[key])}
        min={min}
        max={max}
        step={step}
        value={v[key]}
        onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })}
      />
    </label>
  );
  const pct = (n: number) => n + '%';
  const ndrs = v.shipments * (v.fail / 100);
  const saved = ndrs * ((v.before - v.after) / 100) * v.freight;
  const spent = ndrs * costPerContact;
  return (
    <section className="card wide" aria-labelledby="whatif" style={nth(5)}>
      <h2 id="whatif">Monthly savings</h2>
      <p className="note">Move the sliders. The answer follows.</p>
      <div className="whatif">
        {slider('shipments', 'COD shipments', 10000, 1000000, 10000, (n) => n.toLocaleString('en-IN'))}
        {slider('fail', 'Fail rate', 0, 40, 1, pct)}
        {slider('before', 'Returns now', 0, 60, 1, pct)}
        {slider('after', 'With agent', 0, 60, 1, pct)}
        {slider('freight', 'Return freight', 50, 400, 5, rupees)}
      </div>
      <p className={'whatif-answer' + (saved < spent ? ' loss' : '')} role="status">
        {/* The running number is for the eye. A screen reader gets the final figure once, not every frame. */}
        <b aria-hidden="true">
          <Count value={Math.round(saved - spent)} format={(n) => rupees(Math.round(n))} />
        </b>
        <span className="visually-hidden">{rupees(Math.round(saved - spent))}</span> a month: {rupees(Math.round(saved))} less return freight, minus{' '}
        {rupees(Math.round(spent))} to message {Math.round(ndrs).toLocaleString('en-IN')} customers.
      </p>
      <p className="note">
        The shipment count is an example. "Fail rate" is the share of first attempts that fail, and both return rates are shares of those. 18%, 31%
        and the 24% target are from the client's brief. ₹175 is the middle of their ₹150 to ₹200. The cost per customer is measured here.
      </p>
    </section>
  );
}
