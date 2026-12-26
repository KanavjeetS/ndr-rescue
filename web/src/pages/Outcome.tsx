// The desk's own outcome: what was agreed by phone goes to the TMS, or the chat is closed without one.
// Same outbox and same idempotency key rules as the agent's own writes.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ACTION, CLOSE_NOTE, day, listed, visit, words } from '../labels.ts';
import { useAction } from '../live.ts';
import { Ask } from './Ask.tsx';

export type Booking = { date: string; slot: string; sure: boolean; newest: boolean };

/** Shown as long as the courier has more than one run ahead. The TMS will not sort this out by itself. */
export function TwoRuns({ bookings }: { bookings: Booking[] }) {
  if (bookings.length < 2) return null;
  return (
    <p className="case-flag" role="status">
      <b>The TMS holds {bookings.length} bookings:</b> {listed(bookings.map((b) => visit(b) + (b.sure ? '' : ' (not confirmed yet)')))}. The courier
      makes a run for each. Call the courier to cancel what you do not want.
    </p>
  );
}

/** An outcome that was read back to the customer, as a start for the form. */
export type Start = { action: string; date?: string; slot?: string; line1?: string; landmark?: string; pincode?: string };
const PARTS = ['line1', 'landmark', 'pincode'] as const;

export const TO_TMS: [action: string, name: string][] = [
  ['reattempt', 'Book a re-attempt'],
  ['address', 'Correct the address'],
  ['prepaid', 'Switch to online payment'],
  ['rto', 'Return to the brand'],
  ['opt_out', 'Stop all messages'],
];

export function Outcome({
  data,
  start,
  address,
  locked,
  write,
  close,
}: {
  data: any;
  start?: Start;
  /** The address that the agent read back. Only while the customer's details are shown. */
  address?: Start | null;
  /** A colleague has the chat. */
  locked: boolean;
  write: (a: Record<string, string | number>) => Promise<{ already?: boolean }>;
  close: (note: string) => Promise<unknown>;
}) {
  const [action, setAction] = useState(start?.action ?? '');
  const [date, setDate] = useState(start?.date ?? '');
  /** What the form would do, waiting for the second click. */
  const [ask, setAsk] = useState<Record<string, string> | null>(null);
  const [done, setDone] = useState('');
  const { busy, error, run, forget } = useAction();
  const c = data.conversation;

  const form = useRef<HTMLFormElement>(null);
  // Whoever came here by "Book what was read back" goes on from here.
  useEffect(() => {
    if (start) form.current?.querySelector<HTMLElement>('button.primary')?.focus();
  }, []);
  // The desk corrects one part of what the agent has collected, and does not type it all again. What they typed themselves
  // stays. With the details hidden again our words go, and theirs do not.
  const { line1 = '', landmark = '', pincode = '' } = address?.action === 'address' ? address : {};
  useEffect(() => {
    const known = { line1, landmark, pincode };
    const swap = (from: (part: keyof typeof known) => string, to: (part: keyof typeof known) => string) =>
      PARTS.forEach((part) => {
        const field = form.current?.elements.namedItem(part);
        if (field instanceof HTMLInputElement && field.value === from(part)) field.value = to(part);
      });
    swap(
      () => '',
      (part) => known[part],
    );
    return () =>
      swap(
        (part) => known[part],
        () => '',
      );
  }, [action, line1, landmark, pincode]);
  if (c.state === 'OPTED_OUT') return null;

  const bookings: Booking[] = data.bookings;
  const recorded = c.state === 'RESOLVED' ? ACTION[c.outcome] : null;
  const slots: string[] = data.bookable.find((d: any) => d.date === date)?.slots ?? [];
  const closing = Object.hasOwn(CLOSE_NOTE, action);
  // A chat that is closed, or that is resolved and needs nobody, has nothing left to close.
  const canClose = c.state !== 'CLOSED' && (c.state !== 'RESOLVED' || Boolean(data.queue.needs));

  const reset = () => {
    setAsk(null);
    setDone('');
    forget();
  };
  async function save(a: Record<string, string>) {
    let already: boolean | undefined, city: unknown, over: unknown;
    const ok = await run(async () => {
      if (closing) await close(action);
      else
        try {
          already = (await write(a.action === 'reattempt' ? { ...a, bookings: bookings.length } : a)).already;
        } catch (e) {
          const said = (e as { body?: { city?: string; parcel?: string } | null }).body;
          city = said?.city;
          over = said?.parcel;
          if (!city && !over) throw e;
        }
    });
    // Nothing is written yet: the pincode is in another city, and that is often a slip. Or the TMS shows that the delivery is over.
    setAsk(city ? { ...a, sure: 'yes', city: String(city) } : over ? { ...a, despite: String(over) } : null);
    if (!ok || city || over) return; // what they typed stays, next to what went wrong
    setDone(
      closing
        ? 'The chat is closed. Nothing was written to the TMS.'
        : !already
          ? 'Written to the TMS. The customer has the confirmation.'
          : // The TMS took it once and shows something else now. The same key would change nothing, so a person has to ask.
            c.flag === 'tms_differs'
            ? 'The TMS accepted exactly this before, so nothing was sent. Call the courier: their screen shows something else.'
            : 'Already in the TMS. Nothing was sent.',
    );
    setAction('');
    setDate('');
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const a = { ...(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>), action };
    setDone('');
    forget();
    // A courier run, something hard to undo, or something on top of an outcome: said once more in words before it is written.
    if (['reattempt', 'rto', 'opt_out'].includes(action) || (recorded && !closing)) setAsk(a);
    else void save(a);
  }

  return (
    <section className="panel" aria-labelledby="outcome">
      <h2 id="outcome">Record an outcome yourself</h2>
      <p className="note">
        {closing
          ? 'Nothing is written to the TMS. If the customer writes again, the agent answers.'
          : 'Use this when you have agreed it with the customer. They get the same confirmation message.'}
      </p>
      <form ref={form} onSubmit={submit}>
        <fieldset disabled={locked || busy || Boolean(ask)}>
          <label>
            Outcome
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setDate('');
                reset();
              }}
              required
            >
              <option value="" disabled>
                Choose one
              </option>
              <optgroup label="Write to the TMS">
                {TO_TMS.map(([v, name]) => (
                  <option key={v} value={v}>
                    {name}
                  </option>
                ))}
              </optgroup>
              {canClose && (
                <optgroup label="Close the chat, write nothing">
                  {Object.entries(CLOSE_NOTE).map(([v, name]) => (
                    <option key={v} value={v}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {action === 'reattempt' && (
            <div className="pair">
              <label>
                Day
                <select
                  name="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    reset();
                  }}
                  required
                >
                  <option value="" disabled>
                    Choose a day
                  </option>
                  {data.bookable.map((d: any) => (
                    <option key={d.date} value={d.date}>
                      {day(d.date)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Time
                {/* A new day has its own times, so the choice starts again. */}
                <select
                  key={date}
                  name="slot"
                  defaultValue={date && date === start?.date ? start.slot : ''}
                  disabled={!date}
                  onChange={reset}
                  required
                >
                  <option value="" disabled>
                    {date ? 'Choose a time' : 'First the day'}
                  </option>
                  {slots.map((x) => (
                    <option key={x} value={x}>
                      {x[0].toUpperCase() + x.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {action === 'address' && (
            <>
              {data.open?.action === 'address' && !line1 && (
                <p className="note">The agent has read an address back. Press "Show full details" to start from it.</p>
              )}
              <label>
                House or flat number, street
                <input name="line1" required maxLength={200} />
              </label>
              <div className="pair">
                <label>
                  Landmark
                  <input name="landmark" maxLength={100} placeholder="Ask for one" aria-describedby="landmark-hint" />
                </label>
                <label>
                  Pincode
                  <input name="pincode" required inputMode="numeric" pattern="[1-9][0-9]{5}" title="6 digits" maxLength={6} />
                </label>
              </div>
              <p className="note" id="landmark-hint">
                It can be saved without a landmark, but the courier has missed this door once already.
              </p>
            </>
          )}
        </fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {ask ? (
          <Confirm
            a={ask}
            recorded={recorded}
            outcome={c.outcome}
            city={data.shipment.city}
            bookings={bookings}
            runs={data.queue.runs}
            busy={busy}
            yes={() => void save(ask)}
            no={() => setAsk(null)}
          />
        ) : (
          <button className="primary" disabled={!action || busy || locked}>
            {busy ? 'One moment' : closing ? 'Close the chat' : action === 'reattempt' ? 'Check the booking' : 'Write to the TMS'}
          </button>
        )}
        {locked && <p className="note">{c.owner ?? 'Somebody'} has this chat. Take it over to record an outcome.</p>}
        <p role="status">{done && <b className="tag green">{done}</b>}</p>
      </form>
    </section>
  );
}

/** The second click, with everything the first one may have overlooked. */
function Confirm({
  a,
  recorded,
  outcome,
  city,
  bookings,
  runs,
  busy,
  yes,
  no,
}: {
  a: Record<string, string>;
  recorded: string | null;
  outcome: string;
  /** Where the parcel is going now. */
  city: string;
  bookings: Booking[];
  /** How many runs the TMS shows, when that is more than we booked. */
  runs: number | null;
  busy: boolean;
  yes: () => void;
  no: () => void;
}) {
  let question = '',
    warning = '',
    button = 'Yes, write it';
  if (a.despite) {
    question = `Write "${ACTION[a.action].toLowerCase()}" all the same?`;
    warning = `The TMS shows this parcel as ${a.despite === 'rto' ? 'going back to the brand' : words(a.despite).toLowerCase()}, and that did not come from us. The courier may not act on this. Call them first.`;
  } else if (a.action === 'reattempt') {
    const again = bookings.some((b) => b.newest && b.date === a.date && b.slot === a.slot);
    question = `Book a courier run for ${visit({ date: a.date, slot: a.slot })}?`;
    button = 'Yes, book it';
    if (again) warning = 'This very booking is in the TMS already. Nothing is added, and the customer gets no message.';
    else if (runs) {
      warning = `The courier has ${runs} runs for this parcel already, and this adds one more. Call them to cancel what is too much first.`;
      button = 'Book one more run';
    } else if (bookings.length) {
      warning = `The TMS already holds ${listed(bookings.map(visit))}. It keeps ${bookings.length === 1 ? 'both, so the courier gets two' : `them all, so the courier gets ${bookings.length + 1}`} runs. Somebody must call the courier to cancel what is no longer wanted.`;
      button = bookings.length === 1 ? 'Book a second run' : 'Book one more run';
    } else if (outcome === 'rto' && recorded) warning = 'The return to the brand is recorded. This booking takes its place in the TMS.';
  } else if (a.action === 'rto') {
    question = 'Send the parcel back to the brand?';
    warning = 'This ends the delivery.' + (bookings.length ? ` ${listed(bookings.map(visit))} is still booked: call the courier to cancel it.` : '');
  } else if (a.action === 'opt_out') {
    question = 'Stop all messages to this customer?';
    warning = 'Nobody will be able to message them again, the desk included.';
  } else if (a.city) {
    question = `Send the parcel to ${a.city}?`;
    warning = `The pincode ${a.pincode} is in ${a.city}, and the order is for ${city}. If that is not what the customer said, go back and correct it.`;
  } else {
    question = `Write "${ACTION[a.action].toLowerCase()}" to the TMS?`;
    warning = `"${recorded}" is recorded already and stays. This comes on top of it.`;
  }
  return (
    <Ask question={question} warning={warning} no={() => busy || no()}>
      <button type="button" className={warning ? 'danger' : 'primary'} disabled={busy} onClick={yes}>
        {busy ? 'Writing' : button}
      </button>
      <button type="button" disabled={busy} onClick={no}>
        Go back
      </button>
    </Ask>
  );
}
