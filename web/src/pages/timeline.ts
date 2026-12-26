// Turns one timeline event into a sentence a desk agent can read. The raw data stays one click away.
import { ACTION, CLOSE_NOTE, day, HANDOFF, listed, REASON, refusal, words } from '../labels.ts';

const INTENT: Record<string, string> = {
  opt_out: 'stop messaging me',
  abuse: 'abuse',
  promise: 'asks for a refund, discount or promise',
  reschedule: 'wants a day or time',
  address: 'gives an address',
  prepaid: 'wants to pay online',
  rto: 'does not want it',
  yes: 'yes',
  no: 'no',
  person: 'wants a person',
  off_topic: 'something else',
  unclear: 'not understood',
  talk: 'everyday talk',
};
// What the customer asked, for the questions the agent answers itself (server: nlu/talk.ts).
const TOPIC: Record<string, string> = {
  greeting: 'said hello',
  thanks: 'said thanks',
  who: 'asked who is writing',
  safe: 'asked whether this is genuine',
  order: 'asked which order this is',
  amount: 'asked how much to pay',
  status: 'asked where the order is',
  window: 'asked about delivery hours',
  product: 'asked about the product',
  missed: 'said sorry for missing the delivery',
  later: 'will answer later',
  upset: 'is unhappy with the delivery',
  not_attempted: 'said that nobody came',
  explain: 'did not understand us',
  why: 'asked why it was not delivered',
  limits: 'asked which days are possible',
  door_pay: 'asked about paying at the door',
  charges: 'asked about charges or money back',
  price: 'asked about the price',
  link: 'asked for the payment link',
  paid: 'said that they have paid',
  receiver: 'asked whether somebody else can receive it',
  note: 'asked something of the courier',
  rider: "asked for the courier's number",
  pickup: 'asked to collect it themselves',
  keep: 'said that they want the order',
  wrong_person: 'said that this is the wrong number',
  received: 'said that they have the parcel',
  nudge: 'said something short',
  no_cash: 'has no cash ready',
  location: 'sent a map location',
  change: 'asked whether the courier has change',
  return_cost: 'asked what a return costs',
  relative: 'is writing for the customer',
  complaint: 'made a complaint',
};
// The notes that travel with a booking (server: nlu/notes.ts).
const NOTE: Record<string, string> = {
  no_call: 'do not phone',
  call_first: 'call before arrival',
  no_bell: 'do not ring the bell',
  bell: 'ring loudly',
  care: 'handle with care',
  other_rider: 'a different delivery person',
  receiver: 'somebody else receives it',
  only_me: 'hand it to the customer only',
  dog: 'a dog at the address',
  no_lift: 'no working lift',
  new_number: 'the phone number has changed',
  gate: 'a gate or floor, named in the chat',
};
// What the agent sent, by the name of its sentence (server: agent/templates.ts). The first pattern that fits counts.
const SENT: [name: RegExp, words: string][] = [
  [/^opener_/, 'sent the first message'],
  [/^reminder$/, 'sent the reminder'],
  [/^((confirm|recap)_|yes_heard)/, 'read the outcome back and asked for a yes'],
  [/^propose_/, 'offered the nearest possible time and asked for a yes'],
  [/^ask_(day|slot)/, 'asked for the day or the time'],
  [/^ask_still_wanted$/, 'asked whether they still want it'],
  [/^keep_or_return$/, 'asked which they mean: keep the order, or return it'],
  [/^(ask|pincode)_/, 'asked for the address or a part of it'],
  [/^question$/, 'asked its question again'],
  [/^(done|saved)_/, 'told the customer that it is done'],
  [/^(talk|status|link)_/, 'answered the customer'],
  [/^optout_done$/, 'confirmed that all messages stop'],
  [/^close_abuse$/, 'said goodbye politely'],
  [/^no_promise/, 'said that it cannot promise money or a discount'],
  [/^prepaid_/, 'said how the order can be paid'],
  [/^(clarify|redirect)/, 'said that it did not understand, and asked again'],
  [/^note_read$/, 'read the note for the courier back'],
  [/^(handoff|handoff_later_day|note_to_team|team_has_it|already_resolved|passed_on)$/, 'said that our team will reply'],
  [/^write_/, 'said that it is not saved yet'],
  [/^cancelled_pending$/, 'said that nothing was changed, and asked again'],
];
/** 17.5 is 17:30. */
const clockAt = (n: number) => `${Math.floor(n)}:${String(Math.round((n % 1) * 60)).padStart(2, '0')}`;
const hoursWished = (h: { from?: number; to?: number; around?: boolean }) =>
  h.around ? `around ${clockAt(h.from ?? 0)}` : [h.from && `from ${clockAt(h.from)}`, h.to && `until ${clockAt(h.to)}`].filter(Boolean).join(' ');
const LOOK: Record<string, string> = {
  no_call_budget: 'no TMS call to spare',
  no_answer: 'the TMS did not answer',
  refused: 'the TMS would not show it',
};
const KEY: Record<string, string> = {
  deliver: 'deliver it',
  return: 'return it',
  person: 'a person',
  day: 'chose a day',
  slot: 'chose a time',
  yes: 'yes',
  no: 'no',
  stop: 'stop all messages',
  repeat: 'say it again',
  end: 'ended the call',
  not_offered: 'does nothing here',
};
/** One key of the simulated call. */
export const pressed = (d: { key: string; means: string }) => `Pressed ${d.key} on the call (${KEY[d.means] ?? words(d.means)})`;
const PROBLEM: Record<string, string> = {
  sunday: 'no Sunday deliveries',
  too_far: 'more than 3 days ahead',
  past: 'in the past',
  slot_passed: 'that slot is over today',
};
const when = (d: any) => (d.date ? ` for ${day(d.date)}, ${d.slot}` : '');
const who = (actor: unknown) => (String(actor).startsWith('ops:') ? String(actor).slice(4) : actor === 'retry' ? 'the retry job' : 'the agent');

const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const ORDINAL = ['', '1st', '2nd', '3rd'];
/** One failed try, as the write path notes it. */
const failure = (f: unknown) => (f === 'timeout' ? 'no answer' : f === 'HTTP 429' ? '"too many requests"' : String(f));

function writeResult(d: any): { text: string; tone: 'green' | 'yellow' } {
  // Older events do not say how many tries it took.
  const failures: unknown[] = Array.isArray(d.failures) ? d.failures : [];
  const tries = Number(d.tries) || 1;
  if (d.status === 'applied') {
    // No try was confirmed: we looked at the shipment. "Saved at the 6th try" would claim an answer that never came.
    if (d.read_back)
      return {
        text: `No clear answer in ${tries === 1 ? 'one try' : `${tries} tries`}${failures.length ? ` (${listed(failures.map(failure))})` : ''}, so we looked at the shipment: the TMS has it`,
        tone: 'green',
      };
    if (tries < 2 || !failures.length) return { text: 'TMS has it', tone: 'green' };
    const before = failures.length === 1 ? 'the first' : `the first ${NUMBER[failures.length] ?? failures.length}`;
    return { text: `Saved at the ${ORDINAL[tries] ?? tries + 'th'} try; ${before} got ${listed(failures.map(failure))}`, tone: 'green' };
  }
  if (d.status === 'unknown')
    return {
      text: `TMS did not confirm it${tries > 1 ? ` in ${tries} tries` : ''}${failures.length ? ` (${listed(failures.map(failure))})` : ''}, will be retried with the same key`,
      tone: 'yellow',
    };
  return { text: `TMS refused it${d.error ? `: ${refusal(d.error)}` : ''}`, tone: 'yellow' };
}

type Msg = { sender: string; text: string; created_at: string; template_key?: string | null };
type Event = { type: string; data: any; created_at: string };
/**
 * What a Hindi or Tamil message says, in a few English words, for a desk agent who does not read the script. No translation:
 * for the customer it is what the agent understood, for the agent which of its sentences it sent. While a person has the chat nothing is read, so there is none.
 */
export function gist(messages: Msg[], i: number, events: Event[]): string {
  const m = messages[i];
  if (!/[\u0900-\u097F\u0B80-\u0BFF]/.test(m.text)) return '';
  if (m.sender === 'agent') return SENT.find(([name]) => name.test(m.template_key ?? ''))?.[1].replace(/^./, (c) => c.toUpperCase()) ?? '';
  if (m.sender !== 'customer') return '';
  const next = messages.slice(i + 1).find((n) => n.sender === 'customer')?.created_at ?? '9';
  const during = events.filter((e) => e.created_at >= m.created_at && e.created_at < next);
  const read = during.find((e) => e.type === 'understood')?.data;
  if (!read || read.intent === 'unclear') return '';
  const topic = read.intent === 'talk' && TOPIC[during.find((e) => e.type === 'question_answered')?.data.topic];
  const said = topic || (INTENT[read.intent] ?? '') + (read.slot ? ` (${read.slot})` : '');
  return said.replace(/^./, (c) => c.toUpperCase());
}

export function describe(type: string, d: any): { text: string; tone?: 'green' | 'yellow' | 'pink' } {
  switch (type) {
    case 'ndr_received':
      return { text: `Courier reported a failed delivery${d.reason ? `: ${(REASON[d.reason] ?? d.reason).toLowerCase()}` : ''}` };
    case 'message_in':
      return { text: 'Customer wrote' };
    case 'message_out':
      return { text: `Agent ${SENT.find(([name]) => name.test(d.template))?.[1] ?? 'sent a message'}` };
    case 'ops_message':
      return { text: `${d.by ?? 'Desk'} wrote to the customer` };
    case 'promise_sent_by_desk':
      return { text: `${d.by} sent it after a warning that it reads like a promise`, tone: 'yellow' };
    case 'suppressed_opted_out':
      return { text: 'Nothing sent, this customer opted out earlier', tone: 'pink' };
    case 'understood':
      return { text: `Read as "${INTENT[d.intent] ?? d.intent}" by ${d.source === 'llm' ? 'the language model' : 'the rules'}` };
    case 'date_not_bookable':
      return { text: `${day(d.requested)} cannot be booked (${PROBLEM[d.problem] ?? d.problem})${d.offered ? `, offered ${day(d.offered)}` : ''}` };
    case 'pincode_checked':
      return {
        text:
          d.result === 'served'
            ? 'Pincode checked with the TMS: we deliver there'
            : 'The TMS did not answer the pincode check, it is asked again before saving',
      };
    case 'online_payment_asked':
      return { text: 'Customer also wants to pay online, taken up next' };
    case 'online_payment_read_back':
      return { text: 'Read back the change to online payment' };
    case 'read_back_dropped':
      return { text: `What we had read back (${d.action}) was dropped, nothing written` };
    case 'pincode_rejected':
      return { text: d.reason === 'not_serviceable' ? 'Pincode is not served, asked for another' : 'Pincode is not valid, asked again' };
    case 'question_answered':
      return { text: `Customer ${TOPIC[d.topic] ?? 'asked a question'}: the agent answered` };
    case 'attempt_disputed':
      return { text: 'Customer says nobody came. Noted here; worth a word with the courier', tone: 'yellow' };
    case 'complaint_noted':
      return { text: 'Customer made a complaint. They were told that our team has it', tone: 'yellow' };
    case 'customer_confirmed':
      return { text: 'Customer said yes', tone: 'green' };
    case 'customer_declined_echo':
      return { text: 'Customer said no to the read-back, nothing written' };
    case 'tms_write_requested':
      return {
        text: `Writing to the TMS: ${(ACTION[d.action] ?? d.action).toLowerCase()}${when(d)}, by ${who(d.actor)}${d.notes?.length || d.hours ? `. Note to the courier: ${[...(d.hours ? [hoursWished(d.hours)] : []), ...(d.notes ?? []).map((n: string) => NOTE[n] ?? words(n))].join(', ')}` : ''}`,
      };
    case 'tms_write_result':
      return writeResult(d);
    case 'tms_checked':
      return d.result === 'ok'
        ? { text: 'Checked again later: the TMS holds exactly this', tone: 'green' }
        : {
            text: `Checked again later: the TMS differs (${d.why === 'bookings' ? `${d.bookings} bookings, we made ${d.expected}` : 'it does not show this write'})`,
            tone: 'yellow',
          };
    case 'tms_write_skipped_duplicate':
      return {
        text: d.found_in === 'tms' ? 'The TMS holds exactly this already, so nothing was sent' : 'Same write already done, not sent again',
        tone: 'green',
      };
    case 'tms_look_skipped':
      return { text: `Could not look at the shipment first (${LOOK[d.reason] ?? words(d.reason)}). Sent all the same, with one key` };
    case 'tms_write_held':
      return {
        text: 'The TMS did not answer when we looked at the shipment first, so nothing was sent. It is tried again on its own',
        tone: 'yellow',
      };
    case 'tms_write_cancelled':
      return { text: 'Customer took it back before the TMS answered, not sent again', tone: 'yellow' };
    case 'tms_write_blocked':
      return d.reason === 'customer_opted_out'
        ? { text: 'Not written, the customer has opted out', tone: 'pink' }
        : d.reason === 'tms_holds_another_plan'
          ? {
              text: `Not written, the TMS already holds another plan: ${(ACTION[d.recorded] ?? words(d.recorded)).toLowerCase()}${when(d)}`,
              tone: 'yellow',
            }
          : { text: `Not written, the shipment already has an outcome (${(ACTION[d.recorded] ?? d.recorded).toLowerCase()})`, tone: 'yellow' };
    case 'resolved':
      return { text: `Resolved: ${(ACTION[d.outcome] ?? d.outcome).toLowerCase()}`, tone: d.outcome === 'rto' ? 'pink' : 'green' };
    case 'time_left_open':
      return { text: 'No reply about the time. What is saved stands, the order can go out' };
    case 'reminder_sent':
      return { text: 'Sent the one reminder' };
    case 'handoff_to_ops':
      return { text: `Passed to the desk: ${HANDOFF[d.reason] ?? words(d.reason)}`, tone: 'yellow' };
    case 'human_takeover':
      return { text: d.from ? `${d.by} took the chat over from ${d.from}` : `${d.by} took over, the agent is silent`, tone: 'yellow' };
    case 'handed_back_to_agent':
      return { text: `${d.by} handed the chat back to the agent, which asks again` };
    case 'closed_by_desk':
      return { text: `${d.by} closed the chat: ${words(CLOSE_NOTE[d.note] ?? d.note)}. Nothing written to the TMS` };
    case 'settled_in_tms':
      return {
        text: `No reminder sent and the chat closed: the TMS already holds an outcome that somebody else recorded (${(ACTION[d.recorded] ?? words(d.recorded)).toLowerCase()}${when(d)})`,
      };
    case 'newer_chat_opened':
      return { text: 'Closed: the parcel failed again and has a newer chat. One parcel gets one reminder' };
    case 'ops_action':
      return {
        text: `${d.by} recorded: ${(ACTION[d.action] ?? 'an outcome').toLowerCase()}${d.bookings_before ? `, as run number ${d.bookings_before + 1}: the TMS keeps the earlier booking too` : ''}`,
        tone: d.bookings_before ? 'yellow' : undefined,
      };
    case 'opted_out':
      return { text: d.by ? `${d.by} stopped all messages` : 'Customer opted out, all messages stopped', tone: 'pink' };
    case 'closed_politely':
      return { text: 'Closed politely after abuse, nothing written', tone: 'pink' };
    case 'promise_request_declined':
      return { text: 'Asked for a refund, discount or promise: declined' };
    case 'change_requested_after_resolution':
      return { text: 'Customer wants something else after the outcome was saved', tone: 'yellow' };
    case 'wish_after_stop':
      return { text: `After the stop the customer wrote again (${INTENT[d.intent] ?? words(d.intent)}). The agent stayed silent`, tone: 'yellow' };
    case 'opt_out_lifted':
      return { text: 'The desk went on with the chat, so the stop that only the language model heard no longer counts' };
    case 'voice_call_placed':
      return { text: d.after_reminder ? 'The simulated call rang: no reply to the reminder' : 'The customer asked for the simulated call' };
    case 'voice_call_offered':
      return { text: d.answered ? 'Call answered' : d.result === 'no_answer' ? 'Call not answered' : 'Call declined' };
    case 'voice_key_pressed':
      return { text: pressed(d) };
    case 'pii_revealed':
      return { text: `${d.by} opened the customer's full details` };
    default:
      return { text: type.replaceAll('_', ' ') };
  }
}
