// The words the screens use for the codes the server uses. One name per thing, on every screen.
export const REASON: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'Not reachable',
  ADDRESS_ISSUE: 'Address problem',
  COD_NOT_READY: 'Cash not ready',
  CUSTOMER_REFUSED: 'Refused',
  FUTURE_DELIVERY_REQUESTED: 'Asked for later',
};
export const LANGUAGE: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };
export const ACTION: Record<string, string> = {
  reattempt: 'Re-attempt booked',
  address: 'Address corrected',
  prepaid: 'Switched to online payment',
  rto: 'Returning to the brand',
  opt_out: 'Messages stopped',
};
export const STATE: Record<string, string> = {
  AWAITING_REPLY: 'Waiting for a reply',
  COLLECTING: 'Collecting details',
  AWAITING_CONFIRM: 'Waiting for a yes',
  WITH_OPS: 'Needs a person',
  RESOLVED: 'Resolved',
  OPTED_OUT: 'Opted out',
  CLOSED: 'Closed',
};

/** Why the agent passed a chat to the desk. */
export const HANDOFF: Record<string, string> = {
  no_reply: 'no reply after the reminder',
  kept_for_desk: "the desk's share of the comparison: the agent has not written",
  unclear: 'the agent could not follow the customer',
  going_in_circles: 'the same question came up a third time',
  pincode_unknown: 'the customer does not know the pincode',
  customer_asked: 'the customer asked for a person',
  voice_call_requested_agent: 'the customer pressed 3 on the call',
  action_not_allowed: 'the brand does not allow this outcome',
  no_bookable_date: 'no date can be booked',
  restart_unanswered: 'our server restarted before it could answer the last message',
  wants_a_later_day: 'the customer needs a day later than we can book',
  outcome_already_recorded: 'another outcome is already recorded',
  write_rejected: 'the TMS refused the write',
  write_unconfirmed: 'the TMS has not confirmed the write yet, it is retried on its own',
  saved_but_time_not_booked: 'saved, but the delivery time they agreed is not booked yet',
  saved_but_customer_not_told: 'saved, but the customer has not been told yet',
  changed_mind_before_answer: 'the customer changed their mind before the TMS answered. Check the shipment before you record anything',
  customer_wrong_person: 'the customer says this is the wrong number',
  customer_received: 'the customer says they already have the parcel',
  customer_paid: 'the customer says they have already paid',
  slot_passed_before_write: 'the TMS was down until the chosen time was over, so nothing was booked',
  slot_passed_before_confirmed: 'the TMS confirmed the booking only after its time was over',
  pincode_other_region: 'the new pincode belongs to another region than the city on the order',
  stop_heard_by_the_model_only: 'it may be a stop request: we are silent until you decide. Hand it back to go on, or record that they opted out',
};
// What the customer asked, for the questions the agent answers itself (server: nlu/talk.ts).
export const TOPIC: Record<string, string> = {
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
  secret: 'sent a PIN or a code',
  ill: 'is ill, or somebody at home is',
  doubt: 'is not sure yet',
  reason: 'said why the delivery failed',
  today: 'asked whether it can come today',
  sure: 'asked whether it will really come',
  if_not: 'asked what happens if nobody takes it',
  apps: 'asked which apps can be used to pay',
  chat: 'made small talk',
  quality: 'asked about the quality or an exchange',
  away: 'said that nobody is at home',
  other_day: 'asked about another day',
  pay_how: 'asked how to pay',
};
/** Why the desk closed a chat without an outcome. The server takes these and no others. */
export const CLOSE_NOTE: Record<string, string> = {
  could_not_reach: 'Could not reach the customer',
  settled_elsewhere: 'Settled outside this chat',
  nothing_to_do: 'Nothing left to do',
};

/** A code we have no words for yet still reads as words. */
export const words = (code: unknown) =>
  String(code ?? '')
    .replaceAll('_', ' ')
    .toLowerCase();
export const capital = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);

/** What a customer wants who wrote after the outcome was saved. `asked` is an intent, a topic or a reason (server: desk.ts, ASKED). */
function wroteAgain(asked = '', outcome = ''): string {
  if (asked === 'reschedule')
    return outcome === 'reattempt'
      ? 'Wants another day after it was booked'
      : outcome === 'rto'
        ? 'Wants the delivery after all, and the return is recorded'
        : 'Wants a day for the delivery, and none is booked';
  const saved = ACTION[outcome] ? `"${ACTION[outcome].toLowerCase()}" was saved` : 'the outcome was saved';
  if (asked === 'address_open') return 'The customer mentioned a new address. It is not saved, the courier has the old one';
  if (asked === 'address') return `Wants another address after ${saved}`;
  if (asked === 'prepaid') return `Wants to pay online after ${saved}`;
  if (asked === 'rto') return `Wants to send it back after ${saved}`;
  if (asked === 'no') return `Said no after ${saved}`;
  if (asked === 'person') return capital(HANDOFF.customer_asked);
  if (TOPIC[asked]) return `The customer ${TOPIC[asked]}, after ${saved}`;
  return HANDOFF[asked] ? capital(HANDOFF[asked]) : `Wrote again after ${saved}`;
}

/** Why a chat needs a person, and how long somebody has been waiting for one. Null when it needs nobody. */
export function needOf(c: {
  needs: number;
  handoff: string | null;
  flag?: string;
  runs?: number | null;
  asked?: string | null;
  outcome?: string | null;
  owner?: string | null;
  since: string | null;
  turn: number;
}): { why: string; wait: string } | null {
  if (!c.needs) return null;
  const why = c.runs
    ? `The courier has ${c.runs} runs for this parcel`
    : c.flag === 'tms_differs'
      ? 'The TMS does not hold what we wrote'
      : c.flag === 'complaint'
        ? 'The customer made a complaint'
        : c.flag === 'paid'
          ? 'The customer says it is paid already. Check before the courier asks for cash'
          : c.flag === 'wish_after_stop'
            ? 'Messages are stopped, and now the customer asks for something after all'
            : c.flag === 'stopped_elsewhere'
              ? 'Messages were stopped about another parcel, and this one is still open'
              : c.flag === 'quiet'
                ? 'The customer wants the parcel, but no more messages'
                : c.flag === 'pincode_region'
                  ? 'The new pincode belongs to another region than the city on the order'
                  : c.flag === 'note'
                    ? 'The customer asked something of the courier, and no booking carries it'
                    : c.flag
                      ? wroteAgain(c.asked ?? '', c.outcome ?? '')
                      : c.handoff === 'no_reply' && c.turn !== 1
                        ? c.turn === 0
                          ? 'The customer was silent and has written after all'
                          : 'The customer had gone silent'
                        : c.handoff
                          ? capital(HANDOFF[c.handoff] ?? words(c.handoff))
                          : `${c.owner ?? 'A person'} took it over`;
  const long = c.since ? lasting(c.since) : '';
  return { why, wait: c.turn === 2 ? "Now it is the customer's turn" : c.turn === 1 ? `At the desk for ${long}` : `Waiting for ${long}` };
}

// What the server and the TMS answer when something is not possible, as whole sentences.
const TMS_REFUSAL: Record<string, string> = {
  NOT_SERVICEABLE: 'the TMS does not deliver to this pincode',
  BAD_ADDRESS: 'the TMS does not accept this address',
  BAD_DATE: 'the TMS does not accept this day',
  BAD_SLOT: 'the TMS does not accept this time',
  SUNDAY: 'the TMS makes no deliveries on Sunday',
  NOT_FOUND: 'the TMS does not know this shipment',
  OPTED_OUT: 'messages to this customer are stopped',
  SLOT_PASSED: 'that time was over before the TMS answered',
};
export const refusal = (code: unknown) => TMS_REFUSAL[String(code)] ?? words(code);
const TROUBLE: Record<string, string> = {
  already_booked: 'Somebody else has booked a re-attempt, here or in the TMS itself. The form knows it now: check the booking again, then decide.',
  tms_busy: 'The TMS takes 30 calls a minute from us, and they are used up right now. Nothing was written. Try again in a minute.',
  too_many_changes: 'Too many changes in one minute. Nothing was changed. Please wait a minute.',
  too_many_writes: 'Too many writes in one minute. Nothing was written. Please wait a minute.',
  'too many new chats, please wait a minute': 'Too many new chats in one minute. Please wait a minute and try again.',
  write_unanswered: 'The TMS has not answered the last write yet. It is tried again on its own. Close the chat once that is settled.',
  'line1 and a 6-digit pincode are required': 'The address needs a street line and a pincode of 6 digits.',
  'the agent has this chat already': 'The agent has this chat already.',
  'this chat is closed already': 'This chat is closed already.',
  'this chat is not waiting for the customer': 'This chat is not waiting for the customer any more.',
};

/** After a short failure trying again helps. One that has lasted longer than a few minutes does not end in the next one, so we do not say so. */
export const noNewParcel = (since: string): string =>
  `The TMS sandbox has given us no new test parcel since ${moment(since)}. So new chats run on our own copy of it, and say so.`;

/** What went wrong, as a sentence for the person who pressed the button. */
export function trouble(e: unknown): string {
  const { message, body } = e as { message: string; body?: Record<string, unknown> | null };
  if (body === null) return 'The server did not answer. Look whether it arrived before you try again.';
  if (message === 'taken_by_other') return `${body?.owner ?? 'Somebody else'} has this chat now. Take it over first.`;
  if (body?.status === 'unknown')
    return 'The TMS did not confirm it. It is saved here and tried again on its own, so do not record it a second time.';
  if (typeof body?.failing_since === 'string') return noNewParcel(body.failing_since) + ' Press again to start one.';
  if (TMS_REFUSAL[message]) return capital(TMS_REFUSAL[message]) + '. Nothing was written.';
  if (message.startsWith('date or slot')) return 'That day or time can no longer be booked. Choose another.';
  if (message.startsWith('customer has opted out')) return 'Messages to this customer are stopped. Nobody can write to them.';
  return TROUBLE[message] ?? `That did not work: ${message}.`;
}

/** The same for a page that could not be loaded. There is nothing that may have arrived, so nothing to look for. */
export const notLoaded = (e: unknown): string =>
  (e as { body?: unknown }).body === null ? 'The server did not answer. Check the connection, then load the page again.' : trouble(e);

/** The five groups every chat falls into, in the order a delivery moves through them. The server counts them (metrics.ts, STAGE). */
export const STAGE: [key: string, name: string][] = [
  ['open', 'With the agent'],
  ['desk', 'With the desk'],
  ['rescued', 'Rescued'],
  ['returning', 'Going back'],
  ['stopped', 'Stopped or closed'],
];

const FLAG: Record<string, string> = {
  tms_differs: 'TMS differs',
  complaint: 'Complaint',
  paid: 'Check the payment',
  note: 'Note for courier',
  quiet: 'Fewer messages',
  pincode_region: 'Check the city',
};
/** One status per chat, with the look that goes with it (Tag in icons.tsx): white is under way, green is saved, yellow needs a person, pink goes back or is stopped. */
export function statusOf(c: { state: string; outcome: string | null; human: boolean | number; owner?: string | null; flag?: string }): {
  text: string;
  tone: 'white' | 'green' | 'yellow' | 'pink';
} {
  const saved = ACTION[c.outcome ?? ''];
  const tone = c.outcome === 'rto' ? 'pink' : 'green';
  // What is saved in the TMS outlives the chat: after a STOP the courier still comes.
  // Somebody still has to look, whatever the state says: the list puts it on top, and the tag says why.
  if (c.state === 'OPTED_OUT' && c.flag) return { text: FLAG[c.flag] ?? 'Phone them', tone: 'yellow' };
  if ((c.state === 'OPTED_OUT' || c.state === 'CLOSED') && saved)
    return { text: `${saved}, ${c.state === 'CLOSED' ? 'chat closed' : 'messages stopped'}`, tone };
  if (c.state === 'OPTED_OUT' || c.state === 'CLOSED') return { text: STATE[c.state], tone: 'pink' };
  if (c.flag) return { text: FLAG[c.flag] ?? 'Wrote again', tone: 'yellow' };
  if (c.state === 'RESOLVED') return { text: saved ?? STATE.RESOLVED, tone };
  if (c.human) return { text: `With ${c.owner ?? 'a person'}`, tone: 'yellow' };
  if (c.state === 'WITH_OPS') return { text: STATE.WITH_OPS, tone: 'yellow' };
  return { text: STATE[c.state] ?? c.state, tone: 'white' };
}

/** Small sums with their paise, always two digits: ₹0.30. */
export const rupees = (n: number) => {
  const digits = n < 100 && !Number.isInteger(n) ? 2 : 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
/** The calendar day in India, whatever the clock of this computer says: "2026-12-25". */
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const daysFromToday = (date: string) => Math.round((Date.parse(date) - Date.parse(dayOf(new Date().toISOString()))) / 86_400_000);
const NEAR: Record<string, string> = { '-1': 'yesterday', '0': 'today', '1': 'tomorrow' };
const weekday = (date: string) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** A calendar date such as 2026-12-25, as people say it: "tomorrow, 25 Dec", or "Fri, 25 Dec". The date itself always stays with it. */
export function day(date: string): string {
  const near = NEAR[daysFromToday(date)];
  return near ? near + ', ' + weekday(date).split(', ').at(-1) : weekday(date);
}
/** Day and time: "today, 3:10 pm", "yesterday, 3:10 pm", "25 Dec, 3:10 pm". */
export function moment(iso: string): string {
  const time = new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const date = dayOf(iso);
  return `${NEAR[daysFromToday(date)] ?? weekday(date).split(', ').at(-1)}, ${time}`;
}
/** The day of a message, in the language of the chat: "today", "कल". Older ones by their date. */
export function dayWord(iso: string, language: string): string {
  const date = dayOf(iso);
  const n = daysFromToday(date);
  if (n > -2 && n < 1) return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(n, 'day');
  return new Date(date + 'T00:00:00Z').toLocaleDateString(language, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}
export function ago(iso: string | null): string {
  if (!iso) return '';
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 12 * 60) return `${Math.floor(min / 60)} h ago`;
  return moment(iso);
}
/** How long ago, as a length of time: "12 min", "3 h 5 min", "2 days". */
export function lasting(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (min < 1) return 'less than a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${Math.floor(h / 24)} days`;
}
export const minutes = (n: number | null) => (n === null ? 'none yet' : n < 1 ? 'under 1 min' : n < 60 ? `${n} min` : `${(n / 60).toFixed(1)} h`);
/** "tomorrow evening, 25 Dec", "Fri evening, 25 Dec" */
export function visit(b: { date: string; slot: string }): string {
  const [near, date] = day(b.date).split(', ');
  return `${near} ${b.slot}, ${date}`;
}
/** "a", "a and b", "a, b and c" */
export const listed = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
