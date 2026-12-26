// The slip that settles an argument: what was asked, what we read back, the customer's yes to it, and what the TMS holds.
// Which message answers which, and which writes a yes covered, is worked out on the server (server/src/desk.ts, proofsOf).
import { Icon } from '../icons.tsx';
import { ACTION, clock, day, refusal, visit } from '../labels.ts';
import { TO_TMS, type Start } from './Outcome.tsx';
import { pressed } from './timeline.ts';

export type ProofRecord = { by: string | null; asked?: number; read_back?: number; answer?: number; late?: number; yes: boolean; keys: string[] };

/** Finds a message by its number. `pressed`: the customer pressed a key on the call, and the text is only what that key stands for. */
type Find = (id?: number) => { text: string; pressed?: { key: string; means: string } } | undefined;

const writesOf = (data: any, p: ProofRecord): any[] => data.writes.filter((w: any) => p.keys.includes(w.idem_key));
/** What the desk tried and the TMS refused changed nothing. It is in the write list and on the timeline, but it is no outcome. */
export const outcomes = (data: any): ProofRecord[] =>
  (data.proofs as ProofRecord[]).filter((p) => !p.by || !p.keys.length || writesOf(data, p).some((w) => w.status !== 'rejected'));

const by = (w: any): string => (String(w.actor).startsWith('ops:') ? w.actor.slice(4) : w.actor === 'retry' ? 'the retry job' : 'the agent');
const what = (w: any): string => ACTION[w.action] + (w.payload.date ? `, ${day(w.payload.date)} ${w.payload.slot}` : '');
const fate = (w: any): string =>
  w.status === 'applied'
    ? `Accepted at ${clock(w.updated_at)}.`
    : w.status === 'rejected'
      ? `Refused${w.last_error ? `: ${refusal(w.last_error)}` : ''}.`
      : w.status === 'cancelled'
        ? 'The customer took it back before the TMS answered. It is not sent again.'
        : w.status === 'superseded'
          ? 'Replaced before the TMS answered. It is not sent again.'
          : 'Not confirmed yet. It is tried again with the same key.';

/** The latest outcome on top, the earlier ones folded away under it. */
export function Proofs({
  data,
  find,
  book,
}: {
  data: any;
  find: Find;
  /** Opens the desk's form with what was read back. Undefined while a colleague has the chat. */ book?: (o: Start) => void;
}) {
  const all = outcomes(data).reverse();
  const [last, ...earlier] = all.map((p, i) => (
    <Slip
      key={all.length - i}
      p={p}
      writes={writesOf(data, p)}
      find={find}
      first={i === 0}
      open={i === 0 && p.late ? data.open : null}
      bookable={data.bookable}
      book={book}
    />
  ));
  if (!last) return null;
  return (
    <>
      {last}
      {earlier.length > 0 && (
        <details className="earlier">
          <summary>Earlier ({earlier.length})</summary>
          {earlier}
        </details>
      )}
    </>
  );
}

function Slip({
  p,
  writes,
  find,
  first,
  open,
  bookable,
  book,
}: {
  p: ProofRecord;
  writes: any[];
  find: Find;
  first: boolean;
  /** What was read back, when their yes came after the takeover. */
  open: Start | null;
  bookable: { date: string; slots: string[] }[];
  book?: (o: Start) => void;
}) {
  /** In quotation marks only what somebody really wrote. */
  const quote = (id?: number) => {
    const m = find(id);
    return m && (m.pressed ? <span>{pressed(m.pressed)}</span> : <q>{m.text}</q>);
  };
  const saved = writes.length > 0 && writes.every((w) => w.status === 'applied');
  const off = writes.length > 0 && writes.every((w) => ['rejected', 'cancelled', 'superseded'].includes(w.status));
  const still = open && (open.action !== 'reattempt' || bookable.some((d) => d.date === open.date && d.slots.includes(open.slot!)));
  const ends = writes.some((w) => w.action === 'rto' || w.action === 'opt_out');
  return (
    <section className={'card proof' + (saved ? '' : ' open')} aria-label={first ? 'Proof of the outcome' : 'Proof of an earlier outcome'}>
      <h2>
        <Icon name={saved ? (ends ? 'back' : 'check') : off ? 'cross' : 'clock'} />
        {saved ? 'Proof' : off ? 'Not saved' : 'In progress'}
      </h2>
      <ol>
        {p.by && (
          <li>
            <b>By</b>
            <span>{p.by}. Not confirmed by the customer in this chat.</span>
          </li>
        )}
        {find(p.asked) && (
          <li>
            <b>Asked</b>
            {quote(p.asked)}
          </li>
        )}
        {find(p.read_back) && (
          <li>
            <b>Read back</b>
            {quote(p.read_back)}
          </li>
        )}
        {!p.by && (
          <li>
            <b>{p.yes ? (p.read_back ? 'Said yes' : 'Said stop') : 'Answered'}</b>
            {p.late ? (
              <span>{quote(p.late)} They wrote this after the chat was taken over, so nothing is booked yet.</span>
            ) : (
              (quote(p.answer) ?? <span>No yes to it yet, so nothing is written.</span>)
            )}
          </li>
        )}
        {writes.map((w) => (
          <li key={w.id}>
            <b>{w.status === 'applied' ? 'In TMS' : 'Sent'}</b>
            <span>
              {what(w)}. {fate(w)}
              <br />
              <small>Key {w.idem_key}</small>
            </span>
          </li>
        ))}
      </ol>
      {still && book && (
        <button type="button" className="primary" onClick={() => book(open)}>
          {open.date ? `Book ${visit({ date: open.date, slot: open.slot! })}` : TO_TMS.find(([action]) => action === open.action)![1]}
        </button>
      )}
    </section>
  );
}

/** Every write for this parcel, from every chat about it. Shown as soon as the slip on top does not say it all. */
export function Writes({ data, chatName }: { data: any; chatName: (id: string | null) => string }) {
  const writes: any[] = data.writes;
  const onSlip: string[] = outcomes(data).at(-1)?.keys ?? [];
  if (writes.every((w) => onSlip.includes(w.idem_key))) return null;
  return (
    <section className="card" aria-labelledby="writes">
      <h2 id="writes">TMS writes</h2>
      <ol className="writes">
        {writes.map((w) => (
          <li key={w.id}>
            <Icon name={w.status === 'applied' ? 'check' : w.status === 'unknown' || w.status === 'pending' ? 'clock' : 'cross'} />
            <span>
              <b>{what(w)}</b>
              <br />
              <small>
                By {by(w)}
                {chatName(w.conversation_id) && `, ${chatName(w.conversation_id)}`}. {fate(w)}
              </small>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
