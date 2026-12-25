// The slip that settles an argument: what was asked, what we read back, the customer's yes to it, and what the TMS holds.
// Which message answers which, and which writes a yes covered, is worked out on the server (server/src/desk.ts, proofsOf).
import { ACTION, clock, day, refusal } from '../labels.ts';

export type ProofRecord = { by: string | null; asked?: number; read_back?: number; answer?: number; yes: boolean; keys: string[] };

const writesOf = (data: any, p: ProofRecord): any[] => data.writes.filter((w: any) => p.keys.includes(w.idem_key));
/** What the desk tried and the TMS refused changed nothing. It is in the write list and on the timeline, but it is no outcome. */
export const outcomes = (data: any): ProofRecord[] =>
  (data.proofs as ProofRecord[]).filter((p) => !p.by || !p.keys.length || writesOf(data, p).some((w) => w.status !== 'rejected'));

const by = (w: any): string => (String(w.actor).startsWith('ops:') ? w.actor.slice(4) : w.actor === 'retry' ? 'the retry job' : 'the agent');
const what = (w: any): string => ACTION[w.action] + (w.payload.date ? `, ${day(w.payload.date)} ${w.payload.slot}` : '');
const fate = (w: any): string =>
  w.status === 'applied' ? `Accepted at ${clock(w.updated_at)}.`
    : w.status === 'rejected' ? `Refused${w.last_error ? `: ${refusal(w.last_error)}` : ''}.`
    : w.status === 'cancelled' ? 'The customer took it back before the TMS answered. It is not sent again.'
    : w.status === 'superseded' ? 'Replaced before the TMS answered. It is not sent again.'
    : 'Not confirmed yet. It is tried again with the same key.';

/** The latest outcome on top, the earlier ones folded away under it. `text` finds a message by its number. */
export function Proofs({ data, text }: { data: any; text: (id?: number) => string | undefined }) {
  const all = outcomes(data).reverse();
  const [last, ...earlier] = all.map((p, i) => <Slip key={all.length - i} p={p} writes={writesOf(data, p)} text={text} first={i === 0} />);
  if (!last) return null;
  return (
    <>
      {last}
      {earlier.length > 0 && <details className="earlier"><summary>{earlier.length === 1 ? 'The outcome before this one' : `The ${earlier.length} outcomes before this one`}</summary>{earlier}</details>}
    </>
  );
}

function Slip({ p, writes, text, first }: { p: ProofRecord; writes: any[]; text: (id?: number) => string | undefined; first: boolean }) {
  const saved = writes.length > 0 && writes.every((w) => w.status === 'applied');
  const off = writes.length > 0 && writes.every((w) => ['rejected', 'cancelled', 'superseded'].includes(w.status));
  const ends = writes.some((w) => w.action === 'rto' || w.action === 'opt_out');
  return (
    <section className={'proof' + (saved ? (ends ? ' pink' : ' green') : '')} aria-label={first ? 'Proof of the outcome' : 'Proof of an earlier outcome'}>
      <h2>{saved ? 'Proof of the outcome' : off ? 'Not saved in the TMS' : 'Outcome in progress'}</h2>
      <ol>
        {p.by && <li><b>Recorded by</b><span>{p.by}. Not confirmed by the customer in this chat.</span></li>}
        {text(p.asked) && <li><b>Customer asked</b><q>{text(p.asked)}</q></li>}
        {text(p.read_back) && <li><b>Agent read back</b><q>{text(p.read_back)}</q></li>}
        {!p.by && (
          <li>
            <b>{p.yes ? (p.read_back ? 'Customer said yes' : 'Customer wrote') : 'Customer answered'}</b>
            {text(p.answer) ? <q>{text(p.answer)}</q> : <span>No yes to it yet, so nothing is written.</span>}
          </li>
        )}
        {writes.map((w) => (
          <li key={w.id}><b>{w.status === 'applied' ? 'Written to the TMS' : 'Sent to the TMS'}</b><span>{what(w)}. {fate(w)}<br /><small>Key {w.idem_key}</small></span></li>
        ))}
      </ol>
    </section>
  );
}

/** Every write for this parcel, from every chat about it. Shown as soon as the slip on top does not say it all. */
export function Writes({ data, chatName }: { data: any; chatName: (id: string | null) => string }) {
  const writes: any[] = data.writes;
  const onSlip: string[] = outcomes(data).at(-1)?.keys ?? [];
  if (writes.every((w) => onSlip.includes(w.idem_key))) return null;
  return (
    <section className="panel" aria-labelledby="writes">
      <h2 id="writes">Sent to the TMS</h2>
      <ol className="writes">
        {writes.map((w) => (
          <li key={w.id} className={w.status === 'applied' ? 'green' : 'yellow'}>
            <b>{what(w)}</b><br />
            <small>By {by(w)}{chatName(w.conversation_id) && `, ${chatName(w.conversation_id)}`}. {fate(w)}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}
