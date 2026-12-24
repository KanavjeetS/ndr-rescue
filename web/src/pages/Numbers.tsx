// What Ritu takes to finance: how many deliveries were saved, what each one cost, and whether the plumbing held.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { LANGUAGE, minutes, REASON, rupees } from '../labels.ts';
import { useLive } from '../live.ts';

export function Numbers() {
  const [scope, setScope] = useState('live');
  const [m, setM] = useState<any>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.metrics(scope).then((x) => { setM(x); setError(''); }).catch((e: Error) => setError(e.message));
  }, [scope]);
  useLive(load);
  useEffect(() => { document.title = 'Numbers, NDR desk'; }, []);

  if (!m) return <main className="case-empty"><p role="status">{error ? `The numbers could not be loaded: ${error}.` : 'Loading the numbers'}</p></main>;
  const r = m.reliability;
  const funnel: [string, number][] = [['Contacted', m.contacted], ['Replied', m.replied], ['Resolved', m.resolved], ['Rescued', m.rescued]];
  return (
    <main className="numbers">
      <div className="numbers-head">
        <h1>Numbers</h1>
        <label>Count
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="live">TMS and test chats</option><option value="eval">Eval-hook chats</option><option value="all">Everything</option>
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">These numbers may be old: {error}.</p>}

      <section aria-labelledby="funnel">
        <h2 id="funnel">From failed delivery to rescue</h2>
        <ul className="funnel">
          {funnel.map(([label, n]) => <li key={label}><span>{label}</span><Bar n={n} of={m.contacted} /><span><b>{n.toLocaleString('en-IN')}</b><small>{share(n, m.contacted)}</small></span></li>)}
        </ul>
        <p className="note">Rescued means a re-attempt, a corrected address or online payment. A confirmed return is resolved, not rescued: {m.rto_confirmed} so far.
          {' '}{m.opted_out} opted out, {m.closed_politely} closed after abuse, {m.with_ops} need a person, {m.waiting} still talking.</p>
      </section>

      <section aria-labelledby="money">
        <h2 id="money">Cost and value</h2>
        <dl className="facts wide">
          <dt>Cost per rescue</dt><dd><b>{m.cost.per_rescue_inr === null ? 'No rescue yet' : rupees(m.cost.per_rescue_inr)}</b>, target under {rupees(m.cost.target_inr)}</dd>
          <dt>Spent so far</dt><dd>{rupees(m.cost.total_inr)}: {rupees(m.cost.channel_inr)} for {m.cost.paid_messages} first messages and reminders, {rupees(m.cost.llm_inr)} for {m.cost.llm_calls} language model calls</dd>
          <dt>Order value saved</dt><dd>{rupees(m.value.cod_value_rescued_inr)}</dd>
          <dt>Return freight avoided</dt><dd>{rupees(m.value.rto_cost_avoided_inr)}, if every rescue is delivered</dd>
          <dt>Median time to resolve</dt><dd>{minutes(m.median_minutes_to_resolve)}, target under 2 h</dd>
          <dt>First message within 30 min</dt><dd>{m.first_contact_within_30m_pct}% of failed attempts. An NDR that reaches us late counts as a miss.</dd>
        </dl>
      </section>

      <WhatIf costPerContact={m.contacted ? m.cost.total_inr / m.contacted : 0} />

      <Breakdown title="By reason" rows={m.by_reason} name={(k) => REASON[k] ?? k} />
      <Breakdown title="By language" rows={m.by_language} name={(k) => LANGUAGE[k] ?? k} />
      <Breakdown title="By brand" rows={m.by_brand} name={(k) => k} />

      <section aria-labelledby="plumbing">
        <h2 id="plumbing">Is the TMS link healthy?</h2>
        <dl className="facts wide">
          <dt>Calls since the server started</dt><dd>{r.tms_calls}, of which {r.tms_retries} were retries</dd>
          <dt>Failures seen</dt><dd>{r.tms_5xx} server errors, {r.tms_timeouts} timeouts, {r.tms_429} "too many requests"</dd>
          <dt>Recovered by retrying</dt><dd>{r.recovered_after_retry}, gave up on {r.gave_up}</dd>
          <dt>Double writes prevented</dt><dd>{r.duplicate_writes_prevented}</dd>
          <dt>Unclear writes settled by reading back</dt><dd>{r.verified_by_read_back}</dd>
          <dt>Writes</dt><dd>{Object.entries(r.writes_by_status).map(([k, n]) => `${n} ${k}`).join(', ') || 'none yet'}</dd>
          <dt>Writes compared with the TMS later</dt><dd>{r.writes_checked}, of which {r.writes_that_differ} differ</dd>
          <dt>Rate budget in the last minute</dt><dd>{r.rate_budget_used_last_minute} of {r.rate_budget_per_minute} calls</dd>
          <dt>Language model fell back to rules</dt><dd>{r.llm_fallbacks_to_rules} of {r.llm_calls} calls</dd>
        </dl>
      </section>
    </main>
  );
}

const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '');
const Bar = ({ n, of }: { n: number; of: number }) => <span className="bar" aria-hidden="true"><i style={{ width: of ? `${(n / of) * 100}%` : 0 }} /></span>;

function Breakdown({ title, rows, name }: { title: string; rows: { key: string; contacted: number; resolved: number; rescued: number }[]; name: (k: string) => string }) {
  return (
    <section>
      <table className="breakdown">
        <caption>{title}</caption>
        <thead><tr><th scope="col"><span className="visually-hidden">Name</span></th><th scope="col">Contacted</th><th scope="col">Resolved</th><th scope="col">Rescued</th><th scope="col" className="bar-cell">Rescued, share of contacted</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{name(r.key)}</th><td>{r.contacted}</td><td>{r.resolved}</td><td>{r.rescued}</td>
              <td className="bar-cell"><Bar n={r.rescued} of={r.contacted} /> {share(r.rescued, r.contacted)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="note">No chats to count yet.</p>}
    </section>
  );
}

/** Finance's question: what is a lower return rate worth? All inputs are the reader's; only the cost per chat is measured. */
function WhatIf({ costPerContact }: { costPerContact: number }) {
  const [v, setV] = useState({ shipments: 100000, fail: 18, before: 31, after: 24, freight: 175 });
  const field = (key: keyof typeof v, label: string, max: number) => (
    <label>{label}<input type="number" min={0} max={max} value={v[key]} onChange={(e) => setV({ ...v, [key]: Math.max(0, Math.min(max, Number(e.target.value))) })} /></label>
  );
  const ndrs = v.shipments * (v.fail / 100);
  const saved = ndrs * ((v.before - v.after) / 100) * v.freight;
  const spent = ndrs * costPerContact;
  return (
    <section aria-labelledby="whatif">
      <h2 id="whatif">What would it save in a month?</h2>
      <div className="whatif">
        {field('shipments', 'COD shipments a month', 100000000)}
        {field('fail', 'First attempt fails, %', 100)}
        {field('before', 'Of those returned today, %', 100)}
        {field('after', 'Returned with the agent, %', 100)}
        {field('freight', 'Freight per return, ₹', 100000)}
      </div>
      <p className="whatif-answer" role="status">
        <b>{rupees(Math.round(saved - spent))}</b> a month: {rupees(Math.round(saved))} less return freight, minus {rupees(Math.round(spent))} to message {Math.round(ndrs).toLocaleString('en-IN')} customers.
      </p>
      <p className="note">The shipment count is a placeholder. 18%, 31% and the 24% target are from the client's brief. We read 31% as a share of failed deliveries, since only 18% fail at all. ₹175 is the middle of their ₹150 to ₹200. The cost per customer is measured here.</p>
    </section>
  );
}
